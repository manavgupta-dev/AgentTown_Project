interface CityLightingProps {
  isBlackout: boolean;
}

/**
 * Futuristic urban digital twin lighting rig:
 * deep-navy sky/fog, cool moonlight key with soft shadows, cyan rim light,
 * and subtle emerald ground bounce. Dims slightly during a blackout crisis.
 */
export function CityLighting({ isBlackout }: CityLightingProps) {
  return (
    <>
      <color attach="background" args={[isBlackout ? '#050b16' : '#081224']} />
      <fog attach="fog" args={[isBlackout ? '#050b16' : '#081224', 28, 62]} />

      <ambientLight intensity={isBlackout ? 0.34 : 0.48} color="#9ec5ff" />
      <hemisphereLight
        args={['#7dd3fc', '#064e3b', isBlackout ? 0.42 : 0.62]}
      />

      {/* Primary directional moonlight / key */}
      <directionalLight
        position={[14, 22, 12]}
        intensity={isBlackout ? 1.1 : 1.55}
        color="#e0f2fe"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-16}
        shadow-camera-right={16}
        shadow-camera-top={16}
        shadow-camera-bottom={-16}
        shadow-camera-near={2}
        shadow-camera-far={50}
        shadow-bias={-0.0004}
      />

      {/* Cyan futuristic rim light */}
      <directionalLight
        position={[-16, 10, -12]}
        intensity={0.7}
        color="#22d3ee"
      />

      {/* Subtle emerald atmospheric lift near South Hospital & Park */}
      <pointLight
        position={[-3.2, 2.2, 3.2]}
        intensity={3.5}
        distance={10}
        color="#10b981"
      />
    </>
  );
}
