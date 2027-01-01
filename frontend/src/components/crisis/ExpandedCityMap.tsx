import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type WheelEvent,
} from 'react';
import { Minus, Plus, RotateCcw, RotateCw } from 'lucide-react';
import type { CityViewModel } from '../../adapters/cityViewModel';
import type { UseMissionPlaybackResult } from '../../hooks/useMissionPlayback';
import { formatBackupTarget } from '../../utils/formatters';
import { buildIsoLayout, samplePolyline, type Point2D } from './cityGeometry';
import {
  buildFireVisualPath,
  buildStage1VisualPath,
  buildStage2VisualPath,
  EXPANDED_FACILITY_ACCESS,
  resolveFacilityAccess,
} from './facilityAccess';
import {
  AmbulanceSprite,
  AmbulanceStation,
  FireEngineSprite,
  FireStation,
  HospitalBuilding,
  IsoBuilding,
  IsoTree,
  PatientEmergencyMarker,
  PowerSubstation,
  RoadBarricade,
  StreetLight,
  TrafficSignal,
  WasteFacility,
  WasteTruckSprite,
  type HoverHandler,
  type TooltipInfo,
} from './IsoBuildings';
import type { AgentMapResponse } from '../../types/city';

interface ExpandedCityMapProps {
  map: AgentMapResponse;
  vm: CityViewModel;
  playback: UseMissionPlaybackResult;
  onReplayMission: () => void;
  simpleMode?: boolean;
}

const MIN_ZOOM = 0.75;
const MAX_ZOOM = 2.5;

const BADGE_CLASSES: Record<NonNullable<TooltipInfo['badgeTone']>, string> = {
  emerald: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35',
  cyan: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/35',
  amber: 'bg-amber-500/20 text-amber-300 border-amber-500/35',
  rose: 'bg-rose-500/20 text-rose-300 border-rose-500/35',
  slate: 'bg-slate-700/60 text-slate-300 border-slate-600/60',
};

function diamondPoints(cx: number, cy: number, hw: number, hh: number): string {
  return `${cx},${cy - hh} ${cx + hw},${cy} ${cx},${cy + hh} ${cx - hw},${cy}`;
}

/** Deterministic block assignments for all 16 interior blocks of the 5x5 grid.
 *  5 blocks are reserved exclusively for authoritative facilities (zero building collisions). */
interface BlockDef {
  col: number;
  row: number;
  kind: 'park' | 'residential' | 'commercial' | 'facility';
  seed: number;
}

const EXPANDED_BLOCKS: BlockDef[] = [
  // Row 0
  { col: 0, row: 0, kind: 'residential', seed: 3 },
  { col: 1, row: 0, kind: 'commercial', seed: 7 },
  { col: 2, row: 0, kind: 'commercial', seed: 11 },
  { col: 3, row: 0, kind: 'commercial', seed: 13 },
  // Row 1
  { col: 0, row: 1, kind: 'park', seed: 17 },
  { col: 1, row: 1, kind: 'facility', seed: 19 }, // West Recycling Depot (B2)
  { col: 2, row: 1, kind: 'park', seed: 23 },
  { col: 3, row: 1, kind: 'facility', seed: 29 }, // Central General Hospital (C4)
  // Row 2
  { col: 0, row: 2, kind: 'residential', seed: 31 },
  { col: 1, row: 2, kind: 'residential', seed: 37 },
  { col: 2, row: 2, kind: 'commercial', seed: 41 },
  { col: 3, row: 2, kind: 'facility', seed: 43 }, // East Transfer Station (D4)
  // Row 3
  { col: 0, row: 3, kind: 'facility', seed: 47 }, // South-West Substation (D2)
  { col: 1, row: 3, kind: 'facility', seed: 53 }, // South Community Hospital (E2)
  { col: 2, row: 3, kind: 'park', seed: 59 },
  { col: 3, row: 3, kind: 'residential', seed: 61 },
];

/** Dedicated visual grid slots for non-driveway Expanded City facilities
 *  (substations and waste depots). Hospitals, EMS stations, and fire stations use
 *  EXPANDED_FACILITY_ACCESS so building centers and vehicle entrances stay separated. */
export const EXPANDED_SECONDARY_SLOTS: Record<string, { col: number; row: number }> = {
  'substation-a4': { col: 3.0, row: -0.44 },
  'substation-d2': { col: 0.5, row: 3.5 },
  'waste-b2': { col: 1.5, row: 1.5 },
  'waste-d4': { col: 3.5, row: 2.5 },
};

interface LabelPlacement {
  id: string;
  anchorX: number;
  anchorY: number;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  subtext?: string;
  stroke: string;
  textFill: string;
  bg: string;
  priority: number;
}

/** Deterministic vertical collision avoidance for unscaled semantic labels. */
function resolveLabelCollisions(labels: LabelPlacement[]): LabelPlacement[] {
  const ordered = [...labels].sort((a, b) => b.priority - a.priority);
  const placed: LabelPlacement[] = [];

  for (const raw of ordered) {
    const cur = { ...raw };
    for (let step = 0; step < 8; step++) {
      const hit = placed.find(
        (p) =>
          Math.abs(cur.x - p.x) < (cur.w + p.w) / 2 + 6 &&
          Math.abs(cur.y - p.y) < (cur.h + p.h) / 2 + 3,
      );
      if (!hit) break;
      // Nudge away vertically so leader line stays crisp and readable
      cur.y += cur.y <= hit.y ? -18 : 18;
    }
    placed.push(cur);
  }
  return placed;
}

interface DepthItem {
  key: string;
  sortY: number;
  node: ReactNode;
}

/**
 * Refined 8-layer 2.5D Isometric Digital Twin for the Expanded City profile
 * (25 junctions, 40 roads, 5 districts, 3 hospitals, 2 EMS stations,
 * 2 fire stations, 2 power substations, 2 waste facilities).
 *
 * Layers:
 *  1. City platform slab & ambient shadow
 *  2. Clipped district & blackout ground overlays + district labels
 *  3. All 40 authoritative roads & lane markings
 *  4. All 25 authoritative junction pads & facility apron connectors
 *  5. Single unified depth-sorted physical scene (buildings, trees, facilities, vehicles, barricades)
 *  6. Semantic route & closure overlays (stay readable behind tall towers)
 *  7. Collision-free unscaled semantic labels with leader lines
 *  8. Viewport HUD controls & non-overlapping footer legend bar
 */
