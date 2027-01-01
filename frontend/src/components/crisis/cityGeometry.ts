import type { AgentMapResponse, SimJunction } from '../../types/city';

export interface Point2D {
  x: number;
  y: number;
}

export interface GridCoord {
  col: number;
  row: number;
}

export interface IsoLayout {
  width: number;
  height: number;
  viewBox: string;
  tileW: number;
  tileH: number;
  junctionPoints: Record<string, Point2D>;
  junctionGrid: Record<string, GridCoord>;
  cols: number;
  rows: number;
  toIso: (col: number, row: number) => Point2D;
}

export const MAP_WIDTH = 860;
export const MAP_HEIGHT = 560;
const ORIGIN_X = 430;
const ORIGIN_Y = 148;
const TILE_W = 148;
const TILE_H = 74;

/**
 * Projects backend junction coordinates (from GET /agents/map) into a 2:1 isometric grid.
 * Preserves exact V1 geometry for Classic City (3x3) and scales smoothly for Expanded City (5x5).
 */
export function buildIsoLayout(map: AgentMapResponse): IsoLayout {
  const uniqueX = Array.from(new Set(map.junctions.map((j: SimJunction) => j.x))).sort(
    (a, b) => a - b,
  );
  const uniqueY = Array.from(new Set(map.junctions.map((j: SimJunction) => j.y))).sort(
    (a, b) => a - b,
  );

  const isExpanded = uniqueX.length > 3 || uniqueY.length > 3;
  const width = isExpanded ? 1040 : MAP_WIDTH;
  const height = isExpanded ? 660 : MAP_HEIGHT;
  const originX = isExpanded ? 520 : ORIGIN_X;
  const originY = isExpanded ? 136 : ORIGIN_Y;
  const tileW = isExpanded ? 102 : TILE_W;
  const tileH = isExpanded ? 51 : TILE_H;
  const viewBox = isExpanded ? '-58 18 1156 654' : '12 36 836 508';

  const toIso = (col: number, row: number): Point2D => ({
    x: originX + (col - row) * tileW,
    y: originY + (col + row) * tileH,
  });

  const junctionPoints: Record<string, Point2D> = {};
  const junctionGrid: Record<string, GridCoord> = {};

  for (const j of map.junctions) {
    const col = uniqueX.indexOf(j.x);
    const row = uniqueY.indexOf(j.y);
    junctionGrid[j.id] = { col, row };
    junctionPoints[j.id] = toIso(col, row);
  }

  return {
    width,
    height,
    viewBox,
    tileW,
    tileH,
    junctionPoints,
    junctionGrid,
    cols: uniqueX.length,
    rows: uniqueY.length,
    toIso,
  };
}

/** Build SVG polygon points string for an extruded isometric box centered on base (cx, cy). */
export function isoBoxFaces(
  cx: number,
  cy: number,
  halfW: number,
  halfD: number,
  height: number,
): { top: string; left: string; right: string; shadow: string } {
  const p = (x: number, y: number) => `${x.toFixed(1)},${y.toFixed(1)}`;
  // Symmetric 2:1 isometric diamond footprint
  const n = { x: cx + (halfW - halfD), y: cy - (halfW + halfD) * 0.5 };
  const e = { x: cx + (halfW + halfD), y: cy + (halfW - halfD) * 0.5 };
  const s = { x: cx - (halfW - halfD), y: cy + (halfW + halfD) * 0.5 };
  const w = { x: cx - (halfW + halfD), y: cy - (halfW - halfD) * 0.5 };

  const tN = { x: n.x, y: n.y - height };
  const tE = { x: e.x, y: e.y - height };
  const tS = { x: s.x, y: s.y - height };
  const tW = { x: w.x, y: w.y - height };

  return {
    top: `${p(tN.x, tN.y)} ${p(tE.x, tE.y)} ${p(tS.x, tS.y)} ${p(tW.x, tW.y)}`,
    left: `${p(tW.x, tW.y)} ${p(tS.x, tS.y)} ${p(s.x, s.y)} ${p(w.x, w.y)}`,
    right: `${p(tS.x, tS.y)} ${p(tE.x, tE.y)} ${p(e.x, e.y)} ${p(s.x, s.y)}`,
    shadow: `${p(n.x + 8, n.y + 4)} ${p(e.x + 10, e.y + 5)} ${p(s.x + 4, s.y + 7)} ${p(w.x + 2, w.y + 4)}`,
  };
}

