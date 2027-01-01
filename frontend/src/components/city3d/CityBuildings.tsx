import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { CityViewModel } from '../../adapters/cityViewModel';
import type { WorldLayout } from './worldCoords';

interface CityBuildingsProps {
  vm: CityViewModel;
  layout: WorldLayout;
}

/** Generate a crisp emissive lit-window facade texture offline (no external assets). */
function createWindowTexture(
  baseHex: string,
  litHex: string,
  cols: number,
  rows: number,
  seed: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 128, 128);
    const padX = 128 / cols;
    const padY = 128 / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const lit = (seed * 37 + r * 19 + c * 13) % 5 !== 0;
        ctx.fillStyle = lit ? litHex : '#0a1220';
        ctx.fillRect(
          c * padX + padX * 0.2,
          r * padY + padY * 0.22,
          padX * 0.6,
          padY * 0.56,
        );
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function Tower({
  position,
  size,
  color,
  windowColor,
  roofAccent,
  dimmed = false,
  seed = 1,
}: {
  position: [number, number, number];
  size: [number, number, number];
  color: string;
  windowColor: string;
  roofAccent?: 'cyan' | 'emerald' | 'solar' | 'none';
  dimmed?: boolean;
  seed?: number;
}) {
  const [w, h, d] = size;
  const texture = useMemo(
    () =>
      createWindowTexture(
        dimmed ? '#151924' : color,
        dimmed ? '#1f2433' : windowColor,
        Math.max(2, Math.round(w * 2.5)),
        Math.max(3, Math.round(h * 1.4)),
        seed,
      ),
    [color, windowColor, w, h, seed, dimmed],
  );

  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <group position={[position[0], h / 2 + 0.05, position[2]]}>
      <mesh castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial
          map={texture}
          emissiveMap={texture}
          emissive={dimmed ? '#000000' : windowColor}
          emissiveIntensity={dimmed ? 0 : 0.32}
          roughness={0.42}
          metalness={0.45}
        />
      </mesh>
      {/* Roof parapet cap */}
      <mesh position={[0, h / 2 + 0.05, 0]}>
        <boxGeometry args={[w + 0.06, 0.1, d + 0.06]} />
        <meshStandardMaterial color={dimmed ? '#232838' : '#253b59'} roughness={0.5} metalness={0.4} />
      </mesh>
      {roofAccent === 'cyan' && (
        <group position={[0, h / 2 + 0.12, 0]}>
          <mesh>
            <boxGeometry args={[w * 0.72, 0.04, d * 0.72]} />
            <meshStandardMaterial
              color="#22d3ee"
              emissive="#0891b2"
              emissiveIntensity={dimmed ? 0.05 : 1.1}
            />
          </mesh>
          <mesh position={[0, 0.45, 0]}>
            <cylinderGeometry args={[0.025, 0.04, 0.9, 6]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.7} />
          </mesh>
          <mesh position={[0, 0.92, 0]}>
            <sphereGeometry args={[0.06, 8, 8]} />
            <meshStandardMaterial
              color={dimmed ? '#475569' : '#22d3ee'}
              emissive={dimmed ? '#000000' : '#22d3ee'}
              emissiveIntensity={1.6}
            />
          </mesh>
        </group>
      )}
      {roofAccent === 'emerald' && (
        <mesh position={[0, h / 2 + 0.14, 0]}>
          <boxGeometry args={[w * 0.65, 0.08, d * 0.65]} />
          <meshStandardMaterial
            color="#10b981"
            emissive="#059669"
            emissiveIntensity={dimmed ? 0.05 : 0.75}
          />
        </mesh>
      )}
      {roofAccent === 'solar' && (
        <mesh position={[0, h / 2 + 0.15, 0]} rotation={[0.18, 0, 0]}>
          <boxGeometry args={[w * 0.7, 0.05, d * 0.65]} />
          <meshStandardMaterial color="#0284c7" metalness={0.8} roughness={0.2} />
        </mesh>
      )}
    </group>
  );
}

function Tree3D({ position, scale = 1 }: { position: [number, number, number]; scale?: number }) {
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.22, 0]} castShadow>
        <cylinderGeometry args={[0.05, 0.07, 0.44, 6]} />
        <meshStandardMaterial color="#5c4033" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.62, 0]} castShadow>
        <coneGeometry args={[0.34, 0.7, 7]} />
        <meshStandardMaterial color="#059669" roughness={0.85} />
      </mesh>
      <mesh position={[0, 0.92, 0]} castShadow>
        <coneGeometry args={[0.24, 0.52, 7]} />
        <meshStandardMaterial color="#34d399" roughness={0.8} />
      </mesh>
    </group>
  );
}