export function ExpandedCityMap({
  map,
  vm,
  playback,
  onReplayMission,
  simpleMode = false,
}: ExpandedCityMapProps) {
  const layout = useMemo(() => buildIsoLayout(map), [map]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point2D>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef({ active: false, startX: 0, startY: 0, panX: 0, panY: 0 });
  const [tooltip, setTooltip] = useState<{
    info: TooltipInfo;
    x: number;
    y: number;
  } | null>(null);
  const [ambientClock, setAmbientClock] = useState(0);

  useEffect(() => {
    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setAmbientClock((now - start) / 1000);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const ambientCars = useMemo(() => {
    const eligible = vm.decorative.ambientTrafficRoadIds;
    const count = Math.min(14, eligible.length);
    return Array.from({ length: count }).map((_, i) => ({
      roadId: eligible[Math.floor((i * eligible.length) / count)],
      speed: 0.064 + (i % 4) * 0.01,
      offset: (i * 0.29) % 1,
      direction: (i % 2 === 0 ? 1 : -1) as 1 | -1,
      color: i % 5 === 0 ? '#38bdf8' : i % 2 === 0 ? '#64748b' : '#475569',
    }));
  }, [vm.decorative.ambientTrafficRoadIds]);

  const facilityPos = useCallback(
    (id: string, fallbackJunction: string): Point2D => {
      if (EXPANDED_FACILITY_ACCESS[id]) {
        return resolveFacilityAccess(id, fallbackJunction, layout).buildingPt;
      }
      const slot = EXPANDED_SECONDARY_SLOTS[id];
      if (slot) return layout.toIso(slot.col, slot.row);
      return layout.junctionPoints[fallbackJunction] ?? { x: layout.width / 2, y: layout.height / 2 };
    },
    [layout],
  );

  // Active selected dispatch station and destination hospital access anchors
  const selectedStationVM =
    vm.ambulanceStations.find((s) => s.isSelectedDispatch) ?? vm.ambulanceStations[0] ?? null;
  const selectedHospitalVM =
    vm.hospitals.find((h) => h.isDestination) ?? null;

  const activeStationAccess = useMemo(
    () =>
      selectedStationVM
        ? resolveFacilityAccess(selectedStationVM.id, selectedStationVM.junction, layout)
        : null,
    [selectedStationVM, layout],
  );

  const activeHospitalAccess = useMemo(
    () =>
      selectedHospitalVM
        ? resolveFacilityAccess(selectedHospitalVM.id, selectedHospitalVM.junction, layout)
        : null,
    [selectedHospitalVM, layout],
  );

  // Active selected fire station & authoritative fire response polyline
  const selectedFireStationVM =
    vm.fireResponse.hasValidRoute && vm.fireResponse.stationId
      ? vm.fireStations.find((fs) => fs.id === vm.fireResponse.stationId) ?? null
      : null;

  const activeFireStationAccess = useMemo(
    () =>
      selectedFireStationVM
        ? resolveFacilityAccess(
            selectedFireStationVM.id,
            selectedFireStationVM.junction,
            layout,
          )
        : null,
    [selectedFireStationVM, layout],
  );

  const fireRoutePoints = useMemo<Point2D[]>(
    () =>
      vm.fireResponse.hasValidRoute
        ? vm.fireResponse.routeNodes
            .map((id) => layout.junctionPoints[id])
            .filter((p): p is Point2D => Boolean(p))
        : [],
    [vm.fireResponse.hasValidRoute, vm.fireResponse.routeNodes, layout],
  );

  const fireVisualPoints = useMemo<Point2D[]>(
    () =>
      vm.fireResponse.hasValidRoute
        ? buildFireVisualPath(activeFireStationAccess?.entrancePt ?? null, fireRoutePoints, 14)
        : [],
    [vm.fireResponse.hasValidRoute, activeFireStationAccess, fireRoutePoints],
  );

  const firePathD = useMemo(
    () =>
      fireVisualPoints
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(' '),
    [fireVisualPoints],
  );

  const fireEnginePose = useMemo(() => {
    if (!vm.fireResponse.hasValidRoute || playback.fireSegment === 'none') return null;
    if (fireVisualPoints.length < 2) return null;
    return samplePolyline(fireVisualPoints, playback.fireSegmentProgress);
  }, [
    vm.fireResponse.hasValidRoute,
    playback.fireSegment,
    playback.fireSegmentProgress,
    fireVisualPoints,
  ]);

  const stage1Points = useMemo<Point2D[]>(
    () =>
      vm.mission.stage1.nodes
        .map((id) => layout.junctionPoints[id])
        .filter((p): p is Point2D => Boolean(p)),
    [vm.mission.stage1.nodes, layout],
  );
  const stage2Points = useMemo<Point2D[]>(
    () =>
      vm.mission.stage2.nodes
        .map((id) => layout.junctionPoints[id])
        .filter((p): p is Point2D => Boolean(p)),
    [vm.mission.stage2.nodes, layout],
  );

  // Full visual polylines including station exit driveway & hospital entrance driveway
  const stage1VisualPoints = useMemo<Point2D[]>(
    () =>
      vm.mission.hasResult
        ? buildStage1VisualPath(activeStationAccess?.entrancePt ?? null, stage1Points)
        : [],
    [vm.mission.hasResult, activeStationAccess, stage1Points],
  );
  const stage2VisualPoints = useMemo<Point2D[]>(
    () =>
      vm.mission.hasResult
        ? buildStage2VisualPath(stage2Points, activeHospitalAccess?.entrancePt ?? null)
        : [],
    [vm.mission.hasResult, stage2Points, activeHospitalAccess],
  );

  const stage1PathD = useMemo(
    () =>
      stage1VisualPoints
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(' '),
    [stage1VisualPoints],
  );
  const stage2PathD = useMemo(
    () =>
      stage2VisualPoints
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(' '),
    [stage2VisualPoints],
  );

  const ambulancePose = useMemo(() => {
    if (!vm.mission.hasResult || playback.segment === 'none') return null;
    if (playback.segment === 'stage1') {
      return stage1VisualPoints.length >= 2
        ? samplePolyline(stage1VisualPoints, playback.segmentProgress)
        : null;
    }
    if (playback.segment === 'pickup') {
      // Hold precisely at the patient location keeping the Stage 1 arrival heading
      if (stage1VisualPoints.length >= 2) {
        return samplePolyline(stage1VisualPoints, 1);
      }
      const pt = stage2Points[0] ?? stage1Points[stage1Points.length - 1];
      return pt ? { x: pt.x, y: pt.y, angleDeg: 0 } : null;
    }
    // Stage 2 ('stage2' including 'entering_hospital') & 'complete' (parked at entrance bay)
    return stage2VisualPoints.length >= 2
      ? samplePolyline(stage2VisualPoints, playback.segmentProgress)
      : null;
  }, [
    vm.mission.hasResult,
    playback.segment,
    playback.segmentProgress,
    stage1VisualPoints,
    stage2VisualPoints,
    stage1Points,
    stage2Points,
  ]);

  const handleHover: HoverHandler = useCallback((info: TooltipInfo, e: MouseEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setTooltip({ info, x: e.clientX - rect.left, y: e.clientY - rect.top });
  }, []);
  const handleLeave = useCallback(() => setTooltip(null), []);

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.14 : -0.14;
    setZoom((z) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((z + delta).toFixed(2)))));
  };
  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    setIsDragging(true);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  };
  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    setPan({
      x: dragRef.current.panX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.panY + (e.clientY - dragRef.current.startY),
    });
  };
  const handlePointerUp = () => {
    dragRef.current.active = false;
    setIsDragging(false);
  };

  // Expanded island platform (pad=0.78 keeps all corner/terrace facilities comfortably inside)
  const pad = 0.78;
  const islN = layout.toIso(-pad, -pad);
  const islE = layout.toIso(layout.cols - 1 + pad, -pad);
  const islS = layout.toIso(layout.cols - 1 + pad, layout.rows - 1 + pad);
  const islW = layout.toIso(-pad, layout.rows - 1 + pad);
  const slabDepth = 20;

  // Restrained North District blackout polygon covering Row A (A4–A5 substation zone)
  const outagePoly = useMemo(() => {
    const p1 = layout.toIso(2.55, -0.62);
    const p2 = layout.toIso(4.68, -0.62);
    const p3 = layout.toIso(4.68, 0.52);
    const p4 = layout.toIso(2.55, 0.52);
    return `${p1.x},${p1.y} ${p2.x},${p2.y} ${p3.x},${p3.y} ${p4.x},${p4.y}`;
  }, [layout]);

  const isBlackout = vm.crisis.isBlackout;
  const signalsPowered = !isBlackout || vm.crisis.backupTarget === 'traffic signals';
  const totalArrivalMinutes =
    vm.metrics?.total_mission_minutes ?? vm.missions[0]?.total_minutes ?? null;
  const destinationHospitalVM = selectedHospitalVM;
  const patientPt = layout.junctionPoints[vm.emergency.junction];

  // Build static + dynamic depth-sorted items (Layer 5)
  const staticDepthItems = useMemo<DepthItem[]>(() => {
    const items: DepthItem[] = [];

    // 1. Decorative buildings & parks inside the 11 non-facility blocks
    for (const blk of EXPANDED_BLOCKS) {
      if (blk.kind === 'facility') continue;
      const c = layout.toIso(blk.col + 0.5, blk.row + 0.5);
      const dimmed = isBlackout && blk.row === 0 && blk.col >= 2 && !vm.crisis.northHospitalBackedUp;

      if (blk.kind === 'park') {
        items.push({
          key: `park-${blk.col}-${blk.row}`,
          sortY: c.y,
          node: (
            <g>
              <IsoTree x={c.x - 22} y={c.y - 3} scale={0.72} />
              <IsoTree x={c.x + 20} y={c.y - 5} scale={0.68} />
              <IsoTree x={c.x - 6} y={c.y + 10} scale={0.64} />
              <IsoTree x={c.x + 14} y={c.y + 9} scale={0.58} />
              <StreetLight x={c.x - 32} y={c.y + 2} dimmed={dimmed} />
            </g>
          ),
        });
      } else if (blk.kind === 'commercial') {
        // Set back cleanly inside diamond block pad (zero road overlap)
        items.push({
          key: `comm-a-${blk.col}-${blk.row}`,
          sortY: c.y - 3,
          node: (
            <IsoBuilding
              cx={c.x - 13}
              cy={c.y - 3}
              halfW={10.5}
              halfD={9}
              height={26 + (blk.seed % 14)}
              topColor={dimmed ? '#252936' : '#1e3a5f'}
              leftColor={dimmed ? '#171a24' : '#0f2942'}
              rightColor={dimmed ? '#10131c' : '#0a1c2e'}
              windowColor="#38bdf8"
              windowCols={2}
              windowRows={4}
              seed={blk.seed}
              dimmed={dimmed}
              rooftopAccent="cyan"
              tooltip={{
                title: 'Commercial Tower',
                badge: 'DECORATIVE',
                badgeTone: 'cyan',
                lines: ['Expanded City skyline building (non-simulation)'],
              }}
              onHover={handleHover}
              onLeave={handleLeave}
            />
          ),
        });
        items.push({
          key: `comm-b-${blk.col}-${blk.row}`,
          sortY: c.y + 5,
          node: (
            <IsoBuilding
              cx={c.x + 15}
              cy={c.y + 5}
              halfW={9}
              halfD={8}
              height={18 + (blk.seed % 10)}
              topColor={dimmed ? '#232836' : '#1d3759'}
              leftColor={dimmed ? '#181c28' : '#102c48'}
              rightColor={dimmed ? '#0f131b' : '#0b1e33'}
              windowColor="#34d399"
              windowCols={2}
              windowRows={3}
              seed={blk.seed + 5}
              dimmed={dimmed}
              rooftopAccent="emerald"
            />
          ),
        });
      } else {
        // Residential block (modest proportions, warm amber lit windows)
        items.push({
          key: `res-a-${blk.col}-${blk.row}`,
          sortY: c.y + 1,
          node: (
            <IsoBuilding
              cx={c.x - 14}
              cy={c.y + 1}
              halfW={9.5}
              halfD={8}
              height={17 + (blk.seed % 8)}
              topColor="#334155"
              leftColor="#1e293b"
              rightColor="#0f172a"
              windowColor="#fde68a"
              windowCols={2}
              windowRows={3}
              seed={blk.seed}
              dimmed={dimmed}
              rooftopAccent="solar"
              tooltip={{
                title: 'Residential Complex',
                badge: 'DECORATIVE',
                badgeTone: 'slate',
                lines: ['Expanded City housing block (non-simulation)'],
              }}
              onHover={handleHover}
              onLeave={handleLeave}
            />
          ),
        });
        items.push({
          key: `res-b-${blk.col}-${blk.row}`,
          sortY: c.y + 6,
          node: (
            <IsoBuilding
              cx={c.x + 14}
              cy={c.y + 6}
              halfW={8.5}
              halfD={7.5}
              height={14 + (blk.seed % 6)}
              topColor="#2b3a4f"
              leftColor="#1b293b"
              rightColor="#0f1826"
              windowColor="#fde68a"
              windowCols={2}
              windowRows={2}
              seed={blk.seed + 9}
              dimmed={dimmed}
            />
          ),
        });
        items.push({
          key: `res-t-${blk.col}-${blk.row}`,
          sortY: c.y - 8,
          node: <IsoTree x={c.x + 2} y={c.y - 10} scale={0.5} />,
        });
      }
    }

    // 2. 16 Traffic Signals anchored to backend signal_junctions
    for (const jid of vm.signalJunctions) {
      const pt = layout.junctionPoints[jid];
      if (!pt) continue;
      items.push({
        key: `sig-${jid}`,
        sortY: pt.y - 4,
        node: (
          <g pointerEvents="none" transform={`translate(${pt.x + 13}, ${pt.y - 3}) scale(0.68)`}>
            <TrafficSignal x={0} y={0} state={signalsPowered ? 'green' : 'off'} />
          </g>
        ),
      });
    }

    // 3. 2 Power Substations (physical mesh; labels rendered in Layer 7)
    for (const sub of vm.substations) {
      const p = facilityPos(sub.id, sub.junction);
      items.push({
        key: sub.id,
        sortY: p.y,
        node: (
          <g transform={`translate(${p.x}, ${p.y}) scale(0.76)`}>
            <PowerSubstation
              cx={0}
              cy={0}
              blackout={sub.isOutage}
              backupActive={false}
              tooltip={{
                title: sub.name,
                badge: sub.isOutage ? 'OFFLINE' : 'ONLINE',
                badgeTone: sub.isOutage ? 'rose' : 'amber',
                lines: [
                  `Junction: ${sub.junction}`,
                  sub.isOutage
                    ? 'Substation failure triggered blackout'
                    : 'Grid power nominal',
                  vm.mission.hasResult
                    ? `Backup allocation: ${formatBackupTarget(vm.crisis.backupTarget)}`
                    : 'Preview state — run simulation to evaluate backup allocation',
                ],
              }}
              onHover={handleHover}
              onLeave={handleLeave}
            />
          </g>
        ),
      });
    }

    // 4. 2 Waste Facilities
    for (const wf of vm.wasteFacilities) {
      const p = facilityPos(wf.id, wf.junction);
      items.push({
        key: wf.id,
        sortY: p.y,
        node: (
          <WasteFacility
            cx={p.x}
            cy={p.y}
            tooltip={{
              title: wf.name,
              badge: 'WASTE DEPOT',
              badgeTone: 'emerald',
              lines: [
                `Junction: ${wf.junction}`,
                `Associated corridor: ${wf.roads.join(', ') || '—'}`,
              ],
            }}
            onHover={handleHover}
            onLeave={handleLeave}
          />
        ),
      });
    }

    // 5. 2 Fire Stations (connected via authoritative Fire & Rescue Agent)
    for (const fs of vm.fireStations) {
      const p = facilityPos(fs.id, fs.junction);
      const isDispatched =
        vm.fireResponse.hasValidRoute && vm.fireResponse.stationId === fs.id;
      items.push({
        key: fs.id,
        sortY: p.y,
        node: (
          <FireStation
            cx={p.x}
            cy={p.y}
            tooltip={{
              title: fs.name,
              badge: isDispatched
                ? playback.firePhase === 'contained'
                  ? 'CONTAINED'
                  : playback.firePhase === 'suppression'
                    ? 'SUPPRESSING'
                    : playback.firePhase === 'on_scene'
                      ? 'ON SCENE'
                      : 'DISPATCHED'
                : 'STANDBY',
              badgeTone: isDispatched
                ? playback.firePhase === 'contained'
                  ? 'emerald'
                  : 'amber'
                : 'slate',
              lines: [
                `Junction: ${fs.junction}`,
                ...(isDispatched && vm.fireResponse.responseMinutes !== null
                  ? [
                      `Status: ${playback.firePhaseLabel}`,
                      `Response: ${vm.fireResponse.responseMinutes} min · Suppression: ${vm.fireResponse.suppressionMinutes} min`,
                      ...(vm.fireResponse.routeRoads.length > 0
                        ? [`Route: ${vm.fireResponse.routeRoads.join(' → ')}`]
                        : []),
                    ]
                  : ['Ready for fire & rescue dispatch']),
              ],
            }}
            onHover={handleHover}
            onLeave={handleLeave}
          />
        ),
      });
    }

    // 6. 2 Ambulance Stations (hideLabels=true so Layer 7 renders unscaled crisp labels)
    for (const st of vm.ambulanceStations) {
      const p = facilityPos(st.id, st.junction);
      items.push({
        key: st.id,
        sortY: p.y,
        node: (
          <g transform={`translate(${p.x}, ${p.y}) scale(0.84)`}>
            <AmbulanceStation
              cx={0}
              cy={0}
              junctionId={st.junction}
              hideLabels
              tooltip={{
                title: st.name,
                badge: vm.mission.hasResult
                  ? st.isSelectedDispatch
                    ? 'DISPATCHED BASE'
                    : 'STANDBY BASE'
                  : 'EMS BASE',
                badgeTone: vm.mission.hasResult && st.isSelectedDispatch ? 'cyan' : 'slate',
                lines: [
                  `Junction: ${st.junction}`,
                  vm.mission.hasResult
                    ? st.isSelectedDispatch
                      ? 'Selected fastest reachable station for active mission'
                      : 'Evaluated deterministically during dispatch'
                    : 'Ready — closest reachable station selected on run',
                ],
              }}
              onHover={handleHover}
              onLeave={handleLeave}
            />
          </g>
        ),
      });
    }

    // 7. 3 Hospitals (hideLabels=true so Layer 7 renders unscaled crisp labels)
    for (const h of vm.hospitals) {
      const p = facilityPos(h.id, h.junction);
      items.push({
        key: h.id,
        sortY: p.y,
        node: (
          <g transform={`translate(${p.x}, ${p.y}) scale(0.8)`}>
            <HospitalBuilding
              cx={0}
              cy={0}
              name={h.name}
              isDestination={h.isDestination}
              isOutage={h.isOutage || h.isUnavailable}
              hasBackupPower={h.hasBackupPower}
              hideLabels
              tooltip={{
                title: h.name,
                badge: h.isUnavailable
                  ? 'OVERCAPACITY'
                  : h.isOutage
                    ? 'BLACKOUT'
                    : h.hasBackupPower
                      ? 'BACKUP ACTIVE'
                      : h.isDestination
                        ? 'DESTINATION'
                        : 'ONLINE',
                badgeTone: h.isUnavailable
                  ? 'rose'
                  : h.isOutage
                    ? 'rose'
                    : h.hasBackupPower
                      ? 'amber'
                      : h.isDestination
                        ? 'emerald'
                        : 'cyan',
                lines: [
                  `Junction: ${h.junction}`,
                  ...(h.isUnavailable
                    ? ['Hospital admission diversion: full / cannot accept patient']
                    : []),
                  h.isOutage
                    ? 'Offline during North Substation blackout (no backup assigned)'
                    : h.hasBackupPower
                      ? 'Backup power prioritized by CityCoordinator'
                      : 'Grid power nominal',
                  ...(h.isDestination && totalArrivalMinutes !== null
                    ? [`Selected destination · Total ${totalArrivalMinutes} min`]
                    : !vm.mission.hasResult
                      ? ['Run simulation to evaluate hospital selection']
                      : []),
                ],
              }}
              onHover={handleHover}
              onLeave={handleLeave}
            />
          </g>
        ),
      });
    }

    // 8. Closed-road physical barricades
    for (const road of vm.roads) {
      if (!road.isClosed) continue;
      const a = layout.junctionPoints[road.start];
      const b = layout.junctionPoints[road.end];
      if (!a || !b) continue;
      const angleDeg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      items.push({
        key: `bar-${road.id}`,
        sortY: (a.y + b.y) / 2,
        node: (
          <g transform={`translate(${(a.x + b.x) / 2}, ${(a.y + b.y) / 2}) scale(0.72)`}>
            <RoadBarricade x={0} y={0} angleDeg={angleDeg} />
          </g>
        ),
      });
    }

    return items.sort((a, b) => a.sortY - b.sortY);
  }, [
    layout,
    isBlackout,
    vm.crisis.northHospitalBackedUp,
    vm.crisis.backupTarget,
    vm.signalJunctions,
    vm.substations,
    vm.wasteFacilities,
    vm.fireStations,
    vm.fireResponse.hasValidRoute,
    vm.fireResponse.stationId,
    vm.fireResponse.responseMinutes,
    vm.fireResponse.suppressionMinutes,
    vm.fireResponse.routeRoads,
    playback.firePhase,
    playback.firePhaseLabel,
    vm.ambulanceStations,
    vm.hospitals,
    vm.roads,
    vm.mission.hasResult,
    signalsPowered,
    totalArrivalMinutes,
    facilityPos,
    handleHover,
    handleLeave,
  ]);

  // Layer 7: Collision-free unscaled semantic labels with leader lines
  const semanticLabels = useMemo<LabelPlacement[]>(() => {
    const raw: LabelPlacement[] = [];

    // Highest priority: 3 Hospitals
    for (const h of vm.hospitals) {
      const p = facilityPos(h.id, h.junction);
      const status = h.isUnavailable
        ? ' · FULL'
        : h.isOutage
          ? ' · Offline'
          : h.hasBackupPower
            ? ' · Backup ⚡'
            : h.statusBadge === 'limited'
              ? ' · Limited'
              : '';
      const text = `${h.name}${status}`;
      const w = Math.max(104, text.length * 5.6 + 16);
      const stroke = h.isUnavailable
        ? '#e879f9'
        : h.isOutage
          ? '#fb7185'
          : h.hasBackupPower || h.statusBadge === 'limited'
            ? '#fbbf24'
            : h.isDestination
              ? '#34d399'
              : '#38bdf8';
      raw.push({
        id: h.id,
        anchorX: p.x,
        anchorY: p.y - 42,
        x: p.x + (h.junction === 'A5' ? -12 : 0),
        y: p.y - 68,
        w,
        h: 17,
        text,
        stroke,
        textFill: h.isOutage ? '#fecdd3' : h.isDestination ? '#a7f3d0' : '#e2e8f0',
        bg: 'rgba(7, 11, 18, 0.93)',
        priority: h.isDestination ? 100 : 90,
      });
    }

    // High priority: Ambulance Stations
    for (const st of vm.ambulanceStations) {
      const p = facilityPos(st.id, st.junction);
      const active = vm.mission.hasResult && st.isSelectedDispatch;
      const text = simpleMode
        ? active
          ? 'Active EMS Base'
          : 'EMS Station'
        : `EMS (${st.junction})${active ? ' ★' : ''}`;
      const w = Math.max(78, text.length * 5.8 + 14);
      raw.push({
        id: st.id,
        anchorX: p.x,
        anchorY: p.y - 18,
        x: p.x,
        y: st.junction === 'A1' ? p.y - 40 : p.y + 34,
        w,
        h: 16,
        text,
        stroke: active ? '#22d3ee' : '#38bdf8',
        textFill: active ? '#a5f3fc' : '#bae6fd',
        bg: 'rgba(7, 11, 18, 0.92)',
        priority: active ? 95 : 70,
      });
    }

    // Patient marker label
    if (patientPt) {
      const text = playback.patientPickedUp
        ? 'Patient Picked Up'
        : simpleMode
          ? 'Patient Location'
          : `Patient (${vm.emergency.junction})`;
      const w = Math.max(92, text.length * 5.8 + 16);
      raw.push({
        id: 'patient-marker',
        anchorX: patientPt.x,
        anchorY: patientPt.y - 24,
        x: patientPt.x,
        y: patientPt.y - 48,
        w,
        h: 17,
        text,
        stroke: playback.patientPickedUp ? '#34d399' : '#fb7185',
        textFill: playback.patientPickedUp ? '#a7f3d0' : '#fecdd3',
        bg: playback.patientPickedUp ? 'rgba(6,78,59,0.92)' : 'rgba(76,5,25,0.92)',
        priority: 98,
      });
    }

    // Secondary infrastructure labels (compact in Simple Mode, explicit in Advanced Mode)
    for (const fs of vm.fireStations) {
      const p = facilityPos(fs.id, fs.junction);
      const text = simpleMode ? 'Fire Station' : `Fire (${fs.junction})`;
      raw.push({
        id: fs.id,
        anchorX: p.x,
        anchorY: p.y - 24,
        x: fs.junction === 'B1' ? p.x - 14 : p.x + 14,
        y: p.y - 42,
        w: Math.max(62, text.length * 5.6 + 14),
        h: 15,
        text,
        stroke: '#fb7185',
        textFill: '#fecdd3',
        bg: 'rgba(7, 11, 18, 0.88)',
        priority: 45,
      });
    }

    if (!simpleMode) {
      for (const sub of vm.substations) {
        const p = facilityPos(sub.id, sub.junction);
        const text = `Substation (${sub.junction})${sub.isOutage ? ' !' : ''}`;
        raw.push({
          id: sub.id,
          anchorX: p.x,
          anchorY: p.y - 18,
          x: p.x,
          y: p.y - 36,
          w: Math.max(82, text.length * 5.4 + 14),
          h: 15,
          text,
          stroke: sub.isOutage ? '#fb7185' : '#fbbf24',
          textFill: sub.isOutage ? '#fecdd3' : '#fde68a',
          bg: 'rgba(7, 11, 18, 0.9)',
          priority: sub.isOutage ? 75 : 35,
        });
      }
      for (const wf of vm.wasteFacilities) {
        const p = facilityPos(wf.id, wf.junction);
        const text = `Waste (${wf.junction})`;
        raw.push({
          id: wf.id,
          anchorX: p.x,
          anchorY: p.y - 16,
          x: p.x,
          y: p.y - 32,
          w: 66,
          h: 15,
          text,
          stroke: '#10b981',
          textFill: '#a7f3d0',
          bg: 'rgba(7, 11, 18, 0.88)',
          priority: 30,
        });
      }
    }

    return resolveLabelCollisions(raw);
  }, [
    vm.hospitals,
    vm.ambulanceStations,
    vm.fireStations,
    vm.substations,
    vm.wasteFacilities,
    vm.emergency.junction,
    vm.mission.hasResult,
    patientPt,
    playback.patientPickedUp,
    simpleMode,
    facilityPos,
  ]);

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          handlePointerUp();
          handleLeave();
        }}
        className="city-grid-bg relative overflow-hidden rounded-xl border border-slate-800/70 bg-[radial-gradient(ellipse_at_50%_45%,#152c4a_0%,#081222_82%)] select-none"
        style={{ cursor: isDragging ? 'grabbing' : 'grab' }}
      >
        {/* Top-left floating status pills (Preview vs Active vs Completed) */}
        <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap items-center gap-1.5">
          {!simpleMode && (
            <span className="rounded-full border border-cyan-500/30 bg-[#070b12]/88 px-2.5 py-1 font-mono text-[10px] font-semibold tracking-wider text-cyan-300 backdrop-blur">
              EXPANDED 5×5 CITY
            </span>
          )}
          {playback.phase !== 'idle' ? (
            <span
              className={`rounded-full border px-2.5 py-1 text-[10.5px] font-semibold backdrop-blur ${
                playback.phase === 'arrived'
                  ? 'border-emerald-400/50 bg-emerald-950/92 text-emerald-200'
                  : playback.phase === 'pickup' || playback.phase === 'entering_hospital'
                    ? 'border-amber-400/45 bg-amber-950/92 text-amber-200'
                    : 'border-cyan-400/45 bg-cyan-950/92 text-cyan-200'
              }`}
            >
              {playback.phaseLabel}
            </span>
          ) : (
            <span className="rounded-full border border-slate-700/80 bg-[#070b12]/85 px-2.5 py-1 text-[10px] font-medium text-slate-300 backdrop-blur">
              Crisis Preview
            </span>
          )}
          {vm.crisis.fireIncident && playback.firePhase !== 'standby' && (
            <span
              className={`rounded-full border px-2.5 py-1 text-[10.5px] font-semibold backdrop-blur ${
                playback.firePhase === 'contained'
                  ? 'border-emerald-400/50 bg-emerald-950/92 text-emerald-200'
                  : playback.firePhase === 'failed' || playback.firePhase === 'unavailable'
                    ? 'border-rose-400/45 bg-rose-950/92 text-rose-200'
                    : 'border-orange-400/50 bg-orange-950/92 text-orange-200'
              }`}
            >
              Fire: {playback.firePhaseLabel}
            </span>
          )}
          {isBlackout && (
            <span className="rounded-full border border-rose-500/35 bg-rose-950/88 px-2.5 py-1 text-[10px] font-semibold text-rose-200 backdrop-blur">
              {vm.crisis.northHospitalBackedUp
                ? 'Backup Power Active'
                : 'North Substation Outage'}
            </span>
          )}
          {vm.crisis.closedRoads.length > 0 && (
            <span className="rounded-full border border-rose-500/35 bg-rose-950/88 px-2.5 py-1 text-[10px] font-semibold text-rose-200 backdrop-blur">
              {simpleMode
                ? `${vm.crisis.closedRoads.length} Roads Blocked`
                : `CLOSED (${vm.crisis.closedRoads.length}): ${vm.crisis.closedRoads.join(', ')}`}
            </span>
          )}
        </div>

        {/* Top-right floating zoom/reset/replay toolbar */}
        <div className="absolute right-3 top-3 z-20 flex items-center gap-1 rounded-xl border border-slate-700/70 bg-[#070b12]/88 p-1 backdrop-blur">
          <button
            type="button"
            onClick={() =>
              setZoom((z) => Math.max(MIN_ZOOM, Number((z - 0.2).toFixed(2))))
            }
            title="Zoom out"
            aria-label="Zoom out"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[38px] text-center font-mono text-[10px] text-slate-400">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() =>
              setZoom((z) => Math.min(MAX_ZOOM, Number((z + 0.2).toFixed(2))))
            }
            title="Zoom in"
            aria-label="Zoom in"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <div className="mx-0.5 h-4 w-px bg-slate-700/80" />
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            title="Reset map view"
            aria-label="Reset map view"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!vm.mission.hasResult && !vm.fireResponse.hasValidRoute}
            onClick={onReplayMission}
            title="Replay completed simulation animation (no backend request)"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 text-[10px] font-semibold text-emerald-300 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCw className="h-3 w-3" />
            <span className="hidden sm:inline">Replay</span>
          </button>
        </div>

        {/* SVG Scene — 8 ordered layers */}
        <svg
          viewBox={layout.viewBox}
          preserveAspectRatio="xMidYMid meet"
          className="block h-auto w-full max-h-[calc(100vh-276px)] min-h-[340px]"
          role="img"
          aria-label="2.5D isometric AgentTown Expanded 25-junction smart city map"
        >
          <defs>
            <linearGradient id="expSlabTop" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#19304d" />
              <stop offset="55%" stopColor="#12233b" />
              <stop offset="100%" stopColor="#0c192c" />
            </linearGradient>
            <linearGradient id="expSlabLeft" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#1d324f" />
              <stop offset="100%" stopColor="#091220" />
            </linearGradient>
            <linearGradient id="expSlabRight" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#13243a" />
              <stop offset="100%" stopColor="#060c17" />
            </linearGradient>
            <linearGradient id="expPark" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#047857" />
              <stop offset="100%" stopColor="#059669" />
            </linearGradient>
            <clipPath id="expIslandClip">
              <polygon
                points={`${islN.x},${islN.y} ${islE.x},${islE.y} ${islS.x},${islS.y} ${islW.x},${islW.y}`}
              />
            </clipPath>
            <filter id="expNeon" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="2.6" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <g
            transform={`translate(${layout.width / 2 + pan.x}, ${layout.height / 2 + pan.y}) scale(${zoom}) translate(${-layout.width / 2}, ${-layout.height / 2})`}
          >
            {/* LAYER 1: City Platform Slab & Shadow */}
            <polygon
              points={`${islW.x},${islW.y} ${islS.x},${islS.y} ${islS.x},${islS.y + slabDepth} ${islW.x},${islW.y + slabDepth}`}
              fill="url(#expSlabLeft)"
              stroke="rgba(56,189,248,0.2)"
              strokeWidth={1}
            />
            <polygon
              points={`${islS.x},${islS.y} ${islE.x},${islE.y} ${islE.x},${islE.y + slabDepth} ${islS.x},${islS.y + slabDepth}`}
              fill="url(#expSlabRight)"
              stroke="rgba(56,189,248,0.16)"
              strokeWidth={1}
            />
            <polygon
              points={`${islN.x},${islN.y} ${islE.x},${islE.y} ${islS.x},${islS.y} ${islW.x},${islW.y}`}
              fill="url(#expSlabTop)"
              stroke="rgba(34,211,238,0.34)"
              strokeWidth={1.3}
            />

            {/* LAYER 2: Clipped District & Outage Ground Overlays */}
            <g clipPath="url(#expIslandClip)">
              {isBlackout && (
                <polygon
                  points={outagePoly}
                  fill={
                    vm.crisis.northHospitalBackedUp
                      ? 'rgba(251,191,36,0.08)'
                      : 'rgba(244,63,94,0.14)'
                  }
                  stroke={
                    vm.crisis.northHospitalBackedUp
                      ? 'rgba(251,191,36,0.45)'
                      : 'rgba(251,113,133,0.55)'
                  }
                  strokeDasharray="6 5"
                  strokeWidth={1.4}
                />
              )}

              {/* Subtle interior block pads */}
              {EXPANDED_BLOCKS.map((blk) => {
                const center = layout.toIso(blk.col + 0.5, blk.row + 0.5);
                return (
                  <g key={`pad-${blk.col}-${blk.row}`}>
                    <polygon
                      points={diamondPoints(center.x, center.y, 70, 35)}
                      fill={
                        blk.kind === 'park'
                          ? '#0c232d'
                          : blk.kind === 'facility'
                            ? '#13263d'
                            : '#0e1d30'
                      }
                      stroke={
                        blk.kind === 'park'
                          ? 'rgba(52,211,153,0.22)'
                          : 'rgba(56,189,248,0.14)'
                      }
                      strokeWidth={0.9}
                    />
                    {blk.kind === 'park' && (
                      <>
                        <polygon
                          points={diamondPoints(center.x, center.y, 49, 24.5)}
                          fill="url(#expPark)"
                          stroke="#10b981"
                          strokeOpacity={0.35}
                          strokeWidth={0.8}
                        />
                        <ellipse
                          cx={center.x - 4}
                          cy={center.y + 1}
                          rx={13}
                          ry={6.5}
                          fill="#0369a1"
                          stroke="#38bdf8"
                          strokeWidth={0.7}
                          opacity={0.78}
                        />
                      </>
                    )}
                  </g>
                );
              })}
            </g>

            {/* Restrained District Labels neatly inset along platform border */}
            <text x={675} y={134} fill="#64748b" fontSize="9.2" fontWeight="700" letterSpacing="2" transform="rotate(26.5, 675, 134)">
              NORTH DISTRICT
            </text>
            <text x={182} y={226} fill="#64748b" fontSize="9.2" fontWeight="700" letterSpacing="2" transform="rotate(-26.5, 182, 226)">
              WEST DISTRICT
            </text>
            <text x={782} y={468} fill="#64748b" fontSize="9.2" fontWeight="700" letterSpacing="2" transform="rotate(-26.5, 782, 468)">
              EAST DISTRICT
            </text>
            <text x={202} y={488} fill="#64748b" fontSize="9.2" fontWeight="700" letterSpacing="2" transform="rotate(26.5, 202, 488)">
              SOUTH DISTRICT
            </text>

            {/* Visual Facility Driveways (non-navigable access aprons for 3 Hospitals, 2 EMS Stations & 2 Fire Stations) */}
            <g pointerEvents="none">
              {[
                ...vm.ambulanceStations.map((s) => ({ id: s.id, j: s.junction, color: '#38bdf8', active: vm.mission.hasResult && s.isSelectedDispatch })),
                ...vm.hospitals.map((h) => ({ id: h.id, j: h.junction, color: '#34d399', active: h.isDestination })),
                ...vm.fireStations.map((f) => ({
                  id: f.id,
                  j: f.junction,
                  color: '#fb923c',
                  active: vm.fireResponse.hasValidRoute && vm.fireResponse.stationId === f.id,
                })),
              ].map((fac) => {
                const acc = resolveFacilityAccess(fac.id, fac.j, layout);
                return (
                  <g key={`drv-${fac.id}`}>
                    {/* Apron curb */}
                    <line
                      x1={acc.junctionPt.x}
                      y1={acc.junctionPt.y}
                      x2={acc.entrancePt.x}
                      y2={acc.entrancePt.y}
                      stroke={fac.active ? fac.color : '#334155'}
                      strokeWidth={11}
                      strokeLinecap="round"
                      opacity={fac.active ? 0.55 : 0.72}
                    />
                    {/* Apron asphalt surface */}
                    <line
                      x1={acc.junctionPt.x}
                      y1={acc.junctionPt.y}
                      x2={acc.entrancePt.x}
                      y2={acc.entrancePt.y}
                      stroke="#142235"
                      strokeWidth={6.5}
                      strokeLinecap="round"
                    />
                    {/* Driveway center guide */}
                    <line
                      x1={acc.junctionPt.x}
                      y1={acc.junctionPt.y}
                      x2={acc.entrancePt.x}
                      y2={acc.entrancePt.y}
                      stroke={fac.color}
                      strokeWidth={1.3}
                      strokeDasharray="3 3"
                      opacity={fac.active ? 0.95 : 0.55}
                    />
                    {/* Dedicated vehicle entrance / parking bay marker outside building footprint */}
                    <ellipse
                      cx={acc.entrancePt.x}
                      cy={acc.entrancePt.y}
                      rx={6.8}
                      ry={3.8}
                      fill={fac.active ? 'rgba(16,185,129,0.28)' : 'rgba(15,23,42,0.85)'}
                      stroke={fac.color}
                      strokeWidth={fac.active ? 1.4 : 0.9}
                      opacity={fac.active ? 1 : 0.78}
                    />
                  </g>
                );
              })}
              {/* Subtle dashed connectors for secondary non-dispatched facilities */}
              {[
                ...vm.substations.map((s) => ({ id: s.id, j: s.junction, color: '#fbbf24' })),
                ...vm.wasteFacilities.map((w) => ({ id: w.id, j: w.junction, color: '#10b981' })),
              ].map((link) => {
                const fp = facilityPos(link.id, link.j);
                const jp = layout.junctionPoints[link.j];
                if (!jp) return null;
                return (
                  <line
                    key={`conn-${link.id}`}
                    x1={fp.x}
                    y1={fp.y}
                    x2={jp.x}
                    y2={jp.y}
                    stroke={link.color}
                    strokeWidth={1.2}
                    strokeDasharray="3 4"
                    opacity={0.42}
                  />
                );
              })}
            </g>

            {/* LAYER 3: All 40 Authoritative Roads & Lane Markings */}
            <g>
              {vm.roads.map((road) => {
                const a = layout.junctionPoints[road.start];
                const b = layout.junctionPoints[road.end];
                if (!a || !b) return null;
                const isRoute = road.isActiveRoute;
                const isArterial =
                  road.classification === 'arterial' || road.classification === 'avenue';
                const curbW = isArterial ? 20 : 17;
                const asphaltW = isArterial ? 14 : 11.5;
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const len = Math.hypot(dx, dy) || 1;
                const ux = dx / len;
                const uy = dy / len;

                const tip: TooltipInfo = {
                  title: `Road ${road.id}`,
                  badge: road.isClosed
                    ? 'CLOSED'
                    : road.isStage1Route && road.isStage2Route
                      ? 'STAGE 1 & 2'
                      : road.isStage1Route
                        ? 'TO PATIENT'
                        : road.isStage2Route
                          ? 'TO HOSPITAL'
                          : 'OPEN',
                  badgeTone: road.isClosed
                    ? 'rose'
                    : road.isStage1Route && !road.isStage2Route
                      ? 'cyan'
                      : isRoute
                        ? 'emerald'
                        : 'slate',
                  lines: [
                    `Connects: ${road.start} ↔ ${road.end}`,
                    `Travel time: ${road.minutes} min`,
                    ...(road.classification ? [`Class: ${road.classification}`] : []),
                    ...(road.district ? [`District: ${road.district}`] : []),
                  ],
                };

                return (
                  <g
                    key={road.id}
                    className="cursor-pointer"
                    onMouseMove={(e) => handleHover(tip, e)}
                    onMouseLeave={handleLeave}
                  >
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={
                        road.isFloodClosed
                          ? '#0284c7'
                          : road.isClosed
                            ? '#7f1d1d'
                            : road.isStage2Route
                              ? '#047857'
                              : road.isStage1Route
                                ? '#0e7490'
                                : road.floodDelay > 0
                                  ? '#0369a1'
                                  : road.congestionDelay > 0
                                    ? '#b45309'
                                    : '#2d415c'
                      }
                      strokeWidth={curbW}
                      strokeLinecap="round"
                    />
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={road.isClosed ? '#3b1020' : '#122033'}
                      strokeWidth={asphaltW}
                      strokeLinecap="round"
                    />
                    <line
                      x1={a.x + ux * 16}
                      y1={a.y + uy * 16}
                      x2={b.x - ux * 16}
                      y2={b.y - uy * 16}
                      stroke={
                        road.isFloodClosed
                          ? '#38bdf8'
                          : road.isClosed
                            ? '#fb7185'
                            : road.isStage2Route
                              ? '#6ee7b7'
                              : road.isStage1Route
                                ? '#67e8f9'
                                : road.floodDelay > 0
                                  ? '#38bdf8'
                                  : road.congestionDelay > 0
                                    ? '#fbbf24'
                                    : '#64748b'
                      }
                      strokeWidth={isRoute || road.isClosed || road.congestionDelay > 0 || road.floodDelay > 0 ? 2 : 1.15}
                      strokeDasharray={road.isClosed ? '4 5' : '5 6'}
                    />
                  </g>
                );
              })}
            </g>

            {/* LAYER 4: All 25 Authoritative Junction Pads */}
            {vm.junctions.map((j) => {
              const pt = layout.junctionPoints[j.id];
              if (!pt) return null;
              const onRoute = j.onStage1Route || j.onStage2Route;
              const jTip: TooltipInfo = {
                title: `Junction ${j.id}`,
                badge: j.hasOutage
                  ? 'OUTAGE'
                  : onRoute
                    ? 'ON ROUTE'
                    : j.isHospital
                      ? 'HOSPITAL'
                      : j.isAmbulanceBase
                        ? 'EMS BASE'
                        : 'INTERSECTION',
                badgeTone: j.hasOutage
                  ? 'rose'
                  : onRoute
                    ? 'emerald'
                    : j.isAmbulanceBase
                      ? 'cyan'
                      : j.isHospital
                        ? 'amber'
                        : 'slate',
                lines: [
                  `Coords: (${j.x}, ${j.y})`,
                  ...(j.hasSignal ? ['Traffic signal equipped'] : []),
                ],
              };
              return (
                <g
                  key={j.id}
                  transform={`translate(${pt.x}, ${pt.y})`}
                  className="cursor-pointer"
                  onMouseMove={(e) => handleHover(jTip, e)}
                  onMouseLeave={handleLeave}
                >
                  <ellipse
                    rx={simpleMode ? (onRoute || j.hasOutage ? 6.5 : 4.5) : 12.5}
                    ry={simpleMode ? (onRoute || j.hasOutage ? 3.5 : 2.6) : 7}
                    fill={j.hasOutage ? '#4c0519' : onRoute ? '#064e3b' : '#1e293b'}
                    stroke={j.hasOutage ? '#fb7185' : onRoute ? '#34d399' : '#64748b'}
                    strokeWidth={onRoute || j.hasOutage ? 1.6 : 0.9}
                  />
                  {!simpleMode && (
                    <text
                      y={2.4}
                      textAnchor="middle"
                      fill={j.hasOutage ? '#fecdd3' : onRoute ? '#d1fae5' : '#e2e8f0'}
                      fontSize="7"
                      fontWeight="700"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {j.id}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Decorative ambient cars along open roads */}
            <g pointerEvents="none">
              {ambientCars.map((car, idx) => {
                const road = vm.roads.find((r) => r.id === car.roadId);
                if (!road || road.isClosed) return null;
                const a = layout.junctionPoints[road.start];
                const b = layout.junctionPoints[road.end];
                if (!a || !b) return null;
                const rawT = (ambientClock * car.speed + car.offset) % 1;
                const t = car.direction === 1 ? rawT : 1 - rawT;
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const len = Math.hypot(dx, dy) || 1;
                const nx = (-dy / len) * (car.direction === 1 ? 2.8 : -2.8);
                const ny = (dx / len) * (car.direction === 1 ? 2.8 : -2.8);
                const x = a.x + dx * (0.15 + t * 0.7) + nx;
                const y = a.y + dy * (0.15 + t * 0.7) + ny;
                const angle = (Math.atan2(dy * car.direction, dx * car.direction) * 180) / Math.PI;
                return (
                  <g key={`car-${idx}`} transform={`translate(${x}, ${y}) rotate(${angle})`}>
                    <rect x={-3.6} y={-1.8} width={7.2} height={3.6} rx={1.1} fill={car.color} opacity={0.8} />
                  </g>
                );
              })}
            </g>

            {/* LAYER 5: Single Unified Depth-Sorted Physical Scene */}
            <g>{staticDepthItems.map((item) => <g key={item.key}>{item.node}</g>)}</g>

            {/* LAYER 6: Always-Readable Semantic Route, Closure & Vehicle Overlays */}
            <g>
              {stage1PathD && (
                <path
                  d={stage1PathD}
                  fill="none"
                  stroke="#083344"
                  strokeWidth={6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={0.55}
                />
              )}
              {stage1PathD && (
                <path
                  d={stage1PathD}
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray="7 7"
                  className="anim-route-dash"
                  filter="url(#expNeon)"
                />
              )}
              {stage2PathD && (
                <path
                  d={stage2PathD}
                  fill="none"
                  stroke="#052e16"
                  strokeWidth={6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={0.55}
                />
              )}
              {stage2PathD && (
                <path
                  d={stage2PathD}
                  fill="none"
                  stroke="#34d399"
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray="7 7"
                  className="anim-route-dash"
                  filter="url(#expNeon)"
                />
              )}

              {/* Authoritative Fire Response Route (orange/amber dashed, hidden when unavailable/failed) */}
              {firePathD && (
                <g pointerEvents="none">
                  <path
                    d={firePathD}
                    fill="none"
                    stroke="#7c2d12"
                    strokeWidth={5.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={0.5}
                  />
                  <path
                    d={firePathD}
                    fill="none"
                    stroke={playback.firePhase === 'contained' ? '#34d399' : '#fb923c'}
                    strokeWidth={2.6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray="6 6"
                    className={playback.firePhase === 'contained' ? undefined : 'anim-route-dash'}
                    opacity={playback.firePhase === 'contained' ? 0.55 : 0.96}
                    filter="url(#expNeon)"
                  />
                </g>
              )}

              {/* High-contrast closure badges above barricades so tall buildings never hide closures */}
              {vm.roads
                .filter((r) => r.isClosed)
                .map((road) => {
                  const a = layout.junctionPoints[road.start];
                  const b = layout.junctionPoints[road.end];
                  if (!a || !b) return null;
                  const mx = (a.x + b.x) / 2;
                  const my = (a.y + b.y) / 2;
                  return (
                    <g key={`cbadge-${road.id}`} transform={`translate(${mx}, ${my - 14})`} pointerEvents="none">
                      <rect
                        x={-22}
                        y={-7.5}
                        width={44}
                        height={14}
                        rx={7}
                        fill="rgba(136,19,55,0.95)"
                        stroke="#fda4af"
                        strokeWidth={0.9}
                      />
                      <text y={2.5} textAnchor="middle" fill="#ffffff" fontSize="6.6" fontWeight="800" fontFamily="JetBrains Mono, monospace">
                        {road.isFloodClosed
                          ? simpleMode
                            ? 'FLOOD'
                            : `${road.id} ≋`
                          : simpleMode
                            ? 'BLOCKED'
                            : `${road.id} ✕`}
                      </text>
                    </g>
                  );
                })}

              {/* Road ID pills in Advanced Mode (clean, readable above curbs) */}
              {!simpleMode &&
                vm.roads
                  .filter((r) => !r.isClosed)
                  .map((road) => {
                    const a = layout.junctionPoints[road.start];
                    const b = layout.junctionPoints[road.end];
                    if (!a || !b) return null;
                    const mx = (a.x + b.x) / 2;
                    const my = (a.y + b.y) / 2;
                    return (
                      <g key={`rid-${road.id}`} transform={`translate(${mx}, ${my - 7})`} pointerEvents="none">
                        <rect
                          x={-16.5}
                          y={-5}
                          width={33}
                          height={10}
                          rx={5}
                          fill="rgba(7,11,18,0.82)"
                          stroke={road.isActiveRoute ? '#34d399' : 'rgba(100,116,139,0.4)'}
                          strokeWidth={0.7}
                        />
                        <text
                          y={2.2}
                          textAnchor="middle"
                          fill={road.isActiveRoute ? '#a7f3d0' : '#cbd5e1'}
                          fontSize="5.9"
                          fontWeight="600"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {road.id}·{road.minutes}m
                        </text>
                      </g>
                    );
                  })}

              {/* Waste trucks kept cleanly above road surface */}
              {vm.waste.visible &&
                vm.waste.conflictRoadIds.map((rid) => {
                  const road = vm.roads.find((r) => r.id === rid);
                  if (!road) return null;
                  const a = layout.junctionPoints[road.start];
                  const b = layout.junctionPoints[road.end];
                  if (!a || !b) return null;
                  return (
                    <g
                      key={`wt-${rid}`}
                      transform={`translate(${(a.x + b.x) / 2 + (vm.waste.cleared ? -16 : 0)}, ${(a.y + b.y) / 2 + (vm.waste.cleared ? -8 : 0)}) scale(0.86)`}
                    >
                      <WasteTruckSprite
                        x={0}
                        y={0}
                        cleared={vm.waste.cleared}
                        tooltip={{
                          title: vm.waste.cleared
                            ? 'Waste Truck — Cleared'
                            : 'Waste Truck — Corridor Conflict',
                          badge: vm.waste.cleared ? 'CLEARED' : 'DELAY',
                          badgeTone: vm.waste.cleared ? 'emerald' : 'amber',
                          lines: [`Road segment: ${rid}`, vm.waste.message],
                        }}
                        onHover={handleHover}
                        onLeave={handleLeave}
                      />
                    </g>
                  );
                })}

              {/* Building Fire incident marker synchronized with shared Fire & Rescue playback */}
              {vm.crisis.fireIncident && (() => {
                const fpt = layout.junctionPoints[vm.crisis.fireIncident.junction];
                if (!fpt) return null;
                const fPhase = playback.firePhase;
                const isContained = fPhase === 'contained';
                const isSuppressing = fPhase === 'suppression' || fPhase === 'on_scene';
                const isFailed = fPhase === 'failed' || fPhase === 'unavailable';
                const ringColor = isContained
                  ? '#34d399'
                  : isSuppressing
                    ? '#fbbf24'
                    : isFailed
                      ? '#fb7185'
                      : '#fb923c';
                const ringFill = isContained
                  ? 'rgba(16,185,129,0.2)'
                  : isSuppressing
                    ? 'rgba(251,191,36,0.22)'
                    : 'rgba(249,115,22,0.24)';
                const pillText = isContained
                  ? 'CONTAINED'
                  : isSuppressing
                    ? 'SUPPRESSING'
                    : isFailed
                      ? fPhase === 'unavailable'
                        ? 'UNAVAILABLE'
                        : 'UNREACHABLE'
                      : 'ACTIVE FIRE';
                const badgeTone = isContained
                  ? 'emerald'
                  : isFailed
                    ? 'rose'
                    : 'amber';

                return (
                  <g
                    transform={`translate(${fpt.x + 22}, ${fpt.y - 12})`}
                    className="cursor-pointer"
                    onMouseMove={(e) =>
                      handleHover(
                        {
                          title: vm.crisis.fireIncident!.label,
                          badge: pillText,
                          badgeTone,
                          lines: [
                            `Junction: ${vm.crisis.fireIncident!.junction}`,
                            `Fire status: ${playback.firePhaseLabel}`,
                            ...(vm.fireResponse.stationName
                              ? [`Dispatched: ${vm.fireResponse.stationName}`]
                              : []),
                            ...(vm.fireResponse.responseMinutes !== null
                              ? [
                                  `Response: ${vm.fireResponse.responseMinutes}m · Suppression: ${vm.fireResponse.suppressionMinutes}m`,
                                ]
                              : []),
                            ...(vm.fireResponse.routeRoads.length > 0
                              ? [`Route: ${vm.fireResponse.routeRoads.join(' → ')}`]
                              : []),
                          ],
                        },
                        e,
                      )
                    }
                    onMouseLeave={handleLeave}
                  >
                    <ellipse
                      cx={0}
                      cy={12}
                      rx={22}
                      ry={11}
                      fill={ringFill}
                      stroke={ringColor}
                      strokeWidth={1.5}
                      strokeDasharray={isContained ? undefined : '3 3'}
                      className={!isContained && !isFailed ? 'anim-beacon-pulse' : undefined}
                    />
                    {isContained ? (
                      <g>
                        <circle cx={0} cy={-1} r={9.5} fill="rgba(6,78,59,0.94)" stroke="#34d399" strokeWidth={1.5} />
                        <path
                          d="M -4,-1 L -1,2 L 4.5,-4"
                          fill="none"
                          stroke="#a7f3d0"
                          strokeWidth={2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </g>
                    ) : (
                      <g>
                        <path
                          d="M 0,-12 C 6,-5 9,1 7,7 C 5,11 -5,11 -7,7 C -9,1 -6,-5 0,-12 Z"
                          fill={isSuppressing ? '#ea580c' : '#f97316'}
                          stroke="#fed7aa"
                          strokeWidth={1}
                        />
                        <path
                          d="M 0,-5 C 3,0 4,3 3,6 C 2,8 -2,8 -3,6 C -4,3 -3,0 0,-5 Z"
                          fill="#fde047"
                        />
                        {isSuppressing && (
                          <g stroke="#38bdf8" strokeWidth={1.6} strokeLinecap="round" opacity={0.9}>
                            <path d="M -14,2 Q -8,-6 -2,-2" fill="none" />
                            <path d="M -15,7 Q -9,0 -3,3" fill="none" />
                          </g>
                        )}
                      </g>
                    )}
                    <g transform="translate(0, -23)">
                      <rect
                        x={-33}
                        y={-7}
                        width={66}
                        height={13}
                        rx={6.5}
                        fill="rgba(7,11,18,0.92)"
                        stroke={ringColor}
                        strokeWidth={0.9}
                      />
                      <text
                        y={2}
                        textAnchor="middle"
                        fill={isContained ? '#a7f3d0' : isFailed ? '#fecdd3' : '#fed7aa'}
                        fontSize="6.6"
                        fontWeight="800"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {pillText}
                      </text>
                    </g>
                  </g>
                );
              })()}

              {/* Failed Mission overlay notice */}
              {vm.missionStatus === 'failed' && (
                <g transform={`translate(${layout.width / 2}, ${layout.height / 2})`} pointerEvents="none">
                  <rect x={-170} y={-28} width={340} height={56} rx={14} fill="rgba(76,5,25,0.95)" stroke="#fb7185" strokeWidth={1.6} />
                  <text y={-4} textAnchor="middle" fill="#ffe4e6" fontSize="13" fontWeight="800">
                    MISSION FAILED — NO VALID ROUTE
                  </text>
                  <text y={14} textAnchor="middle" fill="#fecdd3" fontSize="9.5">
                    {vm.failureReason?.slice(0, 58) ?? 'Check closed roads and hospital availability'}
                  </text>
                </g>
              )}

              {/* Patient marker beacon (hide internal label; Layer 7 renders unscaled label) */}
              {patientPt && (
                <g transform={`translate(${patientPt.x}, ${patientPt.y}) scale(0.88)`}>
                  <PatientEmergencyMarker
                    x={0}
                    y={0}
                    pickedUp={playback.patientPickedUp}
                    hideLabel
                    tooltip={{
                      title: playback.patientPickedUp ? 'Patient Picked Up' : 'Medical Emergency',
                      badge: playback.patientPickedUp ? 'ON BOARD' : 'ACTIVE',
                      badgeTone: playback.patientPickedUp ? 'emerald' : 'rose',
                      lines: [
                        `District: ${vm.emergency.label}`,
                        `Junction: ${vm.emergency.junction}`,
                        playback.patientPickedUp
                          ? `En route to / arrived at ${destinationHospitalVM?.name ?? 'hospital'}`
                          : 'Ambulance Stage 1 destination',
                      ],
                    }}
                    onHover={handleHover}
                    onLeave={handleLeave}
                  />
                </g>
              )}

              {/* Single simulated emergency ambulance with unmistakable highlight */}
              {ambulancePose && (
                <g transform={`translate(${ambulancePose.x}, ${ambulancePose.y}) scale(0.92)`}>
                  <AmbulanceSprite x={0} y={0} angleDeg={ambulancePose.angleDeg} />
                </g>
              )}

              {/* Simulated fire engine synchronized on the same shared clock */}
              {fireEnginePose && (
                <g transform={`translate(${fireEnginePose.x}, ${fireEnginePose.y}) scale(0.86)`}>
                  <FireEngineSprite
                    x={0}
                    y={0}
                    angleDeg={fireEnginePose.angleDeg}
                    suppressing={
                      playback.firePhase === 'suppression' ||
                      playback.firePhase === 'on_scene'
                    }
                  />
                </g>
              )}
            </g>

            {/* LAYER 7: Collision-Free Unscaled Semantic Labels with Leader Lines */}
            <g pointerEvents="none">
              {semanticLabels.map((lbl) => (
                <g key={lbl.id}>
                  <line
                    x1={lbl.anchorX}
                    y1={lbl.anchorY}
                    x2={lbl.x}
                    y2={lbl.y + (lbl.y < lbl.anchorY ? lbl.h / 2 : -lbl.h / 2)}
                    stroke={lbl.stroke}
                    strokeWidth={0.9}
                    strokeOpacity={0.7}
                  />
                  <rect
                    x={lbl.x - lbl.w / 2}
                    y={lbl.y - lbl.h / 2}
                    width={lbl.w}
                    height={lbl.h}
                    rx={lbl.h / 2}
                    fill={lbl.bg}
                    stroke={lbl.stroke}
                    strokeWidth={1}
                  />
                  <text
                    x={lbl.x}
                    y={lbl.y + 3.2}
                    textAnchor="middle"
                    fill={lbl.textFill}
                    fontSize="8.8"
                    fontWeight="700"
                  >
                    {lbl.text}
                  </text>
                </g>
              ))}
            </g>
          </g>
        </svg>

        {/* Dynamic hover tooltip */}
        {tooltip && (
          <div
            className="pointer-events-none absolute z-30 w-56 rounded-xl border border-slate-700/90 bg-[#080e19]/95 p-3 shadow-2xl backdrop-blur-md"
            style={{
              left: Math.min(
                Math.max(tooltip.x + 14, 10),
                (containerRef.current?.clientWidth ?? 600) - 236,
              ),
              top: Math.max(tooltip.y - 12, 10),
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-bold text-white">{tooltip.info.title}</p>
              {tooltip.info.badge && (
                <span
                  className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[8.5px] font-semibold ${BADGE_CLASSES[tooltip.info.badgeTone ?? 'slate']}`}
                >
                  {tooltip.info.badge}
                </span>
              )}
            </div>
            <div className="mt-1.5 space-y-0.5 text-[11px] leading-snug text-slate-300">
              {tooltip.info.lines.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* LAYER 8: Non-Overlapping Legend Footer Bar (never overlaps South-East EMS Station!) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-950/55 px-3 py-2 text-[10.5px] text-slate-400">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-3.5 rounded-sm bg-cyan-400" />
            To patient
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-3.5 rounded-sm bg-emerald-400" />
            To hospital
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500 ring-1 ring-rose-300" />
            Patient
          </span>
          {(vm.fireResponse.active || vm.crisis.fireIncident) && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3.5 rounded-sm border border-dashed border-orange-300 bg-orange-500/70" />
              Fire response
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-3.5 rounded-sm border border-rose-300 bg-rose-900" />
            Blocked road
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Substation
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Waste depot
          </span>
        </div>
        <span className="font-mono text-[10px] text-slate-500">
          {vm.junctions.length}J · {vm.roads.length}R · {vm.hospitals.length}H · {vm.ambulanceStations.length} EMS · {vm.fireStations.length} fire · Ctrl+scroll zoom · Drag pan
        </span>
      </div>
    </div>
  );
}
