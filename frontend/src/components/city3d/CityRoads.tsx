import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { CityRoadVM, CityViewModel } from '../../adapters/cityViewModel';
import type { WorldLayout } from './worldCoords';

interface CityRoadsProps {
  vm: CityViewModel;
  layout: WorldLayout;
  showIds: boolean;
}

function RoadBarricade3D({ position, rotY }: { position: [number, number, number]; rotY: number }) {
  const redRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const amberRef = useRef<THREE.MeshStandardMaterial | null>(null);

  useFrame(({ clock }) => {
    const blink = Math.floor(clock.getElapsedTime() * 3.5) % 2 === 0;
    if (redRef.current) redRef.current.emissiveIntensity = blink ? 2.2 : 0.25;
    if (amberRef.current) amberRef.current.emissiveIntensity = blink ? 0.25 : 2.0;
  });

  return (
    <group position={position} rotation={[0, rotY, 0]}>
      {/* Crosswise hazard beam */}
      <mesh position={[0, 0.28, 0]} castShadow>
        <boxGeometry args={[0.18, 0.28, 1.38]} />
        <meshStandardMaterial color="#e11d48" emissive="#9f1239" emissiveIntensity={0.6} />
      </mesh>
      {/* White hazard stripes */}
      {[-0.42, 0, 0.42].map((zOff) => (
        <mesh key={zOff} position={[0, 0.28, zOff]}>
          <boxGeometry args={[0.2, 0.29, 0.14]} />
          <meshStandardMaterial color="#f8fafc" />
        </mesh>
      ))}
      {/* Legs */}
      <mesh position={[0, 0.12, -0.55]}>
        <boxGeometry args={[0.12, 0.24, 0.12]} />
        <meshStandardMaterial color="#334155" />
      </mesh>
      <mesh position={[0, 0.12, 0.55]}>
        <boxGeometry args={[0.12, 0.24, 0.12]} />
        <meshStandardMaterial color="#334155" />
      </mesh>
      {/* Flashing beacons */}
      <mesh position={[0, 0.52, -0.55]}>
        <sphereGeometry args={[0.09, 10, 10]} />
        <meshStandardMaterial ref={redRef} color="#fb7185" emissive="#fb7185" emissiveIntensity={1.6} />
      </mesh>
      <mesh position={[0, 0.52, 0.55]}>
        <sphereGeometry args={[0.09, 10, 10]} />
        <meshStandardMaterial ref={amberRef} color="#fbbf24" emissive="#fbbf24" emissiveIntensity={1.4} />
      </mesh>
    </group>
  );
}

function TrafficSignal3D({
  position,
  powered,
}: {
  position: [number, number, number];
  powered: boolean;
}) {
  return (
    <group position={position}>
      <mesh position={[0, 0.45, 0]}>
        <cylinderGeometry args={[0.035, 0.045, 0.9, 6]} />
        <meshStandardMaterial color="#475569" metalness={0.6} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.92, 0]}>
        <boxGeometry args={[0.14, 0.28, 0.14]} />
        <meshStandardMaterial color="#0f172a" />
      </mesh>
      <mesh position={[0, 0.85, 0.075]}>
        <sphereGeometry args={[0.045, 8, 8]} />
        <meshStandardMaterial
          color={powered ? '#34d399' : '#fb7185'}
          emissive={powered ? '#10b981' : '#e11d48'}
          emissiveIntensity={powered ? 1.8 : 0.9}
        />
      </mesh>
    </group>
  );
}