/** Generate lit window rectangles mapped onto left or right isometric building face. */
export function isoFaceWindows(
  cx: number,
  cy: number,
  halfW: number,
  halfD: number,
  height: number,
  side: 'left' | 'right',
  cols: number,
  rows: number,
): Array<{ points: string; key: string }> {
  const n = { x: cx + (halfW - halfD), y: cy - (halfW + halfD) * 0.5 };
  const e = { x: cx + (halfW + halfD), y: cy + (halfW - halfD) * 0.5 };
  const s = { x: cx - (halfW - halfD), y: cy + (halfW + halfD) * 0.5 };
  const w = { x: cx - (halfW + halfD), y: cy - (halfW - halfD) * 0.5 };
  void n;

  const p0 = side === 'left' ? w : s;
  const p1 = side === 'left' ? s : e;

  const windows: Array<{ points: string; key: string }> = [];
  for (let r = 0; r < rows; r++) {
    const v0 = (r + 0.25) / (rows + 0.2);
    const v1 = (r + 0.72) / (rows + 0.2);
    for (let c = 0; c < cols; c++) {
      const u0 = (c + 0.2) / cols;
      const u1 = (c + 0.75) / cols;

      const pt = (u: number, v: number) => {
        const bx = p0.x + (p1.x - p0.x) * u;
        const by = p0.y + (p1.y - p0.y) * u;
        return `${bx.toFixed(1)},${(by - v * height).toFixed(1)}`;
      };
      windows.push({
        key: `${side}-${r}-${c}`,
        points: `${pt(u0, v0)} ${pt(u1, v0)} ${pt(u1, v1)} ${pt(u0, v1)}`,
      });
    }
  }
  return windows;
}

/** Sample position and heading angle along a polyline for t in [0, 1].
 *  Safely skips consecutive zero-length segments so orientation never snaps. */
export function samplePolyline(
  points: Point2D[],
  t: number,
): { x: number; y: number; angleDeg: number } {
  const clean: Point2D[] = [];
  for (const pt of points) {
    const prev = clean[clean.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 1e-4) {
      clean.push(pt);
    }
  }
  if (clean.length === 0) return { x: 0, y: 0, angleDeg: 0 };
  if (clean.length === 1) return { x: clean[0].x, y: clean[0].y, angleDeg: 0 };

  const clamped = Math.max(0, Math.min(1, t));
  const segLengths: number[] = [];
  let total = 0;
  for (let i = 0; i < clean.length - 1; i++) {
    const dx = clean[i + 1].x - clean[i].x;
    const dy = clean[i + 1].y - clean[i].y;
    const len = Math.hypot(dx, dy);
    segLengths.push(len);
    total += len;
  }
  if (total === 0) return { x: clean[0].x, y: clean[0].y, angleDeg: 0 };

  const targetDist = clamped * total;
  let acc = 0;
  for (let i = 0; i < segLengths.length; i++) {
    const segLen = segLengths[i];
    if (targetDist <= acc + segLen || i === segLengths.length - 1) {
      const localT = segLen > 0 ? (targetDist - acc) / segLen : 0;
      const a = clean[i];
      const b = clean[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      return {
        x: a.x + dx * localT,
        y: a.y + dy * localT,
        angleDeg: (Math.atan2(dy, dx) * 180) / Math.PI,
      };
    }
    acc += segLen;
  }
  const last = clean[clean.length - 1];
  const prev = clean[clean.length - 2];
  return {
    x: last.x,
    y: last.y,
    angleDeg: (Math.atan2(last.y - prev.y, last.x - prev.x) * 180) / Math.PI,
  };
}

/** Deterministic pseudo-random helper for consistent window illumination patterns. */
export function isWindowLit(seed: number, r: number, c: number): boolean {
  return (seed * 31 + r * 17 + c * 13) % 5 !== 0;
}
