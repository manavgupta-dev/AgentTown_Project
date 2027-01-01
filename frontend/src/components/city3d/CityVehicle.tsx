import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { CityViewModel } from '../../adapters/cityViewModel';
import type { UseMissionPlaybackResult } from '../../hooks/useMissionPlayback';
import { sampleWorldPolyline, type WorldLayout, type WorldPoint } from './worldCoords';

interface CityVehicleProps {
  vm: CityViewModel;
  layout: WorldLayout;
  playback: UseMissionPlaybackResult;
  ambulancePosRef?: MutableRefObject<{ x: number; z: number } | null>;
}

const AMBIENT_CARS = [
  { roadIdx: 0, speed: 0.16, offset: 0.15, dir: 1, color: '#64748b' },
  { roadIdx: 1, speed: 0.14, offset: 0.55, dir: -1, color: '#475569' },
  { roadIdx: 2, speed: 0.17, offset: 0.3, dir: 1, color: '#38bdf8' },
  { roadIdx: 3, speed: 0.15, offset: 0.72, dir: -1, color: '#64748b' },
  { roadIdx: 4, speed: 0.16, offset: 0.25, dir: 1, color: '#475569' },
  { roadIdx: 5, speed: 0.13, offset: 0.65, dir: -1, color: '#64748b' },
  { roadIdx: 6, speed: 0.15, offset: 0.4, dir: 1, color: '#475569' },
  { roadIdx: 7, speed: 0.16, offset: 0.1, dir: -1, color: '#38bdf8' },
];

/** Single 3D emergency ambulance driven directly by the shared useMissionPlayback hook. */
function Ambulance3D({
  x,
  z,
  rotY,
}: {
  x: number;
  z: number;
  rotY: number;
}) {
  const redLight = useRef<THREE.MeshStandardMaterial | null>(null);
  const blueLight = useRef<THREE.MeshStandardMaterial | null>(null);

  useFrame(({ clock }) => {
    const blink = Math.floor(clock.getElapsedTime() * 5) % 2 === 0;
    if (redLight.current) redLight.current.emissiveIntensity = blink ? 3.0 : 0.25;
    if (blueLight.current) blueLight.current.emissiveIntensity = blink ? 0.25 : 3.0;
  });

  return (
    <group position={[x, 0.1, z]} rotation={[0, rotY, 0]}>
      {/* Ground glow */}
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.72, 20]} />
        <meshBasicMaterial color="#10b981" transparent opacity={0.25} />
      </mesh>
      {/* Main white body */}
      <mesh position={[-0.08, 0.28, 0]} castShadow>
        <boxGeometry args={[0.92, 0.44, 0.48]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.35} metalness={0.2} />
      </mesh>
      {/* Front cab */}
      <mesh position={[0.42, 0.22, 0]} castShadow>
        <boxGeometry args={[0.32, 0.32, 0.46]} />
        <meshStandardMaterial color="#e2e8f0" roughness={0.35} metalness={0.2} />
      </mesh>
      {/* Windshield */}
      <mesh position={[0.585, 0.28, 0]}>
        <boxGeometry args={[0.03, 0.18, 0.38]} />
        <meshStandardMaterial color="#0284c7" emissive="#38bdf8" emissiveIntensity={0.4} />
      </mesh>
      {/* Red side emergency stripes */}
      <mesh position={[-0.08, 0.24, 0.245]}>
        <boxGeometry args={[0.84, 0.08, 0.015]} />
        <meshStandardMaterial color="#f43f5e" emissive="#e11d48" emissiveIntensity={0.7} />
      </mesh>
      <mesh position={[-0.08, 0.24, -0.245]}>
        <boxGeometry args={[0.84, 0.08, 0.015]} />
        <meshStandardMaterial color="#f43f5e" emissive="#e11d48" emissiveIntensity={0.7} />
      </mesh>
      {/* Flashing red/blue lightbar */}
      <mesh position={[0.25, 0.56, -0.11]}>
        <boxGeometry args={[0.14, 0.1, 0.16]} />
        <meshStandardMaterial ref={redLight} color="#fb7185" emissive="#fb7185" emissiveIntensity={2.5} />
      </mesh>
      <mesh position={[0.25, 0.56, 0.11]}>
        <boxGeometry args={[0.14, 0.1, 0.16]} />
        <meshStandardMaterial ref={blueLight} color="#38bdf8" emissive="#38bdf8" emissiveIntensity={2.5} />
      </mesh>
    </group>
  );
}

