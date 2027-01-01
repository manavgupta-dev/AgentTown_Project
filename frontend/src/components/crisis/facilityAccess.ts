/**
 * Renderer-independent Facility Access Geometry for Expanded City.
 *
 * Separates:
 *  - Authoritative backend graph junction (e.g. A1, C4, E2, A5, E5)
 *  - Visual facility building center (outside roads/junctions)
 *  - Explicit vehicle entrance / parking anchor (outside building walls)
 *
 * Driveways are strictly visual connectors — NOT navigable backend graph edges.
 * Simulation timings, routing weights, and agent decisions are never altered.
 */

import type { GridCoord, IsoLayout, Point2D } from './cityGeometry';

export interface FacilityAccessSpec {
  facilityId: string;
  kind: 'ambulance_station' | 'hospital';
  junctionId: string;
  /** Visual building center in isometric grid coordinates (col, row). */
  buildingGrid: GridCoord;
  /** Explicit vehicle entrance / parking bay in grid coords (outside building footprint). */
  entranceGrid: GridCoord;
}

export interface FacilityAccessPoints {
  junctionPt: Point2D;
  buildingPt: Point2D;
  entrancePt: Point2D;
}

export const EXPANDED_FACILITY_ACCESS: Record<string, FacilityAccessSpec> = {
  // 2 Ambulance Stations (outer corner terraces, entrances facing authoritative junction)
  'station-a1': {
    facilityId: 'station-a1',
    kind: 'ambulance_station',
    junctionId: 'A1',
    buildingGrid: { col: -0.4, row: -0.4 },
    entranceGrid: { col: -0.2, row: -0.2 },
  },
  'station-e5': {
    facilityId: 'station-e5',
    kind: 'ambulance_station',
    junctionId: 'E5',
    buildingGrid: { col: 4.4, row: 4.4 },
    entranceGrid: { col: 4.2, row: 4.2 },
  },
  // 3 Hospitals (dedicated block or east terrace, entrances outside building footprint)
  'hospital-a5': {
    facilityId: 'hospital-a5',
    kind: 'hospital',
    junctionId: 'A5',
    buildingGrid: { col: 4.44, row: -0.02 },
    entranceGrid: { col: 4.22, row: -0.01 },
  },
  'hospital-c4': {
    facilityId: 'hospital-c4',
    kind: 'hospital',
    junctionId: 'C4',
    buildingGrid: { col: 3.52, row: 1.48 },
    entranceGrid: { col: 3.26, row: 1.74 },
  },
  'hospital-e2': {
    facilityId: 'hospital-e2',
    kind: 'hospital',
    junctionId: 'E2',
    buildingGrid: { col: 1.52, row: 3.48 },
    entranceGrid: { col: 1.26, row: 3.74 },
  },
};

/** Remove consecutive near-duplicate points to avoid zero-length segment artifacts. */
export function dedupePolyline(points: Point2D[], epsilon = 0.25): Point2D[] {
  const out: Point2D[] = [];
  for (const pt of points) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > epsilon) {
      out.push(pt);
    }
  }
  return out;
}

/** Resolve junction, building, and entrance coordinates for an Expanded City facility. */
export function resolveFacilityAccess(
  facilityId: string,
  junctionId: string,
  layout: IsoLayout,
): FacilityAccessPoints {
  const spec = EXPANDED_FACILITY_ACCESS[facilityId];
  const junctionPt = layout.junctionPoints[junctionId] ?? {
    x: layout.width / 2,
    y: layout.height / 2,
  };
  if (!spec) {
    return {
      junctionPt,
      buildingPt: junctionPt,
      entrancePt: junctionPt,
    };
  }
  return {
    junctionPt,
    buildingPt: layout.toIso(spec.buildingGrid.col, spec.buildingGrid.row),
    entrancePt: layout.toIso(spec.entranceGrid.col, spec.entranceGrid.row),
  };
}

/**
 * Build complete visual Stage 1 polyline:
 *   selected station entrance bay -> station junction -> ...backend route... -> patient junction
 */
export function buildStage1VisualPath(
  stationEntrance: Point2D | null,
  stage1JunctionPoints: Point2D[],
): Point2D[] {
  if (stage1JunctionPoints.length === 0) return [];
  const raw = stationEntrance
    ? [stationEntrance, ...stage1JunctionPoints]
    : [...stage1JunctionPoints];
  return dedupePolyline(raw);
}

/**
 * Build complete visual Stage 2 polyline:
 *   patient junction -> ...backend route... -> hospital junction -> hospital entrance bay
 */
export function buildStage2VisualPath(
  stage2JunctionPoints: Point2D[],
  hospitalEntrance: Point2D | null,
): Point2D[] {
  if (stage2JunctionPoints.length === 0) return [];
  const raw = hospitalEntrance
    ? [...stage2JunctionPoints, hospitalEntrance]
    : [...stage2JunctionPoints];
  return dedupePolyline(raw);
}
