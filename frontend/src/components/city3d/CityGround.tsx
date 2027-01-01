import type { CityViewModel } from '../../adapters/cityViewModel';
import type { WorldLayout } from './worldCoords';

interface CityGroundProps {
  vm: CityViewModel;
  layout: WorldLayout;
}

/**
 * Floating digital-twin island slab, perimeter neon rim, 4 interior city block pads,
 * Eco-Park lawn with shimmering pond, and blackout zone ring around North District.
 */
export function CityGround({ vm, layout }: CityGroundProps) {
  const islandW = layout.width + 6.4;
  const islandD = layout.depth + 6.4;
  const blockSize = 4.65;

  const northHospital = vm.hospitals.find((h) => h.junction === 'A3');
  const northPt = northHospital ? layout.junctionPoints[northHospital.junction] : undefined;

  return (
    <group>
      {/* Distant dark subtle ground plane for spatial anchoring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.95, 0]} receiveShadow>
        <planeGeometry args={[90, 90]} />
        <meshStandardMaterial color="#040914" roughness={0.95} metalness={0.1} />
      </mesh>

      {/* Main beveled digital-twin island slab */}
      <mesh position={[0, -0.45, 0]} receiveShadow>
        <boxGeometry args={[islandW, 0.9, islandD]} />
        <meshStandardMaterial color="#102038" roughness={0.72} metalness={0.28} />
      </mesh>

      {/* Lower plinth tier for depth */}
      <mesh position={[0, -0.82, 0]}>
        <boxGeometry args={[islandW - 0.7, 0.25, islandD - 0.7]} />
        <meshStandardMaterial color="#091324" roughness={0.85} metalness={0.2} />
      </mesh>

      {/* Subtle cyan glowing perimeter rim */}
      <mesh position={[0, 0.01, 0]}>
        <boxGeometry args={[islandW + 0.08, 0.06, islandD + 0.08]} />
        <meshStandardMaterial
          color="#22d3ee"
          emissive="#0891b2"
          emissiveIntensity={0.65}
          transparent
          opacity={0.45}
        />
      </mesh>

      {/* 4 Interior city block pads */}
      <mesh position={[layout.blocks.nw.x, 0.025, layout.blocks.nw.z]} receiveShadow>
        <boxGeometry args={[blockSize, 0.05, blockSize]} />
        <meshStandardMaterial color="#162943" roughness={0.78} metalness={0.18} />
      </mesh>
      <mesh position={[layout.blocks.ne.x, 0.025, layout.blocks.ne.z]} receiveShadow>
        <boxGeometry args={[blockSize, 0.05, blockSize]} />
        <meshStandardMaterial
          color={vm.crisis.northHospitalOutage ? '#211622' : '#162943'}
          roughness={0.78}
          metalness={0.18}
        />
      </mesh>
      <mesh position={[layout.blocks.se.x, 0.025, layout.blocks.se.z]} receiveShadow>
        <boxGeometry args={[blockSize, 0.05, blockSize]} />
        <meshStandardMaterial color="#162943" roughness={0.78} metalness={0.18} />
      </mesh>

      {/* SW Block: Eco-Park lawn + pond */}
      <mesh position={[layout.blocks.sw.x, 0.025, layout.blocks.sw.z]} receiveShadow>
        <boxGeometry args={[blockSize, 0.05, blockSize]} />
        <meshStandardMaterial color="#14273e" roughness={0.8} metalness={0.12} />
      </mesh>
      <mesh position={[layout.blocks.sw.x - 0.35, 0.06, layout.blocks.sw.z + 0.1]} receiveShadow>
        <boxGeometry args={[3.5, 0.04, 3.6]} />
        <meshStandardMaterial color="#059669" roughness={0.88} metalness={0.05} />
      </mesh>
      {/* Decorative pond */}
      <mesh
        position={[layout.blocks.sw.x - 0.65, 0.088, layout.blocks.sw.z + 0.25]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <circleGeometry args={[0.92, 24]} />
        <meshStandardMaterial
          color="#0284c7"
          emissive="#0369a1"
          emissiveIntensity={0.45}
          roughness={0.12}
          metalness={0.75}
        />
      </mesh>

      {/* North District blackout indicator zone */}
      {vm.crisis.isBlackout && northPt && (
        <mesh
          position={[northPt.x - 1.2, 0.04, northPt.z + 0.4]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <ringGeometry args={[3.7, 3.92, 48]} />
          <meshBasicMaterial
            color={vm.crisis.northHospitalBackedUp ? '#fbbf24' : '#fb7185'}
            transparent
            opacity={0.75}
          />
        </mesh>
      )}
    </group>
  );
}
