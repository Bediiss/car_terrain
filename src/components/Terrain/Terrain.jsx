import { useMemo, useRef, useEffect, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { RigidBody } from '@react-three/rapier';
import * as THREE from 'three';

/**
 * Single terrain chunk with procedural generation
 * Height is influenced by Qdrant product data
 */
function TerrainChunk({ position, size = 50, resolution = 32, qdrantProducts = [], onChunkVisible }) {
  const meshRef = useRef();
  const [isVisible, setIsVisible] = useState(false);

  // Generate terrain geometry based on Qdrant data
  const geometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(size, size, resolution, resolution);
    const vertices = geo.attributes.position.array;
    
    // Track min/max height for color gradient
    let minHeight = Infinity;
    let maxHeight = -Infinity;
    
    for (let i = 0; i < vertices.length; i += 3) {
      const x = vertices[i] + position[0];
      const z = vertices[i + 1] + position[2];
      
      // Base procedural noise (multiple octaves for natural look)
      let height = 0;
      height += Math.sin(x * 0.05) * Math.cos(z * 0.05) * 3;  // Large features
      height += Math.sin(x * 0.2) * Math.cos(z * 0.15) * 1;   // Medium features
      height += Math.sin(x * 0.5) * Math.cos(z * 0.5) * 0.3;  // Small details
      
      // Modify height based on Qdrant product data
      if (qdrantProducts && qdrantProducts.length > 0) {
        qdrantProducts.forEach(product => {
          // Product position in world space (you'll map this from your data)
          const productX = product.world_x || (product.vector?.[0] || 0) * 100;
          const productZ = product.world_z || (product.vector?.[1] || 0) * 100;
          
          const dx = x - productX;
          const dz = z - productZ;
          const distance = Math.sqrt(dx * dx + dz * dz);
          
          // Create hills/valleys around products based on their attributes
          if (distance < 20) {
            // Use product properties to influence terrain
            // Example: price creates height, rating creates steepness
            const priceInfluence = (product.price || 100) / 500; // Normalize price
            const ratingInfluence = (product.rating || 3) / 5;   // Normalize rating
            
            // Gaussian falloff for smooth hills
            const falloff = Math.exp(-(distance * distance) / 100);
            
            // Higher priced items create taller peaks
            height += falloff * priceInfluence * 8;
            
            // Higher rated items create steeper slopes
            height += falloff * ratingInfluence * 3;
          }
        });
      }
      
      vertices[i + 2] = height;
      
      minHeight = Math.min(minHeight, height);
      maxHeight = Math.max(maxHeight, height);
    }
    
    geo.computeVertexNormals();
    geo.userData = { minHeight, maxHeight };
    
    return geo;
  }, [position, size, resolution, qdrantProducts]);

  // Color vertices based on height (green valleys, brown peaks)
  const colors = useMemo(() => {
    const colorArray = new Float32Array(geometry.attributes.position.count * 3);
    const vertices = geometry.attributes.position.array;
    const { minHeight, maxHeight } = geometry.userData;
    
    const lowColor = new THREE.Color('#2d5016');  // Dark green
    const midColor = new THREE.Color('#4a7c2d');  // Medium green
    const highColor = new THREE.Color('#8b7355'); // Brown
    
    for (let i = 0; i < vertices.length; i += 3) {
      const height = vertices[i + 2];
      const normalizedHeight = (height - minHeight) / (maxHeight - minHeight || 1);
      
      let color;
      if (normalizedHeight < 0.5) {
        color = new THREE.Color().lerpColors(lowColor, midColor, normalizedHeight * 2);
      } else {
        color = new THREE.Color().lerpColors(midColor, highColor, (normalizedHeight - 0.5) * 2);
      }
      
      colorArray[i] = color.r;
      colorArray[i + 1] = color.g;
      colorArray[i + 2] = color.b;
    }
    
    return colorArray;
  }, [geometry]);

  useEffect(() => {
    if (geometry && meshRef.current) {
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      setIsVisible(true);
      if (onChunkVisible) {
        onChunkVisible(position);
      }
    }
  }, [geometry, colors, position, onChunkVisible]);

  return (
    <RigidBody type="fixed" colliders="trimesh" friction={1.5}>
      <mesh 
        userData={{isGround: true}}
        ref={meshRef}
        geometry={geometry}
        rotation={[-Math.PI / 2, 0, 0]}
        position={position}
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
}

/**
 * Main terrain manager - handles chunk loading/unloading
 */