/** Decorative power substation positioned inside NE block (North District). */
function PowerSubstation3D({
  position,
  isBlackout,
  backupActive,
}: {
  position: [number, number, number];
  isBlackout: boolean;
  backupActive: boolean;
}) {
  const glow = isBlackout && !backupActive ? '#fb7185' : backupActive ? '#34d399' : '#fbbf24';
  return (
    <group position={position}>
      <mesh position={[0, 0.07, 0]} receiveShadow>
        <boxGeometry args={[1.6, 0.1, 1.4]} />
        <meshStandardMaterial color="#1e293b" roughness={0.7} />
      </mesh>
      <mesh position={[-0.3, 0.42, 0]} castShadow>
        <boxGeometry args={[0.68, 0.64, 0.72]} />
        <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.45} />
      </mesh>
      <mesh position={[0.42, 0.3, 0.15]} castShadow>
        <boxGeometry args={[0.48, 0.42, 0.52]} />
        <meshStandardMaterial color="#27364b" metalness={0.5} roughness={0.45} />
      </mesh>
      {[-0.45, -0.15].map((xOff) => (
        <group key={xOff} position={[xOff, 0.74, 0]}>
          <mesh position={[0, 0.28, 0]}>
            <cylinderGeometry args={[0.04, 0.06, 0.56, 8]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.8} />
          </mesh>
          <mesh position={[0, 0.58, 0]}>
            <sphereGeometry args={[0.09, 10, 10]} />
            <meshStandardMaterial
              color={glow}
              emissive={glow}
              emissiveIntensity={1.6}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Decorative futuristic skyline placed cleanly inside the 4 interior city blocks.
 * Contains zero navigable roads so simulation routes stay unmistakable.
 */
export function CityBuildings({ vm, layout }: CityBuildingsProps) {
  const { nw, ne, sw, se } = layout.blocks;
  const outage = vm.crisis.northHospitalOutage;

  return (
    <group>
      {/* NW Block: Commercial mid-rises + residential apartments */}
      <Tower
        position={[nw.x - 0.1, 0, nw.z - 0.2]}
        size={[1.45, 3.9, 1.45]}
        color="#132d4c"
        windowColor="#38bdf8"
        roofAccent="cyan"
        seed={3}
      />
      <Tower
        position={[nw.x - 1.45, 0, nw.z + 1.1]}
        size={[1.15, 2.0, 1.05]}
        color="#243449"
        windowColor="#fde68a"
        roofAccent="solar"
        seed={11}
      />
      <Tower
        position={[nw.x + 1.35, 0, nw.z + 1.05]}
        size={[1.05, 1.65, 1.05]}
        color="#1a2c44"
        windowColor="#67e8f9"
        roofAccent="none"
        seed={19}
      />
      <Tree3D position={[nw.x + 1.4, 0.05, nw.z - 1.3]} scale={0.95} />

      {/* NE Block: North commercial plaza + decorative power substation */}
      <Tower
        position={[ne.x - 1.05, 0, ne.z - 0.55]}
        size={[1.3, 3.3, 1.3]}
        color="#132d4c"
        windowColor="#22d3ee"
        roofAccent="cyan"
        dimmed={outage}
        seed={5}
      />
      <PowerSubstation3D
        position={[ne.x + 1.0, 0.05, ne.z + 0.65]}
        isBlackout={vm.crisis.isBlackout}
        backupActive={vm.crisis.northHospitalBackedUp}
      />
      <Tree3D position={[ne.x - 1.4, 0.05, ne.z + 1.4]} scale={0.85} />

      {/* SW Block: Eco-Park trees + Parkside apartment */}
      <Tower
        position={[sw.x + 1.48, 0, sw.z - 1.0]}
        size={[1.15, 2.25, 1.1]}
        color="#233349"
        windowColor="#fde68a"
        roofAccent="emerald"
        seed={7}
      />
      <Tree3D position={[sw.x - 1.45, 0.08, sw.z - 1.1]} scale={1.1} />
      <Tree3D position={[sw.x - 0.15, 0.08, sw.z - 1.25]} scale={0.95} />
      <Tree3D position={[sw.x - 1.3, 0.08, sw.z + 1.2]} scale={1.0} />
      <Tree3D position={[sw.x + 0.45, 0.08, sw.z + 1.15]} scale={0.9} />
      <Tree3D position={[sw.x + 1.35, 0.08, sw.z + 1.1]} scale={0.82} />

      {/* SE Block: South residential & tech hub */}
      <Tower
        position={[se.x - 1.1, 0, se.z - 0.7]}
        size={[1.2, 2.5, 1.1]}
        color="#1d2d44"
        windowColor="#fde68a"
        roofAccent="solar"
        seed={13}
      />
      <Tower
        position={[se.x + 0.95, 0, se.z + 0.5]}
        size={[1.3, 3.0, 1.2]}
        color="#132e4f"
        windowColor="#34d399"
        roofAccent="emerald"
        seed={17}
      />
      <Tree3D position={[se.x + 1.5, 0.05, se.z - 1.3]} scale={0.92} />
      <Tree3D position={[se.x - 1.2, 0.05, se.z + 1.35]} scale={0.88} />
    </group>
  );
}
