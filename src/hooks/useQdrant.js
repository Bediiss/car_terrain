import { useEffect, useRef, useState } from 'react';

/**
 * Hook to fetch and update Qdrant data based on car position
 * Connects to your Flask backend which queries Qdrant
 */
export function useQdrantTerrain(carPosition, updateInterval = 5000) {
  const [products, setProducts] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  
  // Use refs to track positions and avoid stale closures
  const carPosRef = useRef({ x: carPosition[0], y: carPosition[1], z: carPosition[2] });
  const lastFetchPos = useRef({ x: 0, z: 0 });
  const fetchTimeoutRef = useRef(null);
  const productsRef = useRef([]);

  useEffect(() => {
    carPosRef.current = { x: carPosition[0], y: carPosition[1], z: carPosition[2] };
  }, [carPosition]);

  useEffect(() => {
    const fetchProducts = async () => {
      // Skip if position hasn't changed significantly
      const { x, y, z } = carPosRef.current;
      const dx = Math.abs(x - lastFetchPos.current.x);
      const dz = Math.abs(z - lastFetchPos.current.z);
      
      if (dx < 50 && dz < 50 && productsRef.current.length > 0) {
        return; // Don't fetch if we haven't moved much
      }
      
      setIsLoading(true);
      setError(null);
      
      try {
        const response = await fetch('http://localhost:5000/api/recommendations', {
          method: 'POST',
          headers: { 
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            position: {
              x,
              y,
              z
            },
            radius: 100,
            limit: 30
          })
        });

        if (!response.ok) {
          throw new Error(`Server error: ${response.status}`);
        }

        const data = await response.json();
        const newProducts = data.results || [];
        
        console.log(`✅ Loaded ${newProducts.length} products from Qdrant`);
        productsRef.current = newProducts;
        setProducts(newProducts);
        
        // Update last fetch position
        lastFetchPos.current = { x, z };
        
      } catch (err) {
        console.error('Qdrant fetch error:', err);
        setError(err.message);
        
        // Fallback dummy data
        if (productsRef.current.length === 0) {
          const dummyProducts = Array.from({ length: 10 }, (_, i) => ({
            id: i,
            score: 0.9,
            price: 50 + i * 100,
            rating: 3 + (i % 3),
            name: `Product ${i}`,
            world_x: (i % 5) * 40 - 80,
            world_z: Math.floor(i / 5) * 40 - 40
          }));
          productsRef.current = dummyProducts;
          setProducts(dummyProducts);
          console.warn('Using dummy data');
        }
      } finally {
        setIsLoading(false);
      }
    };

    // Fetch immediately on mount/update
    fetchProducts();
    
    // Set up interval for periodic updates
    if (fetchTimeoutRef.current) {
      clearInterval(fetchTimeoutRef.current);
    }
    fetchTimeoutRef.current = setInterval(fetchProducts, updateInterval);
    
    return () => {
      if (fetchTimeoutRef.current) {
        clearInterval(fetchTimeoutRef.current);
      }
    };
  }, [updateInterval]);

  return { products, isLoading, error };
}
/**
 * Direct fetch function for one-off queries
 */
export async function fetchQdrantRecommendations(userContext) {
  try {
    const response = await fetch('http://192.168.100.116:5000/api/recommend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(userContext)
    });
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    
    return await response.json();
  } catch (error) {
    console.error('Qdrant API error:', error);
    throw error;
  }
}