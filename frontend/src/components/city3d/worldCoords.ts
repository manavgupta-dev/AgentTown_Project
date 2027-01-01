import type { CityJunctionVM, CityViewModel } from '../../adapters/cityViewModel';

export interface WorldPoint {
  x: number;
  z: number;
}

export interface WorldLayout {
  junctionPoints: Record<string, WorldPoint>;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  depth: number;
  /** Centers of the 4 interior city blocks framed between the 3x3 grid. */
  blocks: {
    nw: WorldPoint;
    ne: WorldPoint;
    sw: WorldPoint;
    se: WorldPoint;
  };
  /** Convert backend (x, y) into centered 3D ground coordinates (X, Z). */
  toWorld: (x: number, y: number) => WorldPoint;
}

/** Scale mapping backend pixel spacing (~205px X, ~115px Y) onto a balanced square 3D grid. */
const GRID_SPACING_X = 6.4;
const GRID_SPACING_Z = 6.4;

/**
 * Deterministic backend (x, y) -> Three.js (X, 0, Z) coordinate transform.
 * Derived dynamically from actual backend junctions so roads, buildings,
 * stations, hospitals, and vehicle routes always stay perfectly aligned.
 */
export function buildWorldLayout(vm: CityViewModel): WorldLayout {
  const uniqueX = Array.from(new Set(vm.junctions.map((j) => j.x))).sort((a, b) => a - b);
  const uniqueY = Array.from(new Set(vm.junctions.map((j) => j.y))).sort((a, b) => a - b);

  const midCol = (uniqueX.length - 1) / 2;
  const midRow = (uniqueY.length - 1) / 2;

  const minRawX = uniqueX[0] ?? 0;
  const maxRawX = uniqueX[uniqueX.length - 1] ?? 1;
  const minRawY = uniqueY[0] ?? 0;
  const maxRawY = uniqueY[uniqueY.length - 1] ?? 1;
  const spanX = Math.max(maxRawX - minRawX, 1);
  const spanY = Math.max(maxRawY - minRawY, 1);

  const totalW = Math.max(uniqueX.length - 1, 1) * GRID_SPACING_X;
  const totalD = Math.max(uniqueY.length - 1, 1) * GRID_SPACING_Z;

  const toWorld = (x: number, y: number): WorldPoint => ({
    x: ((x - minRawX) / spanX - 0.5) * totalW,
    z: ((y - minRawY) / spanY - 0.5) * totalD,
  });

  const junctionPoints: Record<string, WorldPoint> = {};
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const j of vm.junctions as CityJunctionVM[]) {
    const col = uniqueX.indexOf(j.x);
    const row = uniqueY.indexOf(j.y);
    const pt: WorldPoint = {
      x: (col - midCol) * GRID_SPACING_X,
      z: (row - midRow) * GRID_SPACING_Z,
    };
    junctionPoints[j.id] = pt;
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.z < minZ) minZ = pt.z;
    if (pt.z > maxZ) maxZ = pt.z;
  }

  if (!Number.isFinite(minX)) {
    minX = -GRID_SPACING_X;
    maxX = GRID_SPACING_X;
    minZ = -GRID_SPACING_Z;
    maxZ = GRID_SPACING_Z;
  }

  const hX = GRID_SPACING_X / 2;
  const hZ = GRID_SPACING_Z / 2;

  return {
    junctionPoints,
    minX,
    maxX,
    minZ,
    maxZ,
    width: maxX - minX,
    depth: maxZ - minZ,
    blocks: {
      nw: { x: -hX, z: -hZ },
      ne: { x: hX, z: -hZ },
      sw: { x: -hX, z: hZ },
      se: { x: hX, z: hZ },
    },
    toWorld,
  };
}

/** Sample position (x, z) and yaw rotation (radians around Y) along a 3D polyline. */
export function sampleWorldPolyline(
  points: WorldPoint[],
  t: number,
): { x: number; z: number; rotY: number } {
  if (points.length === 0) return { x: 0, z: 0, rotY: 0 };
  if (points.length === 1) return { x: points[0].x, z: points[0].z, rotY: 0 };

  const clamped = Math.max(0, Math.min(1, t));
  const lengths: number[] = [];
  let total = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z);
    lengths.push(len);
    total += len;
  }
  if (total === 0) return { x: points[0].x, z: points[0].z, rotY: 0 };

  const target = clamped * total;
  let acc = 0;
  for (let i = 0; i < lengths.length; i++) {
    const segLen = lengths[i];
    if (target <= acc + segLen || i === lengths.length - 1) {
      const u = segLen > 0 ? (target - acc) / segLen : 0;
      const a = points[i];
      const b = points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      // Forward axis of our 3D vehicle meshes is +X
      return {
        x: a.x + dx * u,
        z: a.z + dz * u,
        rotY: Math.atan2(-dz, dx),
      };
    }
    acc += segLen;
  }
  const last = points[points.length - 1];
  return { x: last.x, z: last.z, rotY: 0 };
}