function RoadSegment3D({
  road,
  layout,
  showIds,
}: {
  road: CityRoadVM;
  layout: WorldLayout;
  showIds: boolean;
}) {
  const a = layout.junctionPoints[road.start];
  const b = layout.junctionPoints[road.end];
  if (!a || !b) return null;

  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = Math.hypot(dx, dz);
  const midX = (a.x + b.x) / 2;
  const midZ = (a.z + b.z) / 2;
  const rotY = Math.atan2(-dz, dx);

  const dashCount = Math.max(3, Math.floor(length / 0.9));
  const asphaltColor = road.isClosed ? '#2a121e' : '#132135';
  const curbColor = road.isClosed
    ? '#881337'
    : road.isStage2Route
      ? '#059669'
      : road.isStage1Route
        ? '#0891b2'
        : '#2a3d56';

  return (
    <group>
      <group position={[midX, 0, midZ]} rotation={[0, rotY, 0]}>
        {/* Sidewalk / curb base */}
        <mesh position={[0, 0.03, 0]} receiveShadow>
          <boxGeometry args={[length, 0.06, 1.56]} />
          <meshStandardMaterial color={curbColor} roughness={0.78} metalness={0.2} />
        </mesh>
        {/* Asphalt surface */}
        <mesh position={[0, 0.046, 0]} receiveShadow>
          <boxGeometry args={[length, 0.045, 1.24]} />
          <meshStandardMaterial color={asphaltColor} roughness={0.9} metalness={0.12} />
        </mesh>
        {/* Dashed lane markings */}
        {Array.from({ length: dashCount }).map((_, idx) => {
          const xPos = -length / 2 + 0.75 + (idx / Math.max(dashCount - 1, 1)) * (length - 1.5);
          return (
            <mesh key={idx} position={[xPos, 0.072, 0]}>
              <boxGeometry args={[0.38, 0.008, 0.07]} />
              <meshStandardMaterial
                color={
                  road.isClosed
                    ? '#fb7185'
                    : road.isStage2Route
                      ? '#6ee7b7'
                      : road.isStage1Route
                        ? '#67e8f9'
                        : '#64748b'
                }
                emissive={
                  road.isClosed
                    ? '#e11d48'
                    : road.isStage2Route
                      ? '#10b981'
                      : road.isStage1Route
                        ? '#22d3ee'
                        : '#000000'
                }
                emissiveIntensity={road.isActiveRoute || road.isClosed ? 0.9 : 0}
              />
            </mesh>
          );
        })}
        {/* Pedestrian crosswalks near each end */}
        {[-1, 1].map((side) =>
          [-0.36, -0.18, 0, 0.18, 0.36].map((zOff) => (
            <mesh
              key={`${side}-${zOff}`}
              position={[side * (length / 2 - 0.92), 0.071, zOff]}
            >
              <boxGeometry args={[0.26, 0.008, 0.09]} />
              <meshStandardMaterial color="#cbd5e1" opacity={0.65} transparent />
            </mesh>
          )),
        )}
      </group>

      {/* Closed road red barricade */}
      {road.isClosed && <RoadBarricade3D position={[midX, 0.05, midZ]} rotY={rotY} />}

      {/* Optional road ID pill (Advanced Mode only) */}
      {showIds && (
        <Html position={[midX, 0.45, midZ]} center distanceFactor={20}>
          <span
            className={`whitespace-nowrap rounded-full border px-1.5 py-0.5 font-mono text-[9px] font-semibold backdrop-blur ${
              road.isClosed
                ? 'border-rose-400/70 bg-rose-950/90 text-rose-200'
                : road.isStage2Route
                  ? 'border-emerald-400/70 bg-emerald-950/90 text-emerald-200'
                  : road.isStage1Route
                    ? 'border-cyan-400/70 bg-cyan-950/90 text-cyan-200'
                    : 'border-slate-600/70 bg-slate-950/85 text-slate-300'
            }`}
          >
            {road.id} · {road.minutes}m
          </span>
        </Html>
      )}
    </group>
  );
}

/**
 * Renders ONLY the 12 actual backend roads, 9 junctions, road barricades,
 * and traffic signals reflecting blackout/backup allocation state.
 */
export function CityRoads({ vm, layout, showIds }: CityRoadsProps) {
  const signalsPowered = !vm.crisis.isBlackout || vm.crisis.backupTarget === 'traffic signals';

  return (
    <group>
      {vm.roads.map((road) => (
        <RoadSegment3D key={road.id} road={road} layout={layout} showIds={showIds} />
      ))}

      {/* 9 actual backend junction pads */}
      {vm.junctions.map((j) => {
        const pt = layout.junctionPoints[j.id];
        if (!pt) return null;
        const padColor = j.hasOutage
          ? '#881337'
          : j.onStage2Route
            ? '#065f46'
            : j.onStage1Route
              ? '#155e75'
              : '#1e2f47';
        return (
          <group key={j.id} position={[pt.x, 0, pt.z]}>
            <mesh position={[0, 0.048, 0]} receiveShadow>
              <boxGeometry args={[1.58, 0.055, 1.58]} />
              <meshStandardMaterial color={padColor} roughness={0.82} metalness={0.18} />
            </mesh>
            {showIds && (
              <Html position={[0, 0.35, 0]} center distanceFactor={20}>
                <span className="rounded bg-slate-950/90 px-1.5 py-0.5 font-mono text-[9px] font-bold text-slate-200 ring-1 ring-slate-600/70">
                  {j.id}
                </span>
              </Html>
            )}
          </group>
        );
      })}

      {/* Traffic signals on key intersections */}
      {['A2', 'B1', 'B2', 'B3', 'C2'].map((jid) => {
        const pt = layout.junctionPoints[jid];
        if (!pt) return null;
        return (
          <TrafficSignal3D
            key={`sig-${jid}`}
            position={[pt.x + 0.88, 0.05, pt.z - 0.88]}
            powered={signalsPowered}
          />
        );
      })}
    </group>
  );
}