export default function ProceduralTerrain({ 
  carPosition = [0, 0, 0], 
  chunkSize = 50, 
  renderDistance = 3,
  qdrantProducts = []
}) {
  const [loadedChunks, setLoadedChunks] = useState(new Set());

  // Calculate which chunks should be visible based on car position
  const visibleChunks = useMemo(() => {
    const chunks = [];
    
    const centerChunkX = Math.floor(carPosition[0] / chunkSize);
    const centerChunkZ = Math.floor(carPosition[2] / chunkSize);
    
    // Load chunks in a square around the car
    for (let x = -renderDistance; x <= renderDistance; x++) {
      for (let z = -renderDistance; z <= renderDistance; z++) {
        const chunkX = centerChunkX + x;
        const chunkZ = centerChunkZ + z;
        
        // Calculate distance for LOD (Level of Detail) - optional enhancement
        const distance = Math.sqrt(x * x + z * z);
        
        chunks.push({
          key: `chunk_${chunkX}_${chunkZ}`,
          position: [
            chunkX * chunkSize,
            0,
            chunkZ * chunkSize
          ],
          distance: distance,
          // Higher resolution for nearby chunks
          resolution: distance < 1 ? 32 : distance < 2 ? 16 : 8
        });
      }
    }
    
    return chunks;
  }, [carPosition[0], carPosition[2], chunkSize, renderDistance]);

  // Filter Qdrant products relevant to each chunk (performance optimization)
  const getChunkProducts = (chunkPosition) => {
    if (!qdrantProducts || qdrantProducts.length === 0) return [];
    
    const chunkRadius = chunkSize * 1.5; // Include products slightly outside chunk
    
    return qdrantProducts.filter(product => {
      const productX = product.world_x || (product.vector?.[0] || 0) * 100;
      const productZ = product.world_z || (product.vector?.[1] || 0) * 100;
      
      const dx = productX - chunkPosition[0];
      const dz = productZ - chunkPosition[2];
      const distance = Math.sqrt(dx * dx + dz * dz);
      
      return distance < chunkRadius;
    });
  };

  const handleChunkVisible = (position) => {
    setLoadedChunks(prev => new Set([...prev, `${position[0]}_${position[2]}`]));
  };

  return (
    <group name="terrain-system">
      {visibleChunks.map(chunk => (
        <TerrainChunk
          key={chunk.key}
          position={chunk.position}
          size={chunkSize}
          resolution={chunk.resolution}
          qdrantProducts={getChunkProducts(chunk.position)}
          onChunkVisible={handleChunkVisible}
        />
      ))}
      
      {/* Optional: Sky sphere for better visuals */}
      <mesh scale={500}>
        <sphereGeometry args={[1, 32, 32]} />
        <meshBasicMaterial color="#87ceeb" side={THREE.BackSide} />
      </mesh>
      
      {/* Optional: Fog for distance */}
      <fog attach="fog" args={['#87ceeb', 50, 200]} />
    </group>
  );
}

/**
 * Helper hook to fetch and update Qdrant data based on car position
 * Use this in your main App.jsx
 */
export function useQdrantTerrain(carPosition, updateInterval = 3000) {
  const [products, setProducts] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const fetchProducts = async () => {
      setIsLoading(true);
      setError(null);
      
      try {
        const response = await fetch('http://localhost:5000/api/recommendations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            position: {
              x: carPosition[0],
              y: carPosition[1],
              z: carPosition[2]
            },
            radius: 100, // Fetch products within 100 units
            limit: 50    // Max products to return
          })
        });

        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();
        
        // Transform Qdrant results to include world positions
        const productsWithPositions = (data.products || data.results || []).map((product, idx) => ({
          ...product,
          // Map vector space to world space (adjust this based on your Qdrant setup)
          world_x: (product.vector?.[0] || idx * 10) * 50,
          world_z: (product.vector?.[1] || idx * 10) * 50,
          price: product.payload?.price || product.price || 100,
          rating: product.payload?.rating || product.rating || 3
        }));
        
        setProducts(productsWithPositions);
      } catch (err) {
        console.error('Qdrant fetch error:', err);
        setError(err.message);
      } finally {
        setIsLoading(false);
      }
    };

    fetchProducts();
    
    // Update periodically or when car moves significantly
    const interval = setInterval(fetchProducts, updateInterval);
    
    return () => clearInterval(interval);
  }, [
    Math.floor(carPosition[0] / 50), // Only update when car moves 50 units
    Math.floor(carPosition[2] / 50),
    updateInterval
  ]);

  return { products, isLoading, error };
}