/** Decorative ambient low-poly cars gliding smoothly along open roads only. */
function AmbientTraffic3D({
  vm,
  layout,
}: {
  vm: CityViewModel;
  layout: WorldLayout;
}) {
  const meshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const openRoads = useMemo(
    () =>
      vm.roads.filter((r) => vm.decorative.ambientTrafficRoadIds.includes(r.id)),
    [vm.roads, vm.decorative.ambientTrafficRoadIds],
  );

  useFrame(({ clock }) => {
    const tClock = clock.getElapsedTime();
    AMBIENT_CARS.forEach((car, idx) => {
      const mesh = meshRefs.current[idx];
      const road = openRoads[car.roadIdx % Math.max(openRoads.length, 1)];
      if (!mesh || !road) return;
      const a = layout.junctionPoints[road.start];
      const b = layout.junctionPoints[road.end];
      if (!a || !b) return;

      const raw = (tClock * car.speed + car.offset) % 1;
      const u = car.dir === 1 ? raw : 1 - raw;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const laneOff = car.dir === 1 ? 0.28 : -0.28;
      const nx = (-dz / len) * laneOff;
      const nz = (dx / len) * laneOff;

      mesh.position.set(
        a.x + dx * (0.14 + u * 0.72) + nx,
        0.16,
        a.z + dz * (0.14 + u * 0.72) + nz,
      );
      mesh.rotation.y = Math.atan2(-dz * car.dir, dx * car.dir);
    });
  });

  if (openRoads.length === 0) return null;

  return (
    <group>
      {AMBIENT_CARS.map((car, idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            meshRefs.current[idx] = el;
          }}
          castShadow
        >
          <boxGeometry args={[0.46, 0.18, 0.24]} />
          <meshStandardMaterial color={car.color} roughness={0.5} metalness={0.4} />
        </mesh>
      ))}
    </group>
  );
}

/** Waste truck on R10 derived strictly from backend WasteAgent status. */
function WasteTruck3D({ vm, layout }: { vm: CityViewModel; layout: WorldLayout }) {
  if (!vm.waste.visible) return null;
  const r10 = vm.roads.find((r) => r.id === vm.waste.roadId);
  if (!r10) return null;
  const a = layout.junctionPoints[r10.start];
  const b = layout.junctionPoints[r10.end];
  if (!a || !b) return null;

  const midX = (a.x + b.x) / 2 + (vm.waste.cleared ? -1.1 : 0);
  const midZ = (a.z + b.z) / 2;
  const accent = vm.waste.cleared ? '#34d399' : '#fbbf24';

  return (
    <group position={[midX, 0.12, midZ]}>
      <mesh position={[0, 0.24, 0]} castShadow>
        <boxGeometry args={[0.52, 0.44, 0.92]} />
        <meshStandardMaterial
          color={vm.waste.cleared ? '#065f46' : '#78350f'}
          emissive={accent}
          emissiveIntensity={0.25}
        />
      </mesh>
      <Html position={[0, 0.95, 0]} center distanceFactor={20}>
        <span
          className="whitespace-nowrap rounded-full border bg-[#070b12]/90 px-2 py-0.5 font-mono text-[8.5px] font-bold"
          style={{ borderColor: accent, color: accent }}
        >
          {vm.waste.cleared ? 'TRUCK CLEARED' : 'TRUCK BLOCK'}
        </span>
      </Html>
    </group>
  );
}

export function CityVehicle({
  vm,
  layout,
  playback,
  ambulancePosRef,
}: CityVehicleProps) {
  const stage1Pts = useMemo<WorldPoint[]>(
    () =>
      vm.mission.stage1.nodes
        .map((id) => layout.junctionPoints[id])
        .filter((p): p is WorldPoint => Boolean(p)),
    [vm.mission.stage1.nodes, layout],
  );
  const stage2Pts = useMemo<WorldPoint[]>(
    () =>
      vm.mission.stage2.nodes
        .map((id) => layout.junctionPoints[id])
        .filter((p): p is WorldPoint => Boolean(p)),
    [vm.mission.stage2.nodes, layout],
  );

  const pose = useMemo(() => {
    if (playback.segment === 'none') return null;
    if (playback.segment === 'stage1') {
      return stage1Pts.length >= 2
        ? sampleWorldPolyline(stage1Pts, playback.segmentProgress)
        : null;
    }
    if (playback.segment === 'pickup') {
      const pt = stage2Pts[0] ?? stage1Pts[stage1Pts.length - 1];
      return pt ? { x: pt.x, z: pt.z, rotY: 0 } : null;
    }
    return stage2Pts.length >= 2
      ? sampleWorldPolyline(stage2Pts, playback.segmentProgress)
      : null;
  }, [playback.segment, playback.segmentProgress, stage1Pts, stage2Pts]);

  // Share position cleanly with follow-ambulance camera outside render
  useEffect(() => {
    if (!ambulancePosRef) return;
    ambulancePosRef.current = pose ? { x: pose.x, z: pose.z } : null;
  }, [ambulancePosRef, pose]);

  useEffect(() => {
    return () => {
      if (ambulancePosRef) ambulancePosRef.current = null;
    };
  }, [ambulancePosRef]);

  return (
    <group>
      <AmbientTraffic3D vm={vm} layout={layout} />
      <WasteTruck3D vm={vm} layout={layout} />
      {pose && <Ambulance3D x={pose.x} z={pose.z} rotY={pose.rotY} />}
    </group>
  );
}
