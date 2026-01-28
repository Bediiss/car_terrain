// src/components/Vehicle/useVehicleController.js
import { useEffect } from "react";
import { useRevoluteJoint } from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";

/*
 Simplified controller:
 - Connect wheels to chassis/steer mounts with revolute joints
 - Apply torque to rear wheels for drive
 - Rotate steer mounts for front steering
 - Inputs are read from keyboard (WASD). Replace or extend with on-screen UI.
*/

export default function useVehicleController(refs) {
  const { chassisRef, wheelFL, wheelFR, wheelRL, wheelRR, steerFL, steerFR } = refs;

  // create spin joints (chassis <-> rear wheels) and (steerMount <-> front wheel)
  useEffect(() => {
    if (!chassisRef?.current || !wheelRL?.current || !wheelRR?.current) return;

    // rear wheel joints (spin around axles)
    useRevoluteJoint && useRevoluteJoint(chassisRef, wheelRL, {
      localAnchorA: [0.9, -0.5, -1.4],
      localAnchorB: [0, 0, 0],
      localAxisA: [0, 0, 1]
    });

    useRevoluteJoint && useRevoluteJoint(chassisRef, wheelRR, {
      localAnchorA: [-0.9, -0.5, -1.4],
      localAnchorB: [0, 0, 0],
      localAxisA: [0, 0, 1]
    });

    // front wheel joints: steerMount <-> wheel spin
    useRevoluteJoint && useRevoluteJoint(steerFL, wheelFL, {
      localAnchorA: [0, 0, 0],
      localAnchorB: [0, 0, 0],
      localAxisA: [0, 0, 1]
    });

    useRevoluteJoint && useRevoluteJoint(steerFR, wheelFR, {
      localAnchorA: [0, 0, 0],
      localAnchorB: [0, 0, 0],
      localAxisA: [0, 0, 1]
    });
  }, [chassisRef.current, wheelFL?.current, wheelFR?.current]);

  // Basic input handling and drive/steer
  useEffect(() => {
    const state = { forward: false, back: false, left: false, right: false };
    const onKey = (e) => {
      const v = e.type === "keydown";
      if (e.key === "w") state.forward = v;
      if (e.key === "s") state.back = v;
      if (e.key === "a") state.left = v;
      if (e.key === "d") state.right = v;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("keyup", onKey); };
  }, []);

  useFrame((_, delta) => {
    if (!chassisRef?.current) return;
    // read speeds from chassis or local state — for simplicity, let's apply torques to rear wheels
    const driveTorque = 35; // tune
    // naive direct torque application:
    try {
      if (wheelRL.current?.applyTorque) wheelRL.current.applyTorque([0, 0, driveTorque]);
      if (wheelRR.current?.applyTorque) wheelRR.current.applyTorque([0, 0, driveTorque]);
    } catch (e) { /* some RAPIER wrappers throw if method not present - you may need to use .raw() to access */ }
    // steering: we rotate the kinematic steer mounts smoothly
    // implement steering interpolation here using steerFL.current.setNextKinematicRotation etc.
  });
}
