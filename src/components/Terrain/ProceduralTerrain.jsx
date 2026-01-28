import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { RigidBody } from '@react-three/rapier';
import * as THREE from 'three';

function getTerrainHeight(x, z, products) {
  let height = 0;
  height += Math.sin(x * 0.05) * Math.cos(z * 0.05) * 3;
  height += Math.sin(x * 0.2) * Math.cos(z * 0.15) * 1;
  height += Math.sin(x * 0.5) * Math.cos(z * 0.5) * 0.3;

  if (products && products.length) {
    for (const product of products) {
      const productX = product.world_x ?? (product.vector?.[0] ?? 0) * 100;
      const productZ = product.world_z ?? (product.vector?.[1] ?? 0) * 100;
      const dx = x - productX;
      const dz = z - productZ;
      const distance = Math.sqrt(dx * dx + dz * dz);
      if (distance < 20) {
        const priceInfluence = (product.price ?? 100) / 500;
        const ratingInfluence = (product.rating ?? 3) / 5;
        const falloff = Math.exp(-(distance * distance) / 100);
        height += falloff * priceInfluence * 8;
        height += falloff * ratingInfluence * 3;
      }
    }
  }

  return height;
}

const TerrainChunk = memo(function TerrainChunk({ position, size = 60, resolution = 48, qdrantProducts = [], productHash }) {
  const meshRef = useRef();

  const geometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(size, size, resolution, resolution);
    const vertices = geo.attributes.position.array;
    let minHeight = Infinity;
    let maxHeight = -Infinity;

    for (let i = 0; i < vertices.length; i += 3) {
      const worldX = position[0] + vertices[i];
      const worldZ = position[2] + vertices[i + 1];
      const height = getTerrainHeight(worldX, worldZ, qdrantProducts);
      vertices[i + 2] = height;
      minHeight = Math.min(minHeight, height);
      maxHeight = Math.max(maxHeight, height);
    }

    geo.computeVertexNormals();
    geo.userData = { minHeight, maxHeight };
    return geo;
  }, [position[0], position[2], size, resolution, productHash, qdrantProducts]);

  const colors = useMemo(() => {
    const colorArray = new Float32Array(geometry.attributes.position.count * 3);
    const vertices = geometry.attributes.position.array;
    const { minHeight, maxHeight } = geometry.userData;

    const lowColor = new THREE.Color('#2d5016');
    const midColor = new THREE.Color('#4a7c2d');
    const highColor = new THREE.Color('#8b7355');

    for (let i = 0; i < vertices.length; i += 3) {
      const height = vertices[i + 2];
      const normalizedHeight = (height - minHeight) / (maxHeight - minHeight || 1);
      const color = normalizedHeight < 0.5
        ? new THREE.Color().lerpColors(lowColor, midColor, normalizedHeight * 2)
        : new THREE.Color().lerpColors(midColor, highColor, (normalizedHeight - 0.5) * 2);
      colorArray[i] = color.r;
      colorArray[i + 1] = color.g;
      colorArray[i + 2] = color.b;
    }

    return colorArray;
  }, [geometry]);

  useEffect(() => {
    if (geometry && meshRef.current) {
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
  }, [geometry, colors]);

  return (
    <RigidBody
      type="fixed"
      colliders="trimesh"
      friction={1.5}
      rotation={[-Math.PI / 2, 0, 0]}
      position={position}
    >
      <mesh
        ref={meshRef}
        geometry={geometry}
        receiveShadow
        castShadow
      >
        <meshStandardMaterial
          vertexColors
          flatShading={false}
          roughness={0.8}
          metalness={0.2}
        />
      </mesh>
    </RigidBody>
  );
}, (prev, next) =>
  prev.position[0] === next.position[0] &&
  prev.position[2] === next.position[2] &&
  prev.resolution === next.resolution &&
  prev.productHash === next.productHash
);

export default function ProceduralTerrain({
  carPosition = [0, 0, 0],
  chunkSize = 60,
  renderDistance = 3,
  qdrantProducts = []
}) {
  const productHash = useMemo(() => {
    if (!qdrantProducts || !qdrantProducts.length) return 'none';
    return qdrantProducts
      .map((p, idx) => `${p.id ?? idx}:${(p.world_x ?? 0).toFixed(2)}:${(p.world_z ?? 0).toFixed(2)}:${p.price ?? ''}:${p.rating ?? ''}`)
      .join('|');
  }, [qdrantProducts]);

  const chunkKeyX = Math.floor(carPosition[0] / chunkSize);
  const chunkKeyZ = Math.floor(carPosition[2] / chunkSize);

  const productCacheRef = useRef(new Map());

  const visibleChunks = useMemo(() => {
    const chunks = [];
    const centerChunkX = chunkKeyX;
    const centerChunkZ = chunkKeyZ;

    for (let x = -renderDistance; x <= renderDistance; x++) {
      for (let z = -renderDistance; z <= renderDistance; z++) {
        const chunkX = centerChunkX + x;
        const chunkZ = centerChunkZ + z;
        chunks.push({
          key: `chunk_${chunkX}_${chunkZ}`,
          position: [chunkX * chunkSize, 0, chunkZ * chunkSize],
          resolution: 48
        });
      }
    }
    return chunks;
  }, [chunkKeyX, chunkKeyZ, chunkSize, renderDistance]);

  const getChunkProducts = useCallback((chunkPosition) => {
    if (!qdrantProducts || !qdrantProducts.length) return [];
    const cacheKey = `${chunkPosition[0]}_${chunkPosition[2]}_${productHash}`;
    const cached = productCacheRef.current.get(cacheKey);
    if (cached) return cached;

    const chunkRadius = chunkSize * 1.5;
    const filtered = qdrantProducts.filter(product => {
      const productX = product.world_x ?? (product.vector?.[0] ?? 0) * 100;
      const productZ = product.world_z ?? (product.vector?.[1] ?? 0) * 100;
      const dx = productX - chunkPosition[0];
      const dz = productZ - chunkPosition[2];
      const distance = Math.sqrt(dx * dx + dz * dz);
      return distance < chunkRadius;
    });

    productCacheRef.current.set(cacheKey, filtered);
    return filtered;
  }, [chunkSize, productHash, qdrantProducts]);

  useEffect(() => {
    productCacheRef.current.clear();
  }, [productHash, chunkSize]);

  return (
    <group name="terrain-system">
      {visibleChunks.map(chunk => (
        <TerrainChunk
          key={chunk.key}
          position={chunk.position}
          size={chunkSize}
          resolution={chunk.resolution}
          qdrantProducts={getChunkProducts(chunk.position)}
          productHash={productHash}
        />
      ))}

      <mesh scale={500}>
        <sphereGeometry args={[1, 32, 32]} />
        <meshBasicMaterial color="#87ceeb" side={THREE.BackSide} />
      </mesh>
    </group>
  );
}
