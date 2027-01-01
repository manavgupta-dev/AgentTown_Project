import { useMemo } from 'react';
import { Line } from '@react-three/drei';
import type { CityViewModel } from '../../adapters/cityViewModel';
import type { WorldLayout } from './worldCoords';

interface CityRoutesProps {
  vm: CityViewModel;
  layout: WorldLayout;
}

/**
 * Elevated glowing 3D route lines matching the isometric map color scheme:
 * - Cyan (#22d3ee): Stage 1 (Ambulance Station -> Patient)
 * - Emerald (#34d399): Stage 2 (Patient -> Selected Hospital)
 */
export function CityRoutes({ vm, layout }: CityRoutesProps) {
  const stage1Pts = useMemo<[number, number, number][]>(
    () =>
      vm.mission.stage1.nodes
        .map((id) => layout.junctionPoints[id])
        .filter((p): p is { x: number; z: number } => Boolean(p))
        .map((p) => [p.x, 0.16, p.z]),
    [vm.mission.stage1.nodes, layout],
  );

  const stage2Pts = useMemo<[number, number, number][]>(
    () =>
      vm.mission.stage2.nodes
        .map((id) => layout.junctionPoints[id])
        .filter((p): p is { x: number; z: number } => Boolean(p))
        .map((p) => [p.x, 0.19, p.z]),
    [vm.mission.stage2.nodes, layout],
  );

  return (
    <group>
      {stage1Pts.length >= 2 && (
        <Line
          points={stage1Pts}
          color="#22d3ee"
          lineWidth={4.5}
          dashed
          dashSize={0.55}
          gapSize={0.3}
        />
      )}
      {stage2Pts.length >= 2 && (
        <Line
          points={stage2Pts}
          color="#34d399"
          lineWidth={4.5}
          dashed
          dashSize={0.55}
          gapSize={0.3}
        />
      )}
    </group>
  );
}
