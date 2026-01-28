import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { Physics } from "@react-three/rapier";
import { Suspense, useEffect, useRef, useState } from "react";
import { Vector3 } from "three";
import { Car } from "./components/Vehicle/car.jsx";
import ProceduralTerrain from "./components/Terrain/ProceduralTerrain.jsx";
import { useQdrantTerrain } from "./hooks/useQdrant";
import "./App.css";

const playlist = [
  "/music/track1.mp3",
  "/music/track2.mp3"
];

function CameraRig({ targetPosition, controlsRef }) {
  const { camera } = useThree();
  const desired = useRef(new Vector3());
  const target = useRef(new Vector3());

  useFrame(() => {
    target.current.set(...targetPosition);
    desired.current.copy(target.current).add({ x: 8, y: 6, z: 10 });
    camera.position.lerp(desired.current, 0.08);
    if (controlsRef.current) {
      controlsRef.current.target.lerp(target.current, 0.1);
      controlsRef.current.update();
    }
  });
  return null;
}

export default function App() {
  const [carPosition, setCarPosition] = useState([0, 2, 0]);
  const { products, isLoading, error } = useQdrantTerrain(carPosition, 4000);
  const controlsRef = useRef();
  const audioRef = useRef(null);
  const [trackIndex, setTrackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    if (!playlist.length) return;
    if (!audioRef.current) {
      audioRef.current = new Audio(playlist[trackIndex]);
    } else {
      audioRef.current.src = playlist[trackIndex];
    }

    const handleEnded = () => {
      setTrackIndex((prev) => (prev + 1) % playlist.length);
    };
    const handleError = () => {
      setTrackIndex((prev) => (prev + 1) % playlist.length);
    };

    audioRef.current.addEventListener("ended", handleEnded);
    audioRef.current.addEventListener("error", handleError);

    if (isPlaying) {
      audioRef.current.play().catch(() => setIsPlaying(false));
    }

    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeEventListener("ended", handleEnded);
        audioRef.current.removeEventListener("error", handleError);
      }
    };
  }, [trackIndex, isPlaying]);

  const toggleMusic = () => {
    if (!playlist.length) return;
    setIsPlaying((playing) => {
      const next = !playing;
      if (next) {
        if (!audioRef.current) audioRef.current = new Audio(playlist[trackIndex]);
        audioRef.current.play().catch(() => setIsPlaying(false));
      } else if (audioRef.current) {
        audioRef.current.pause();
      }
      return next;
    });
  };

  const nextTrack = () => {
    if (!playlist.length) return;
    setTrackIndex((prev) => (prev + 1) % playlist.length);
    setIsPlaying(true);
  };

  return (
    <div className="app-shell">
      <Canvas shadows camera={{ position: [8, 6, 10], fov: 50 }}>
        <Suspense fallback={null}>
          <ambientLight intensity={0.35} />
          <directionalLight
            position={[12, 15, 6]}
            intensity={1.2}
            castShadow
            shadow-mapSize={[2048, 2048]}
            shadow-bias={-0.00045}
            shadow-normalBias={0.02}
            shadow-camera-near={1}
            shadow-camera-far={200}
            shadow-camera-left={-120}
            shadow-camera-right={120}
            shadow-camera-top={120}
            shadow-camera-bottom={-120}
          />
          <fog attach="fog" args={["#87ceeb", 80, 220]} />

          <Physics gravity={[0, -28, 0]}>
            <ProceduralTerrain
              carPosition={carPosition}
              chunkSize={60}
              renderDistance={2}
              qdrantProducts={products}
            />
            <Car
              position={[0, 2, 0]}
              onPositionChange={setCarPosition}
            />
          </Physics>
          <CameraRig targetPosition={carPosition} controlsRef={controlsRef} />
          <OrbitControls ref={controlsRef} maxDistance={120} minDistance={6} />
        </Suspense>
      </Canvas>

      <div className="hud">
        <div>Pos: {carPosition.map(n => n.toFixed(1)).join(", ")}</div>
        <div>Status: {isLoading ? "Loading products" : "Live"}</div>
        {error ? <div className="error">API: {error}</div> : null}
        <div>Products: {products.length}</div>
        <div>Controls: WASD drive, Space brake, R reset</div>
        <div style={{ marginTop: 6 }}>
          <button onClick={toggleMusic} style={{ marginRight: 6 }}>
            {isPlaying ? "Pause music" : "Play music"}
          </button>
          <button onClick={nextTrack} disabled={!playlist.length}>
            Next track
          </button>
        </div>
        <div style={{ fontSize: 11, opacity: 0.7 }}>Playlist: {playlist.length} track(s)</div>
      </div>
    </div>
  );
}
