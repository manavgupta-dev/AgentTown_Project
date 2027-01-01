import { useEffect, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';

export type CameraPreset = 'perspective' | 'topdown' | 'follow';

interface CityCameraControlsProps {
  preset: CameraPreset;
  resetToken: number;
  ambulancePosRef: MutableRefObject<{ x: number; z: number } | null>;
}

const PERSPECTIVE_POS = new THREE.Vector3(16.5, 16.5, 17.5);
const TOPDOWN_POS = new THREE.Vector3(0.01, 25, 0.01);
const ORIGIN_TARGET = new THREE.Vector3(0, 0, 0);

/**
 * Interactive camera controls (rotate, zoom, pan) with damped inertia
 * and smooth transitions between Perspective, Top-Down, and Follow Ambulance.
 */
export function CityCameraControls({
  preset,
  resetToken,
  ambulancePosRef,
}: CityCameraControlsProps) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();
  const desiredPosRef = useRef<THREE.Vector3>(PERSPECTIVE_POS.clone());
  const desiredTargetRef = useRef<THREE.Vector3>(ORIGIN_TARGET.clone());
  const transitioningRef = useRef(false);

  useEffect(() => {
    if (preset === 'topdown') {
      desiredPosRef.current.copy(TOPDOWN_POS);
      desiredTargetRef.current.copy(ORIGIN_TARGET);
      transitioningRef.current = true;
    } else if (preset === 'perspective') {
      desiredPosRef.current.copy(PERSPECTIVE_POS);
      desiredTargetRef.current.copy(ORIGIN_TARGET);
      transitioningRef.current = true;
    }
  }, [preset, resetToken]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const lerpAlpha = 1 - Math.exp(-delta * 4.5);

    if (preset === 'follow' && ambulancePosRef.current) {
      const { x, z } = ambulancePosRef.current;
      desiredTargetRef.current.set(x, 0.4, z);
      desiredPosRef.current.set(x + 7.5, 8.5, z + 8.5);
      camera.position.lerp(desiredPosRef.current, lerpAlpha);
      controls.target.lerp(desiredTargetRef.current, lerpAlpha);
      controls.update();
      return;
    }

    if (transitioningRef.current) {
      camera.position.lerp(desiredPosRef.current, lerpAlpha);
      controls.target.lerp(desiredTargetRef.current, lerpAlpha);
      controls.update();
      if (
        camera.position.distanceTo(desiredPosRef.current) < 0.08 &&
        controls.target.distanceTo(desiredTargetRef.current) < 0.08
      ) {
        transitioningRef.current = false;
      }
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      minDistance={7}
      maxDistance={42}
      maxPolarAngle={Math.PI / 2 - 0.08}
      onStart={() => {
        transitioningRef.current = false;
      }}
    />
  );
}
