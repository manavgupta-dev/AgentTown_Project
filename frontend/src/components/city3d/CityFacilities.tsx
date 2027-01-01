import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { CityHospitalVM, CityViewModel } from '../../adapters/cityViewModel';
import type { WorldLayout } from './worldCoords';

interface CityFacilitiesProps {
  vm: CityViewModel;
  layout: WorldLayout;
  patientPickedUp: boolean;
  showIds: boolean;
}

function Hospital3D({
  hospital,
  position,
  showIds,
}: {
  hospital: CityHospitalVM;
  position: [number, number, number];
  showIds: boolean;
}) {
  const ringRef = useRef<THREE.Mesh | null>(null);

  useFrame(({ clock }) => {
    if (!ringRef.current) return;
    if (hospital.isDestination || hospital.hasBackupPower || hospital.isOutage) {
      const s = 1 + Math.sin(clock.getElapsedTime() * 3.2) * 0.08;
      ringRef.current.scale.set(s, s, 1);
    } else {
      ringRef.current.scale.set(1, 1, 1);
    }
  });

  const accent = hospital.isOutage
    ? '#fb7185'
    : hospital.hasBackupPower
      ? '#fbbf24'
      : hospital.isDestination
        ? '#34d399'
        : '#38bdf8';

  const crossColor = hospital.isOutage
    ? '#fb7185'
    : hospital.hasBackupPower
      ? '#34d399'
      : '#f43f5e';

  return (
    <group position={position}>
      {/* Campus glow ring */}
      <mesh ref={ringRef} position={[0, 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.38, 1.62, 36]} />
        <meshBasicMaterial color={accent} transparent opacity={0.8} />
      </mesh>
      {/* Main medical tower */}
      <mesh position={[0, 1.45, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.6, 2.8, 1.35]} />
        <meshStandardMaterial
          color={hospital.isOutage ? '#2c3242' : '#eef2f6'}
          roughness={0.38}
          metalness={0.18}
        />
      </mesh>
      {/* Side wing */}
      <mesh position={[-1.05, 0.72, 0.15]} castShadow receiveShadow>
        <boxGeometry args={[0.8, 1.34, 1.05]} />
        <meshStandardMaterial
          color={hospital.isOutage ? '#232836' : '#cbd5e1'}
          roughness={0.45}
          metalness={0.2}
        />
      </mesh>
      {/* Glowing window bands */}
      {[0.65, 1.25, 1.85, 2.35].map((y) => (
        <mesh key={y} position={[0, y, 0.685]}>
          <boxGeometry args={[1.3, 0.22, 0.02]} />
          <meshStandardMaterial
            color={hospital.isOutage ? '#0f172a' : '#0284c7'}
            emissive={hospital.isOutage ? '#000000' : '#0ea5e9'}
            emissiveIntensity={hospital.isOutage ? 0 : 0.65}
          />
        </mesh>
      ))}
      {/* Glowing 3D medical cross on roof */}
      <group position={[0, 3.35, 0]}>
        <mesh>
          <boxGeometry args={[0.24, 0.78, 0.14]} />
          <meshStandardMaterial
            color={crossColor}
            emissive={crossColor}
            emissiveIntensity={hospital.isOutage ? 0.5 : 1.9}
          />
        </mesh>
        <mesh>
          <boxGeometry args={[0.78, 0.24, 0.14]} />
          <meshStandardMaterial
            color={crossColor}
            emissive={crossColor}
            emissiveIntensity={hospital.isOutage ? 0.5 : 1.9}
          />
        </mesh>
      </group>

      {/* Floating facility label */}
      <Html position={[0, 4.15, 0]} center distanceFactor={22}>
        <div
          className="whitespace-nowrap rounded-full border bg-[#070b12]/90 px-2 py-0.5 text-[10px] font-bold shadow-lg backdrop-blur"
          style={{ borderColor: accent, color: hospital.isOutage ? '#fda4af' : '#f1f5f9' }}
        >
          {hospital.name}
          {showIds ? ` (${hospital.junction})` : ''}
          {hospital.hasBackupPower ? ' ⚡' : ''}
          {hospital.isOutage ? ' · Offline' : ''}
        </div>
      </Html>
    </group>
  );
}

