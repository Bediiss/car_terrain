import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody, useRapier } from "@react-three/rapier";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import myCarModel from "./mycar.glb?url";

const ENGINE_FORCE = 3200;
const BRAKE_FORCE = 1800;
const MAX_STEER = 0.5;
const BASE_DAMPING = 0.06;
const AIR_DAMPING = 0.02;
const SUSPENSION_REST = 1.1;
const SUSPENSION_MAX = 2.8;
const SUSPENSION_STIFFNESS = 5200;
const SUSPENSION_DAMPING = 620;
const RESET_ROTATION = { x: 0, y: 0, z: 0, w: 1 };

export function Car({ position = [0, 1.6, 0], onPositionChange }) {
  const rb = useRef();
  const { scene } = useGLTF(myCarModel);
  const keys = useRef({});
  const { world, rapier } = useRapier();
  const lastEmit = useRef({ t: 0, pos: position });
  const startPos = useRef(position);

  const wheelRefs = {
    wheel_fl: useRef(),
    wheel_fr: useRef(),
    wheel_rl: useRef(),
    wheel_rr: useRef()
  };

  const wheelLocals = useMemo(() => {
    const fallback = {
      wheel_fl: new THREE.Vector3(-0.9, -0.35, 1.35),
      wheel_fr: new THREE.Vector3(0.9, -0.35, 1.35),
      wheel_rl: new THREE.Vector3(-0.9, -0.35, -1.35),
      wheel_rr: new THREE.Vector3(0.9, -0.35, -1.35)
    };
    const lookup = {};
    ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"].forEach((name) => {
      const obj = scene.getObjectByName(name);
      lookup[name] = obj ? obj.position.clone() : fallback[name];
    });
    return lookup;
  }, [scene]);

  const bodyMesh = useMemo(() => scene.getObjectByName("body")?.clone() ?? scene.clone(), [scene]);

  useEffect(() => {
    const down = (e) => (keys.current[e.key.toLowerCase()] = true);
    const up = (e) => (keys.current[e.key.toLowerCase()] = false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  useFrame((state, dt) => {
    if (!rb.current || !world) return;

    const body = rb.current;
    const translation = body.translation();
    const rot = body.rotation();
    const quat = new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w);

    const throttle = (keys.current.w ? 1 : 0) - (keys.current.s ? 1 : 0);
    const steerInput = (keys.current.a ? 1 : 0) - (keys.current.d ? 1 : 0);
    const steerAngle = steerInput * MAX_STEER;
    const softBrake = keys.current[" "] === true;
    const wantsReset = keys.current.r === true;

    const forwardBase = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
    const rightBase = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);

    const vel = body.linvel();
    const speed = Math.hypot(vel.x, vel.y, vel.z);

    const wheelNames = ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"];
    wheelNames.forEach((name) => {
      const localPos = wheelLocals[name] ?? new THREE.Vector3();
      const worldPos = localPos.clone().applyQuaternion(quat).add(translation);

      const ray = new rapier.Ray({ x: worldPos.x, y: worldPos.y + 0.2, z: worldPos.z }, { x: 0, y: -1, z: 0 });
      const hit = world.castRay(ray, SUSPENSION_MAX, true);
      const grounded = Boolean(hit && hit.collider);

      if (grounded && hit) {
        const compression = SUSPENSION_REST - hit.toi;
        if (compression > 0) {
          const springForce = compression * SUSPENSION_STIFFNESS - vel.y * SUSPENSION_DAMPING;
          body.applyImpulse({ x: 0, y: springForce * dt, z: 0 }, true);
        }

        // Compute per-wheel forward with steering for front wheels
        const isFront = name === "wheel_fl" || name === "wheel_fr";
        const wheelForward = forwardBase.clone();
        if (isFront && steerAngle !== 0) {
          wheelForward.applyAxisAngle(new THREE.Vector3(0, 1, 0), steerAngle);
        }

        if (throttle !== 0) {
          const drive = wheelForward.multiplyScalar((ENGINE_FORCE / 4) * throttle * dt);
          if (body.applyImpulseAtPoint) {
            body.applyImpulseAtPoint(drive, worldPos, true);
          } else {
            body.applyImpulse(drive, true);
          }
        }

        // Lateral friction per wheel
        const lateral = rightBase.dot(new THREE.Vector3(vel.x, vel.y, vel.z));
        const latForce = rightBase.clone().multiplyScalar(-lateral * 6 * dt);
        if (body.applyImpulseAtPoint) {
          body.applyImpulseAtPoint(latForce, worldPos, true);
        } else {
          body.applyImpulse(latForce, true);
        }

        // Visual wheel spin
        const wheelRef = wheelRefs[name];
        if (wheelRef?.current) {
          wheelRef.current.rotation.x -= speed * dt * 2.2;
          wheelRef.current.rotation.y = isFront ? steerAngle : 0;
        }
      }
    });

    // Mild braking when no throttle or when space is held
    if (throttle === 0 || softBrake) {
      const damp = softBrake ? 0.25 : BASE_DAMPING;
      body.setLinvel({ x: vel.x * (1 - damp), y: vel.y, z: vel.z * (1 - damp) }, true);
    }
    if (!world.castRay(new rapier.Ray({ x: translation.x, y: translation.y + 0.5, z: translation.z }, { x: 0, y: -1, z: 0 }), 2, true)) {
      body.setLinvel({ x: vel.x * (1 - AIR_DAMPING), y: vel.y, z: vel.z * (1 - AIR_DAMPING) }, true);
    }

    if (speed > 2) {
      const downForce = Math.min(speed * 6, 450);
      body.applyImpulse({ x: 0, y: -downForce * dt, z: 0 }, true);
    }

    if (wantsReset) {
      keys.current.r = false;
      body.setTranslation({ x: startPos.current[0], y: startPos.current[1], z: startPos.current[2] }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      body.setRotation(RESET_ROTATION, true);
    }

    if (onPositionChange) {
      const now = state.clock.elapsedTime;
      const last = lastEmit.current;
      const dx = translation.x - last.pos[0];
      const dz = translation.z - last.pos[2];
      if (now - last.t > 0.1 || Math.hypot(dx, dz) > 0.5) {
        const nextPos = [translation.x, translation.y, translation.z];
        lastEmit.current = { t: now, pos: nextPos };
        onPositionChange(nextPos);
      }
    }
  });

  return (
    <RigidBody
      ref={rb}
      position={position}
      mass={780}
      colliders={false}
      linearDamping={0.18}
      angularDamping={0.6}
      friction={1.4}
      restitution={0.0}
      canSleep={false}
    >
      <group scale={0.8}>
        {bodyMesh ? <primitive object={bodyMesh} /> : null}
        <primitive ref={wheelRefs.wheel_fl} object={scene.getObjectByName("wheel_fl")?.clone()} />
        <primitive ref={wheelRefs.wheel_fr} object={scene.getObjectByName("wheel_fr")?.clone()} />
        <primitive ref={wheelRefs.wheel_rl} object={scene.getObjectByName("wheel_rl")?.clone()} />
        <primitive ref={wheelRefs.wheel_rr} object={scene.getObjectByName("wheel_rr")?.clone()} />
      </group>
      <CuboidCollider args={[1.05, 0.45, 2.0]} position={[0, 0.45, 0]} friction={1.6} />
    </RigidBody>
  );
}