function AmbulanceStation3D({
  position,
  junctionId,
  showIds,
}: {
  position: [number, number, number];
  junctionId: string;
  showIds: boolean;
}) {
  return (
    <group position={position}>
      <mesh position={[0, 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.22, 1.42, 32]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.7} />
      </mesh>
      <mesh position={[0, 0.65, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.7, 1.2, 1.25]} />
        <meshStandardMaterial color="#1e3a5f" roughness={0.45} metalness={0.35} />
      </mesh>
      {/* Glowing blue EMS stripe */}
      <mesh position={[0, 0.92, 0.635]}>
        <boxGeometry args={[1.55, 0.16, 0.03]} />
        <meshStandardMaterial color="#38bdf8" emissive="#0ea5e9" emissiveIntensity={1.4} />
      </mesh>
      {/* Twin garage doors */}
      {[-0.4, 0.4].map((x) => (
        <mesh key={x} position={[x, 0.36, 0.635]}>
          <boxGeometry args={[0.52, 0.68, 0.04]} />
          <meshStandardMaterial color="#0c4a6e" emissive="#0369a1" emissiveIntensity={0.4} />
        </mesh>
      ))}
      <Html position={[0, 2.05, 0]} center distanceFactor={22}>
        <div className="whitespace-nowrap rounded-full border border-sky-400/70 bg-[#070b12]/90 px-2 py-0.5 text-[10px] font-bold text-sky-200 backdrop-blur">
          Ambulance Station{showIds ? ` (${junctionId})` : ''}
        </div>
      </Html>
    </group>
  );
}

function PatientMarker3D({
  position,
  pickedUp,
  label,
  junctionId,
  showIds,
}: {
  position: [number, number, number];
  pickedUp: boolean;
  label: string;
  junctionId: string;
  showIds: boolean;
}) {
  const ringRef = useRef<THREE.Mesh | null>(null);
  const orbRef = useRef<THREE.Mesh | null>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (ringRef.current && !pickedUp) {
      const s = 1 + ((t * 1.4) % 1) * 0.9;
      ringRef.current.scale.set(s, s, 1);
    }
    if (orbRef.current) {
      orbRef.current.position.y = 1.05 + Math.sin(t * 3.5) * 0.12;
    }
  });

  const color = pickedUp ? '#34d399' : '#fb7185';
  return (
    <group position={position}>
      {!pickedUp && (
        <mesh ref={ringRef} position={[0, 0.12, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.62, 0.78, 32]} />
          <meshBasicMaterial color="#fb7185" transparent opacity={0.7} />
        </mesh>
      )}
      <mesh position={[0, 0.55, 0]}>
        <cylinderGeometry args={[0.05, 0.05, 1.0, 8]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.2} />
      </mesh>
      <mesh ref={orbRef} position={[0, 1.05, 0]}>
        <octahedronGeometry args={[0.28, 0]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.8} />
      </mesh>
      <Html position={[0, 1.9, 0]} center distanceFactor={20}>
        <div
          className="whitespace-nowrap rounded-full border bg-[#070b12]/90 px-2 py-0.5 text-[9.5px] font-bold backdrop-blur"
          style={{ borderColor: color, color: pickedUp ? '#6ee7b7' : '#fecdd3' }}
        >
          {pickedUp ? 'Patient Picked Up' : label}
          {showIds && !pickedUp ? ` (${junctionId})` : ''}
        </div>
      </Html>
    </group>
  );
}

/**
 * Authoritative civic facilities anchored directly to backend junctions:
 * Ambulance Station (A1), North Hospital (A3), South Hospital (C3), and
 * the active Medical Emergency / Patient marker.
 */
export function CityFacilities({
  vm,
  layout,
  patientPickedUp,
  showIds,
}: CityFacilitiesProps) {
  const basePt = layout.junctionPoints[vm.ambulanceBaseJunction];
  const patientPt = layout.junctionPoints[vm.emergency.junction];

  return (
    <group>
      {basePt && (
        <AmbulanceStation3D
          position={[basePt.x - 1.55, 0, basePt.z - 1.55]}
          junctionId={vm.ambulanceBaseJunction}
          showIds={showIds}
        />
      )}

      {vm.hospitals.map((h) => {
        const pt = layout.junctionPoints[h.junction];
        if (!pt) return null;
        const offsetX = h.junction === 'A3' ? 1.65 : 1.55;
        const offsetZ = h.junction === 'A3' ? -1.4 : 1.55;
        return (
          <Hospital3D
            key={h.junction}
            hospital={h}
            position={[pt.x + offsetX, 0, pt.z + offsetZ]}
            showIds={showIds}
          />
        );
      })}

      {patientPt && (
        <PatientMarker3D
          position={[patientPt.x, 0, patientPt.z]}
          pickedUp={patientPickedUp}
          label="Patient Location"
          junctionId={vm.emergency.junction}
          showIds={showIds}
        />
      )}
    </group>
  );
}
