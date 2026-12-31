import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type WheelEvent,
} from 'react';
import {
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import { formatBackupTarget } from '../../utils/formatters';
import {
  buildIsoLayout,
  MAP_HEIGHT,
  MAP_WIDTH,
  samplePolyline,
  type Point2D,
} from './cityGeometry';
import {
  AmbulanceSprite,
  AmbulanceStation,
  HospitalBuilding,
  IsoBuilding,
  IsoTree,
  PatientEmergencyMarker,
  PowerSubstation,
  RoadBarricade,
  StreetLight,
  TrafficSignal,
  WasteTruckSprite,
  type HoverHandler,
  type TooltipInfo,
} from './IsoBuildings';
import type {
  AgentMapResponse,
  AgentRunResponse,
  CrisisScenario,
  EmergencyDistrict,
} from '../../types/city';

export type MissionPhase =
  | 'idle'
  | 'dispatched'
  | 'to_patient'
  | 'pickup'
  | 'to_hospital'
  | 'arrived';

const PHASE_LABEL: Record<MissionPhase, string> = {
  idle: 'Ready',
  dispatched: 'Ambulance Dispatched',
  to_patient: 'Travelling to Patient',
  pickup: 'Patient Picked Up',
  to_hospital: 'Travelling to Hospital',
  arrived: 'Patient Arrived',
};

const DISTRICT_FALLBACK_JUNCTION: Record<EmergencyDistrict, string> = {
  north: 'A2',
  central: 'B2',
  south: 'C2',
};

interface SimMapPreviewProps {
  map: AgentMapResponse;
  scenario: CrisisScenario;
  emergencyDistrict: EmergencyDistrict;
  result: AgentRunResponse | null;
  /** Monotonic counter incremented ONLY on Start Simulation or explicit Replay. */
  missionId: number;
  /** Optional explicit replay callback (restarts animation without refetching). */
  onReplayMission?: () => void;
  /** Reports live animation phase to parent so badges stay in sync. */
  onMissionPhaseChange?: (phase: MissionPhase) => void;
  /** Hides road/junction IDs and technical badges for a clean Simple Mode view. */
  simpleMode?: boolean;
}

interface AmbientCarDef {
  roadId: string;
  speed: number;
  offset: number;
  direction: 1 | -1;
  color: string;
}

const AMBIENT_CAR_DEFS: AmbientCarDef[] = [
  { roadId: 'R1', speed: 0.085, offset: 0.15, direction: 1, color: '#64748b' },
  { roadId: 'R2', speed: 0.075, offset: 0.55, direction: -1, color: '#475569' },
  { roadId: 'R3', speed: 0.09, offset: 0.3, direction: 1, color: '#38bdf8' },
  { roadId: 'R4', speed: 0.07, offset: 0.72, direction: -1, color: '#64748b' },
  { roadId: 'R5', speed: 0.08, offset: 0.2, direction: 1, color: '#475569' },
  { roadId: 'R6', speed: 0.068, offset: 0.62, direction: -1, color: '#64748b' },
  { roadId: 'R7', speed: 0.072, offset: 0.4, direction: 1, color: '#475569' },
  { roadId: 'R8', speed: 0.078, offset: 0.1, direction: -1, color: '#38bdf8' },
  { roadId: 'R9', speed: 0.066, offset: 0.8, direction: 1, color: '#64748b' },
  { roadId: 'R11', speed: 0.074, offset: 0.35, direction: -1, color: '#475569' },
  { roadId: 'R12', speed: 0.062, offset: 0.5, direction: 1, color: '#64748b' },
];

const MISSION_PLAYBACK_MS = 6400;
const MIN_ZOOM = 0.8;
const MAX_ZOOM = 2.2;

const BADGE_CLASSES: Record<NonNullable<TooltipInfo['badgeTone']>, string> = {
  emerald: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35',
  cyan: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/35',
  amber: 'bg-amber-500/20 text-amber-300 border-amber-500/35',
  rose: 'bg-rose-500/20 text-rose-300 border-rose-500/35',
  slate: 'bg-slate-700/60 text-slate-300 border-slate-600/60',
};

/** Helper to draw isometric diamond polygon centered at (cx, cy) with half-axes (hw, hh) */
function diamondPoints(cx: number, cy: number, hw: number, hh: number): string {
  return `${cx},${cy - hh} ${cx + hw},${cy} ${cx},${cy + hh} ${cx - hw},${cy}`;
}

/**
 * Interactive 2.5D isometric smart city map driven strictly by GET /agents/map
 * and POST /agents/run responses.
 */
export function SimMapPreview({
  map,
  scenario,
  emergencyDistrict,
  result,
  missionId,
  onReplayMission,
  onMissionPhaseChange,
  simpleMode = false,
}: SimMapPreviewProps) {
  const layout = useMemo(() => buildIsoLayout(map), [map]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Camera zoom / pan
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point2D>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; panX: number; panY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    panX: 0,
    panY: 0,
  });

  // Hover tooltip
  const [tooltip, setTooltip] = useState<{ info: TooltipInfo; x: number; y: number } | null>(null);

  // Animations (single mission controller!)
  const [ambientClock, setAmbientClock] = useState(0);
  const [missionProgress, setMissionProgress] = useState(0);
  const [missionPhase, setMissionPhase] = useState<MissionPhase>('idle');
  const [localReplayNonce, setLocalReplayNonce] = useState(0);
  const lastPhaseRef = useRef<MissionPhase>('idle');
  const lastMissionKeyRef = useRef<string>('');
  const phaseCallbackRef = useRef(onMissionPhaseChange);
  phaseCallbackRef.current = onMissionPhaseChange;

  const setPhaseSafe = useCallback((next: MissionPhase) => {
    if (lastPhaseRef.current === next) return;
    lastPhaseRef.current = next;
    setMissionPhase(next);
    phaseCallbackRef.current?.(next);
  }, []);

  // Derive active crisis state from backend result when present, else preview selected scenario
  const isBlackout = result
    ? result.crisis === 'blackout' || result.crisis === 'both'
    : scenario === 'blackout' || scenario === 'both';

  const activeClosedRoads = useMemo(
    () =>
      new Set(
        result
          ? result.closed_roads
          : scenario === 'closure' || scenario === 'both'
            ? ['R1']
            : [],
      ),
    [result, scenario],
  );

  // Stage 1 (Station -> Patient) and Stage 2 (Patient -> Hospital)
  const stage1Nodes = useMemo(
    () => result?.mission?.stage1.nodes ?? [],
    [result],
  );
  const stage1Roads = useMemo(
    () => new Set(result?.mission?.stage1.roads ?? []),
    [result],
  );
  const stage2Nodes = useMemo(
    () => result?.mission?.stage2.nodes ?? [],
    [result],
  );
  const stage2Roads = useMemo(
    () => new Set(result?.mission?.stage2.roads ?? []),
    [result],
  );

  const routeRoads = useMemo(
    () => new Set(result?.route.roads ?? []),
    [result],
  );
  const routeNodes = useMemo(
    () => result?.route.nodes ?? [],
    [result],
  );

  const stage1Points = useMemo<Point2D[]>(
    () =>
      stage1Nodes
        .map((id) => layout.junctionPoints[id])
        .filter((p): p is Point2D => Boolean(p)),
    [stage1Nodes, layout],
  );
  const stage2Points = useMemo<Point2D[]>(
    () =>
      stage2Nodes
        .map((id) => layout.junctionPoints[id])
        .filter((p): p is Point2D => Boolean(p)),
    [stage2Nodes, layout],
  );

  const stage1PathD = useMemo(
    () =>
      stage1Points
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(' '),
    [stage1Points],
  );
  const stage2PathD = useMemo(
    () =>
      stage2Points
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(' '),
    [stage2Points],
  );

  // Active patient location junction (from result if simulated, else selected preview)
  const patientJunction = useMemo(() => {
    if (result?.emergency?.junction) return result.emergency.junction;
    const found = map.emergency_locations?.find(
      (loc) => loc.district === emergencyDistrict,
    );
    return found?.junction ?? DISTRICT_FALLBACK_JUNCTION[emergencyDistrict];
  }, [result, map.emergency_locations, emergencyDistrict]);

  const patientLabel = useMemo(() => {
    if (result?.emergency?.label) return result.emergency.label;
    const found = map.emergency_locations?.find(
      (loc) => loc.district === emergencyDistrict,
    );
    return found?.label ?? 'Patient Location';
  }, [result, map.emergency_locations, emergencyDistrict]);

  const patientPt = layout.junctionPoints[patientJunction];

  // Derive North Hospital backup power state strictly from backend response
  const northHospitalBackedUp = Boolean(
    result && isBlackout && result.backup_target === 'North Hospital',
  );
  const northHospitalOutage = Boolean(
    isBlackout && (!result || result.backup_target !== 'North Hospital'),
  );

  // Derive waste truck clearance strictly from backend WasteAgent report
  const wasteReport = result?.agents.find((a) => a.id === 'waste');
  const wasteStatus = useMemo<{
    visible: boolean;
    cleared: boolean;
    message: string;
  }>(() => {
    if (!result || !wasteReport) {
      return { visible: false, cleared: false, message: '' };
    }
    const msg = wasteReport.message.toLowerCase();
    if (msg.includes('obstruct') || msg.includes('remained on')) {
      return { visible: true, cleared: false, message: wasteReport.message };
    }
    if (msg.includes('pulled aside') || msg.includes('clear')) {
      return { visible: true, cleared: true, message: wasteReport.message };
    }
    return { visible: false, cleared: false, message: wasteReport.message };
  }, [result, wasteReport]);

  // Continuous ambient traffic loop (decorative only)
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

  /**
   * SINGLE two-stage mission animation controller.
   * Fires ONLY when missionId > 0 changes (Start Simulation or explicit Replay)
   * or localReplayNonce increments. Never auto-restarts on state updates, mode
   * switching, comparison runs, or replay ticks.
   */
  useEffect(() => {
    if (missionId === 0 || !result || (stage1Points.length === 0 && stage2Points.length === 0)) {
      lastMissionKeyRef.current = '';
      setMissionProgress(0);
      setPhaseSafe('idle');
      return;
    }

    const missionKey = `${missionId}-${localReplayNonce}`;
    // If this exact mission already completed (e.g. toggling Simple/Advanced), keep ambulance parked!
    if (lastMissionKeyRef.current === missionKey) {
      return;
    }
    lastMissionKeyRef.current = missionKey;

    let rafId = 0;
    let cancelled = false;
    setMissionProgress(0);
    setPhaseSafe('dispatched');
    const start = performance.now();

    const step = (now: number) => {
      if (cancelled) return;
      const p = Math.min((now - start) / MISSION_PLAYBACK_MS, 1);
      setMissionProgress(p);

      if (p < 0.05) {
        setPhaseSafe('dispatched');
      } else if (p < 0.44) {
        setPhaseSafe('to_patient');
      } else if (p < 0.58) {
        setPhaseSafe('pickup');
      } else if (p < 1) {
        setPhaseSafe('to_hospital');
      } else {
        setPhaseSafe('arrived');
        return; // Stop permanently at destination hospital!
      }
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [missionId, localReplayNonce, result, stage1Points, stage2Points, setPhaseSafe]);

  // Hover handlers
  const handleHover: HoverHandler = useCallback((info: TooltipInfo, e: MouseEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setTooltip({
      info,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  }, []);

  const handleLeave = useCallback(() => setTooltip(null), []);

  // Camera handlers
  const handleZoomIn = () => setZoom((z) => Math.min(MAX_ZOOM, Number((z + 0.2).toFixed(2))));
  const handleZoomOut = () => setZoom((z) => Math.max(MIN_ZOOM, Number((z - 0.2).toFixed(2))));
  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.12 : -0.12;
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

  // Compute centers of the 4 interior city blocks framed by the 3x3 grid
  const blockNorthWest = layout.toIso(0.5, 0.5);
  const blockNorthEast = layout.toIso(1.5, 0.5);
  const blockSouthWest = layout.toIso(0.5, 1.5);
  const blockSouthEast = layout.toIso(1.5, 1.5);

  // Island perimeter corners slightly outside the road grid
  const pad = 0.38;
  const islN = layout.toIso(-pad, -pad);
  const islE = layout.toIso(layout.cols - 1 + pad, -pad);
  const islS = layout.toIso(layout.cols - 1 + pad, layout.rows - 1 + pad);
  const islW = layout.toIso(-pad, layout.rows - 1 + pad);
  const slabDepth = 26;

  // Ambulance sampled position & heading across the two-stage mission
  const ambulancePose = useMemo(() => {
    if (!result || !result.mission || missionId === 0) return null;
    if (missionProgress < 0.05) {
      return stage1Points.length >= 2 ? samplePolyline(stage1Points, 0) : null;
    }
    if (missionProgress < 0.44) {
      const localT = (missionProgress - 0.05) / (0.44 - 0.05);
      const eased = localT < 0.5 ? 2 * localT * localT : 1 - (-2 * localT + 2) ** 2 / 2;
      return stage1Points.length >= 2 ? samplePolyline(stage1Points, eased) : null;
    }
    if (missionProgress < 0.58) {
      return stage2Points.length >= 1
        ? { ...stage2Points[0], angleDeg: 0 }
        : stage1Points.length >= 1
          ? { ...stage1Points[stage1Points.length - 1], angleDeg: 0 }
          : null;
    }
    const localT = Math.min((missionProgress - 0.58) / (1 - 0.58), 1);
    const eased = localT < 0.5 ? 2 * localT * localT : 1 - (-2 * localT + 2) ** 2 / 2;
    return stage2Points.length >= 2 ? samplePolyline(stage2Points, eased) : null;
  }, [result, missionId, missionProgress, stage1Points, stage2Points]);

  const patientPickedUp = missionPhase === 'pickup' || missionPhase === 'to_hospital' || missionPhase === 'arrived';

  // R10 road points for backend waste truck placement
  const r10 = map.roads.find((r) => r.id === 'R10');
  const r10Start = r10 ? layout.junctionPoints[r10.start] : undefined;
  const r10End = r10 ? layout.junctionPoints[r10.end] : undefined;

  // Map landmark anchors relative to their actual backend junctions
  const northHospitalMeta = map.hospitals.find((h) => h.junction === 'A3') ?? map.hospitals[0];
  const southHospitalMeta = map.hospitals.find((h) => h.junction === 'C3') ?? map.hospitals[1];
  const northHospPt = northHospitalMeta ? layout.junctionPoints[northHospitalMeta.junction] : undefined;
  const southHospPt = southHospitalMeta ? layout.junctionPoints[southHospitalMeta.junction] : undefined;
  const basePt = layout.junctionPoints[map.ambulance_base];

  return (
    <div className="space-y-3">
      {/* Interactive SVG Viewport */}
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
        className="city-grid-bg relative overflow-hidden rounded-xl border border-slate-800/70 bg-[radial-gradient(ellipse_at_50%_42%,#152c4a_0%,#081222_80%)] select-none"
        style={{ cursor: isDragging ? 'grabbing' : 'grab' }}
      >
        {/* Top-left floating mission status & crisis chip */}
        <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap items-center gap-2">
          {!simpleMode && (
            <span className="rounded-full border border-cyan-500/25 bg-[#070b12]/85 px-2.5 py-1 font-mono text-[10px] font-semibold tracking-wider text-cyan-300 backdrop-blur">
              2.5D SMART CITY
            </span>
          )}
          {missionPhase !== 'idle' && (
            <span
              className={`rounded-full border px-2.5 py-1 text-[10.5px] font-semibold backdrop-blur ${
                missionPhase === 'arrived'
                  ? 'border-emerald-400/45 bg-emerald-950/90 text-emerald-200'
                  : missionPhase === 'pickup'
                    ? 'border-amber-400/45 bg-amber-950/90 text-amber-200'
                    : 'border-cyan-400/45 bg-cyan-950/90 text-cyan-200'
              }`}
            >
              {PHASE_LABEL[missionPhase]}
            </span>
          )}
          {isBlackout && (
            <span className="rounded-full border border-rose-500/35 bg-rose-950/85 px-2.5 py-1 text-[10px] font-semibold text-rose-200 backdrop-blur">
              {northHospitalBackedUp ? 'Backup Power Active' : 'Power Cut'}
            </span>
          )}
          {activeClosedRoads.size > 0 && (
            <span className="rounded-full border border-rose-500/35 bg-rose-950/85 px-2.5 py-1 text-[10px] font-semibold text-rose-200 backdrop-blur">
              {simpleMode ? 'Road Blocked' : `CLOSED: ${Array.from(activeClosedRoads).join(', ')}`}
            </span>
          )}
        </div>

        {/* Top-right floating map controls */}
        <div className="absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded-xl border border-slate-700/70 bg-[#070b12]/85 p-1 backdrop-blur">
          <button
            type="button"
            onClick={handleZoomOut}
            title="Zoom out"
            aria-label="Zoom out"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[40px] text-center font-mono text-[10px] text-slate-400">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={handleZoomIn}
            title="Zoom in"
            aria-label="Zoom in"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <div className="mx-0.5 h-4 w-px bg-slate-700/80" />
          <button
            type="button"
            onClick={handleResetView}
            title="Reset map view"
            aria-label="Reset map view"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!result || !result.mission}
            onClick={() => {
              if (onReplayMission) {
                onReplayMission();
              } else {
                setLocalReplayNonce((n) => n + 1);
              }
            }}
            title="Replay completed ambulance mission (no backend request)"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 text-[10px] font-semibold text-emerald-300 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCw className="h-3 w-3" />
            <span className="hidden sm:inline">Replay</span>
          </button>
        </div>

        {/* SVG Scene — tightly cropped viewBox so entire 2.5D city including South Hospital fits cleanly */}
        <svg
          viewBox="12 36 836 508"
          preserveAspectRatio="xMidYMid meet"
          className={
            simpleMode
              ? 'block h-auto w-full max-h-[calc(100vh-248px)] min-h-[290px]'
              : 'block h-auto w-full max-h-[calc(100vh-240px)] min-h-[300px]'
          }
          role="img"
          aria-label="2.5D isometric AgentTown 9-junction smart city map"
        >
          <defs>
            <linearGradient id="slabTopGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#19304d" />
              <stop offset="50%" stopColor="#13253d" />
              <stop offset="100%" stopColor="#0d1b2f" />
            </linearGradient>
            <linearGradient id="slabLeftGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#1d324f" />
              <stop offset="100%" stopColor="#0a1322" />
            </linearGradient>
            <linearGradient id="slabRightGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#15263d" />
              <stop offset="100%" stopColor="#070e1a" />
            </linearGradient>
            <linearGradient id="parkGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#047857" />
              <stop offset="100%" stopColor="#059669" />
            </linearGradient>
            <radialGradient id="islandShadow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#000000" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#000000" stopOpacity="0" />
            </radialGradient>
            <filter id="neonEmerald" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <g
            transform={`translate(${MAP_WIDTH / 2 + pan.x}, ${MAP_HEIGHT / 2 + pan.y}) scale(${zoom}) translate(${-MAP_WIDTH / 2}, ${-MAP_HEIGHT / 2})`}
          >
            {/* Ambient island ground shadow */}
            <ellipse cx={430} cy={355} rx={395} ry={175} fill="url(#islandShadow)" />

            {/* 2.5D Isometric Platform Base */}
            <polygon
              points={`${islW.x},${islW.y} ${islS.x},${islS.y} ${islS.x},${islS.y + slabDepth} ${islW.x},${islW.y + slabDepth}`}
              fill="url(#slabLeftGrad)"
              stroke="rgba(56,189,248,0.18)"
              strokeWidth={1}
            />
            <polygon
              points={`${islS.x},${islS.y} ${islE.x},${islE.y} ${islE.x},${islE.y + slabDepth} ${islS.x},${islS.y + slabDepth}`}
              fill="url(#slabRightGrad)"
              stroke="rgba(56,189,248,0.14)"
              strokeWidth={1}
            />
            <polygon
              points={`${islN.x},${islN.y} ${islE.x},${islE.y} ${islS.x},${islS.y} ${islW.x},${islW.y}`}
              fill="url(#slabTopGrad)"
              stroke="rgba(34,211,238,0.3)"
              strokeWidth={1.3}
            />

            {/* North District Blackout Zone Glow */}
            {isBlackout && northHospPt && (
              <ellipse
                cx={northHospPt.x - 45}
                cy={northHospPt.y - 12}
                rx={165}
                ry={82}
                fill={northHospitalBackedUp ? 'rgba(251,191,36,0.07)' : 'rgba(244,63,94,0.11)'}
                stroke={northHospitalBackedUp ? 'rgba(251,191,36,0.28)' : 'rgba(244,63,94,0.35)'}
                strokeDasharray="6 6"
                strokeWidth={1.2}
              />
            )}

            {/* City District Labels along slab edges */}
            <text
              x={608}
              y={165}
              fill="#64748b"
              fontSize="9.5"
              fontWeight="700"
              letterSpacing="2"
              transform="rotate(26.5, 608, 165)"
            >
              NORTH DISTRICT
            </text>
            <text
              x={198}
              y={408}
              fill="#64748b"
              fontSize="9.5"
              fontWeight="700"
              letterSpacing="2"
              transform="rotate(26.5, 198, 408)"
            >
              SOUTH DISTRICT
            </text>

            {/* Interior City Block Pads (4 blocks between the 3x3 roads) */}
            <polygon
              points={diamondPoints(blockNorthWest.x, blockNorthWest.y, 114, 57)}
              fill="#0f1c2e"
              stroke="rgba(56,189,248,0.12)"
              strokeWidth={1}
            />
            <polygon
              points={diamondPoints(blockNorthEast.x, blockNorthEast.y, 114, 57)}
              fill={isBlackout ? '#1a1520' : '#0f1c2e'}
              stroke={isBlackout ? 'rgba(244,63,94,0.22)' : 'rgba(251,191,36,0.14)'}
              strokeWidth={1}
            />
            {/* Central Eco-Park Block */}
            <polygon
              points={diamondPoints(blockSouthWest.x, blockSouthWest.y, 114, 57)}
              fill="#0d1b29"
              stroke="rgba(52,211,153,0.18)"
              strokeWidth={1}
            />
            <polygon
              points={diamondPoints(blockSouthWest.x - 10, blockSouthWest.y + 4, 72, 36)}
              fill="url(#parkGrad)"
              stroke="#10b981"
              strokeOpacity={0.35}
              strokeWidth={1}
            />
            {/* Park decorative pond */}
            <ellipse
              cx={blockSouthWest.x - 18}
              cy={blockSouthWest.y + 6}
              rx={20}
              ry={10}
              fill="#0369a1"
              stroke="#38bdf8"
              strokeWidth={0.9}
              opacity={0.8}
            />
            <ellipse
              cx={blockSouthWest.x - 21}
              cy={blockSouthWest.y + 4}
              rx={9}
              ry={4}
              fill="#7dd3fc"
              opacity={0.25}
            />
            <polygon
              points={diamondPoints(blockSouthEast.x, blockSouthEast.y, 114, 57)}
              fill="#0f1c2e"
              stroke="rgba(56,189,248,0.12)"
              strokeWidth={1}
            />

            {/* ---------------- ROADS (All 12 actual backend roads) ---------------- */}
            <g>
              {map.roads.map((road) => {
                const a = layout.junctionPoints[road.start];
                const b = layout.junctionPoints[road.end];
                if (!a || !b) return null;

                const isClosed = activeClosedRoads.has(road.id);
                const isStage1 = stage1Roads.has(road.id);
                const isStage2 = stage2Roads.has(road.id);
                const isRoute = isStage1 || isStage2 || routeRoads.has(road.id);
                const routeColor = isStage2 ? '#10b981' : isStage1 ? '#22d3ee' : '#10b981';
                const routeDashColor = isStage2 ? '#6ee7b7' : isStage1 ? '#67e8f9' : '#6ee7b7';
                const routeLabel = isStage1 && isStage2
                  ? 'STAGE 1 & 2'
                  : isStage1
                    ? 'TO PATIENT'
                    : isStage2
                      ? 'TO HOSPITAL'
                      : 'EMERGENCY ROUTE';
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const len = Math.hypot(dx, dy);
                const ux = dx / len;
                const uy = dy / len;
                const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
                const midX = (a.x + b.x) / 2;
                const midY = (a.y + b.y) / 2;

                const roadTooltip: TooltipInfo = {
                  title: `Road ${road.id}`,
                  badge: isClosed ? 'CLOSED' : isRoute ? routeLabel : 'OPEN',
                  badgeTone: isClosed ? 'rose' : isStage1 && !isStage2 ? 'cyan' : isRoute ? 'emerald' : 'slate',
                  lines: [
                    `Connects: ${road.start} ↔ ${road.end}`,
                    `Base travel time: ${road.minutes} min`,
                    ...(isClosed
                      ? ['Blocked by barricade — excluded from routing']
                      : isStage1 && isStage2
                        ? ['Used on both Stage 1 (to patient) and Stage 2 (to hospital)']
                        : isStage1
                          ? ['Stage 1 route: Ambulance Station → Patient']
                          : isStage2
                            ? ['Stage 2 route: Patient → Hospital']
                            : ['Open to ambient & emergency traffic']),
                  ],
                };

                // Pedestrian zebra stripes near each junction
                const crossOffset = 22;
                const c1x = a.x + ux * crossOffset;
                const c1y = a.y + uy * crossOffset;
                const c2x = b.x - ux * crossOffset;
                const c2y = b.y - uy * crossOffset;

                return (
                  <g
                    key={road.id}
                    className="cursor-pointer"
                    onMouseMove={(e) => handleHover(roadTooltip, e)}
                    onMouseLeave={handleLeave}
                  >
                    {/* Curb / sidewalk base */}
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={isClosed ? '#5c0c24' : isStage2 ? '#047857' : isStage1 ? '#0e7490' : '#2a3d56'}
                      strokeWidth={30}
                      strokeLinecap="round"
                    />
                    {/* Asphalt surface */}
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={isClosed ? '#301320' : '#122033'}
                      strokeWidth={22}
                      strokeLinecap="round"
                    />
                    {/* Lane center dashes */}
                    <line
                      x1={a.x + ux * 26}
                      y1={a.y + uy * 26}
                      x2={b.x - ux * 26}
                      y2={b.y - uy * 26}
                      stroke={isClosed ? '#fb7185' : isRoute ? routeDashColor : '#64748b'}
                      strokeWidth={isRoute ? 2.6 : 1.7}
                      strokeDasharray={isClosed ? '5 7' : '7 7'}
                      opacity={isRoute ? 1 : 0.85}
                    />
                    {/* Emergency route glow */}
                    {isRoute && (
                      <line
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke={routeColor}
                        strokeWidth={14}
                        strokeLinecap="round"
                        opacity={0.32}
                        filter="url(#neonEmerald)"
                      />
                    )}
                    {/* Pedestrian crossings */}
                    {[
                      { x: c1x, y: c1y },
                      { x: c2x, y: c2y },
                    ].map((cp, i) => (
                      <g
                        key={i}
                        transform={`translate(${cp.x}, ${cp.y}) rotate(${angleDeg})`}
                        opacity={isClosed ? 0.25 : 0.55}
                      >
                        <line x1={0} y1={-7} x2={0} y2={7} stroke="#cbd5e1" strokeWidth={2} strokeDasharray="2 2.2" />
                      </g>
                    ))}
                    {/* Road closure red barricade */}
                    {isClosed && (
                      <RoadBarricade x={midX} y={midY} angleDeg={angleDeg} />
                    )}
                    {/* Road ID pill (hidden in Simple Mode; still available on hover tooltip) */}
                    {!simpleMode && (
                      <g transform={`translate(${midX}, ${midY - (isClosed ? 18 : 13)})`}>
                        <rect
                          x={-24}
                          y={-7.5}
                          width={48}
                          height={14}
                          rx={7}
                          fill="rgba(7, 11, 18, 0.88)"
                          stroke={isClosed ? '#fb7185' : isRoute ? '#34d399' : 'rgba(100,116,139,0.5)'}
                          strokeWidth={0.9}
                        />
                        <text
                          y={2.5}
                          textAnchor="middle"
                          fill={isClosed ? '#fda4af' : isRoute ? '#6ee7b7' : '#cbd5e1'}
                          fontSize="7.8"
                          fontWeight="600"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {road.id} · {road.minutes}m
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </g>

            {/* Animated Two-Stage Marching Route Guides (Cyan -> Patient, Emerald -> Hospital) */}
            {stage1PathD && (
              <path
                d={stage1PathD}
                fill="none"
                stroke="#67e8f9"
                strokeWidth={3.2}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="8 8"
                className="anim-route-dash"
                opacity={0.92}
              />
            )}
            {stage2PathD && (
              <path
                d={stage2PathD}
                fill="none"
                stroke="#6ee7b7"
                strokeWidth={3.2}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="8 8"
                className="anim-route-dash"
                opacity={0.95}
              />
            )}

            {/* Junction Pads & IDs */}
            {map.junctions.map((node) => {
              const p = layout.junctionPoints[node.id];
              const onRoute = routeNodes.includes(node.id);
              const isOutage = northHospitalOutage && node.id === 'A3';
              const isHospital = map.hospitals.some((h) => h.junction === node.id);
              const isBase = map.ambulance_base === node.id;

              const jTooltip: TooltipInfo = {
                title: `Junction ${node.id}`,
                badge: isOutage ? 'OUTAGE' : onRoute ? 'ON ROUTE' : isBase ? 'EMS BASE' : isHospital ? 'HOSPITAL' : 'INTERSECTION',
                badgeTone: isOutage ? 'rose' : onRoute ? 'emerald' : isBase ? 'cyan' : isHospital ? 'amber' : 'slate',
                lines: [
                  `Backend coords: (${node.x}, ${node.y})`,
                  isBase
                    ? 'Starting point for ambulance dispatch'
                    : isHospital
                      ? `Hospital node: ${map.hospitals.find((h) => h.junction === node.id)?.name ?? ''}`
                      : 'Active city intersection',
                ],
              };

              return (
                <g
                  key={node.id}
                  transform={`translate(${p.x}, ${p.y})`}
                  className="cursor-pointer"
                  onMouseMove={(e) => handleHover(jTooltip, e)}
                  onMouseLeave={handleLeave}
                >
                  {simpleMode ? (
                    <ellipse
                      rx={onRoute || isOutage ? 9 : 6.5}
                      ry={onRoute || isOutage ? 5 : 3.8}
                      fill={isOutage ? '#fb7185' : onRoute ? '#34d399' : '#334155'}
                      stroke={onRoute || isOutage ? '#f8fafc' : '#64748b'}
                      strokeWidth={onRoute || isOutage ? 1.4 : 0.8}
                      opacity={0.9}
                    />
                  ) : (
                    <>
                      <ellipse
                        rx={17}
                        ry={9.5}
                        fill={isOutage ? '#4c0519' : onRoute ? '#064e3b' : '#1e293b'}
                        stroke={isOutage ? '#fb7185' : onRoute ? '#34d399' : '#64748b'}
                        strokeWidth={onRoute || isOutage ? 2 : 1.2}
                      />
                      <text
                        y={3}
                        textAnchor="middle"
                        fill={isOutage ? '#fecdd3' : onRoute ? '#d1fae5' : '#e2e8f0'}
                        fontSize="8.8"
                        fontWeight="700"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {node.id}
                      </text>
                    </>
                  )}
                </g>
              );
            })}

            {/* Decorative Ambient Cars (Open Roads Only — clearly distinct from Ambulance) */}
            <g pointerEvents="none">
              {AMBIENT_CAR_DEFS.map((car, idx) => {
                if (activeClosedRoads.has(car.roadId)) return null;
                const road = map.roads.find((r) => r.id === car.roadId);
                if (!road) return null;
                const a = layout.junctionPoints[road.start];
                const b = layout.junctionPoints[road.end];
                if (!a || !b) return null;

                const rawT = (ambientClock * car.speed + car.offset) % 1;
                const t = car.direction === 1 ? rawT : 1 - rawT;
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const len = Math.hypot(dx, dy);
                const nx = (-dy / len) * (car.direction === 1 ? 4.2 : -4.2);
                const ny = (dx / len) * (car.direction === 1 ? 4.2 : -4.2);
                const x = a.x + dx * (0.12 + t * 0.76) + nx;
                const y = a.y + dy * (0.12 + t * 0.76) + ny;
                const angle = (Math.atan2(dy * car.direction, dx * car.direction) * 180) / Math.PI;

                return (
                  <g key={`${car.roadId}-${idx}`} transform={`translate(${x}, ${y}) rotate(${angle})`}>
                    <rect x={-4.8} y={-2.5} width={9.6} height={5} rx={1.6} fill={car.color} opacity={0.78} />
                    <rect x={1.2} y={-1.8} width={2.2} height={3.6} rx={0.6} fill="#e0f2fe" opacity={0.65} />
                  </g>
                );
              })}
            </g>

            {/* Backend Waste Truck Indicator on R10 (only shown when WasteAgent report confirms status) */}
            {wasteStatus.visible && r10Start && r10End && (
              <WasteTruckSprite
                x={(r10Start.x + r10End.x) / 2 + (wasteStatus.cleared ? -26 : 0)}
                y={(r10Start.y + r10End.y) / 2 + (wasteStatus.cleared ? -14 : 0)}
                cleared={wasteStatus.cleared}
                tooltip={{
                  title: wasteStatus.cleared ? 'Waste Truck — Cleared' : 'Waste Truck — Corridor Conflict',
                  badge: wasteStatus.cleared ? 'CLEARED' : 'DELAY',
                  badgeTone: wasteStatus.cleared ? 'emerald' : 'amber',
                  lines: [
                    'Road segment: R10 (B1 ↔ C1)',
                    wasteStatus.message,
                  ],
                }}
                onHover={handleHover}
                onLeave={handleLeave}
              />
            )}

            {/* ---------------- 2.5D CITY BLOCKS (Back-to-Front Painter's Order) ---------------- */}

            {/* NW Block (A1/A2/B1/B2): Commercial glass towers + residential apartment */}
            <IsoBuilding
              cx={blockNorthWest.x}
              cy={blockNorthWest.y - 6}
              halfW={21}
              halfD={18}
              height={58}
              topColor="#1e3a5f"
              leftColor="#0f2942"
              rightColor="#0b1f33"
              windowColor="#38bdf8"
              windowCols={3}
              windowRows={6}
              seed={3}
              rooftopAccent="cyan"
              tooltip={{
                title: 'Central Financial Tower',
                badge: 'COMMERCIAL',
                badgeTone: 'cyan',
                lines: ['Decorative skyline landmark', 'North-West block (A1–A2–B1–B2)'],
              }}
              onHover={handleHover}
              onLeave={handleLeave}
            />
            <IsoBuilding
              cx={blockNorthWest.x - 36}
              cy={blockNorthWest.y + 10}
              halfW={16}
              halfD={14}
              height={30}
              topColor="#334155"
              leftColor="#1e293b"
              rightColor="#111827"
              windowColor="#fde68a"
              windowCols={3}
              windowRows={3}
              seed={11}
              rooftopAccent="solar"
              tooltip={{
                title: 'Westview Apartments',
                badge: 'RESIDENTIAL',
                badgeTone: 'slate',
                lines: ['Decorative housing block with rooftop solar array'],
              }}
              onHover={handleHover}
              onLeave={handleLeave}
            />
            <IsoBuilding
              cx={blockNorthWest.x + 36}
              cy={blockNorthWest.y + 8}
              halfW={15}
              halfD={13}
              height={24}
              topColor="#1e293b"
              leftColor="#172536"
              rightColor="#0f172a"
              windowColor="#67e8f9"
              windowCols={2}
              windowRows={3}
              seed={19}
            />
            <IsoTree x={blockNorthWest.x - 10} y={blockNorthWest.y + 22} scale={0.8} />

            {/* NE Block (A2/A3/B2/B3): North Commercial + Decorative Power Substation */}
            <IsoBuilding
              cx={blockNorthEast.x - 24}
              cy={blockNorthEast.y - 4}
              halfW={19}
              halfD={17}
              height={52}
              topColor={northHospitalOutage ? '#252936' : '#1e3a5f'}
              leftColor={northHospitalOutage ? '#181b24' : '#0f2840'}
              rightColor={northHospitalOutage ? '#11141c' : '#0a1c2e'}
              windowColor="#22d3ee"
              windowCols={3}
              windowRows={5}
              seed={5}
              dimmed={northHospitalOutage}
              rooftopAccent="cyan"
              tooltip={{
                title: 'North Tech Plaza',
                badge: northHospitalOutage ? 'GRID IMPACTED' : 'COMMERCIAL',
                badgeTone: northHospitalOutage ? 'rose' : 'cyan',
                lines: [
                  'Decorative tower in North District',
                  northHospitalOutage ? 'Dimmed due to North District blackout' : 'Normal grid power',
                ],
              }}
              onHover={handleHover}
              onLeave={handleLeave}
            />
            {/* Decorative power line from substation toward North Hospital */}
            {northHospPt && (
              <line
                x1={blockNorthEast.x + 26}
                y1={blockNorthEast.y - 8}
                x2={northHospPt.x - 6}
                y2={northHospPt.y - 26}
                stroke={northHospitalBackedUp ? '#34d399' : isBlackout ? '#fb7185' : '#fbbf24'}
                strokeWidth={1.3}
                strokeDasharray="4 4"
                opacity={0.7}
              />
            )}
            <PowerSubstation
              cx={blockNorthEast.x + 26}
              cy={blockNorthEast.y + 8}
              blackout={isBlackout}
              backupActive={northHospitalBackedUp}
              tooltip={{
                title: 'North Grid Substation',
                badge: northHospitalBackedUp ? 'BACKUP ALLOCATED' : isBlackout ? 'BLACKOUT' : 'NOMINAL',
                badgeTone: northHospitalBackedUp ? 'emerald' : isBlackout ? 'rose' : 'amber',
                lines: [
                  'Decorative power infrastructure (North District)',
                  result
                    ? `Backend backup allocation: ${formatBackupTarget(result.backup_target)}`
                    : 'Run simulation to compute ElectricityAgent allocation',
                ],
              }}
              onHover={handleHover}
              onLeave={handleLeave}
            />
            <IsoTree x={blockNorthEast.x - 52} y={blockNorthEast.y + 12} scale={0.75} />

            {/* SW Block (B1/B2/C1/C2): Central Eco-Park & Residential Apartment */}
            <IsoBuilding
              cx={blockSouthWest.x + 40}
              cy={blockSouthWest.y - 4}
              halfW={18}
              halfD={14}
              height={34}
              topColor="#334155"
              leftColor="#1e293b"
              rightColor="#0f172a"
              windowColor="#fde68a"
              windowCols={3}
              windowRows={4}
              seed={7}
              rooftopAccent="emerald"
              tooltip={{
                title: 'Parkside Residences',
                badge: 'RESIDENTIAL',
                badgeTone: 'emerald',
                lines: ['Decorative mid-rise apartment overlooking Central Park'],
              }}
              onHover={handleHover}
              onLeave={handleLeave}
            />
            <IsoTree x={blockSouthWest.x - 42} y={blockSouthWest.y + 4} scale={1.05} />
            <IsoTree x={blockSouthWest.x - 24} y={blockSouthWest.y - 12} scale={0.95} />
            <IsoTree x={blockSouthWest.x + 8} y={blockSouthWest.y - 10} scale={0.85} />
            <IsoTree x={blockSouthWest.x - 6} y={blockSouthWest.y + 22} scale={0.95} />
            <IsoTree x={blockSouthWest.x + 18} y={blockSouthWest.y + 14} scale={0.8} />

            {/* SE Block (B2/B3/C2/C3): South Residential Apartments & Tech Hub */}
            <IsoBuilding
              cx={blockSouthEast.x - 26}
              cy={blockSouthEast.y - 4}
              halfW={17}
              halfD={14}
              height={38}
              topColor="#1e293b"
              leftColor="#142336"
              rightColor="#0d1826"
              windowColor="#fde68a"
              windowCols={3}
              windowRows={4}
              seed={13}
              rooftopAccent="solar"
              tooltip={{
                title: 'Emerald Residences',
                badge: 'RESIDENTIAL',
                badgeTone: 'slate',
                lines: ['Decorative apartment complex in South District'],
              }}
              onHover={handleHover}
              onLeave={handleLeave}
            />
            <IsoBuilding
              cx={blockSouthEast.x + 20}
              cy={blockSouthEast.y - 8}
              halfW={18}
              halfD={15}
              height={46}
              topColor="#1e3a5f"
              leftColor="#0f2942"
              rightColor="#0b1f33"
              windowColor="#34d399"
              windowCols={3}
              windowRows={5}
              seed={17}
              rooftopAccent="emerald"
              tooltip={{
                title: 'South Civic Lab',
                badge: 'COMMERCIAL',
                badgeTone: 'emerald',
                lines: ['Decorative smart-city innovation building'],
              }}
              onHover={handleHover}
              onLeave={handleLeave}
            />
            <IsoTree x={blockSouthEast.x + 48} y={blockSouthEast.y + 10} scale={0.85} />
            <IsoTree x={blockSouthEast.x - 4} y={blockSouthEast.y + 20} scale={0.8} />

            {/* Smart-City Streetlights & Traffic Signals at key intersections */}
            <StreetLight x={402} y={162} />
            <StreetLight x={552} y={232} dimmed={northHospitalOutage} />
            <StreetLight x={700} y={292} dimmed={northHospitalOutage} />
            <StreetLight x={256} y={232} />
            <StreetLight x={404} y={306} />
            <StreetLight x={552} y={380} />
            <StreetLight x={256} y={380} />

            {/* Traffic signals reflecting blackout / backup allocation / route */}
            {(() => {
              const signalState = (nodeId: string): 'green' | 'amber' | 'off' => {
                if (isBlackout && result?.backup_target !== 'traffic signals') {
                  return routeNodes.includes(nodeId) ? 'amber' : 'off';
                }
                return routeNodes.includes(nodeId) ? 'green' : 'green';
              };
              return (
                <g pointerEvents="none">
                  <TrafficSignal x={448} y={286} state={signalState('B2')} />
                  <TrafficSignal x={596} y={216} state={signalState('A2')} />
                  <TrafficSignal x={298} y={216} state={signalState('B1')} />
                  <TrafficSignal x={596} y={362} state={signalState('B3')} />
                  <TrafficSignal x={298} y={362} state={signalState('C2')} />
                </g>
              );
            })()}

            {/* ---------------- HERO CIVIC LANDMARKS ---------------- */}

            {/* Ambulance Station (A1) */}
            {basePt && (
              <AmbulanceStation
                cx={basePt.x}
                cy={basePt.y - 44}
                junctionId={map.ambulance_base}
                showId={!simpleMode}
                tooltip={{
                  title: 'Ambulance Station',
                  badge: 'DISPATCH BASE',
                  badgeTone: 'cyan',
                  lines: [
                    `Anchored at junction ${map.ambulance_base}`,
                    result
                      ? `Last dispatch destination: ${result.destination.hospital} (${result.arrival_minutes} min)`
                      : 'Ready for emergency dispatch',
                  ],
                }}
                onHover={handleHover}
                onLeave={handleLeave}
              />
            )}

            {/* North Hospital (A3) */}
            {northHospPt && northHospitalMeta && (
              <HospitalBuilding
                cx={northHospPt.x + 26}
                cy={northHospPt.y - 34}
                name={northHospitalMeta.name}
                isDestination={result?.destination.junction === northHospitalMeta.junction}
                isOutage={northHospitalOutage}
                hasBackupPower={northHospitalBackedUp}
                tooltip={{
                  title: northHospitalMeta.name,
                  badge: northHospitalOutage
                    ? 'BLACKOUT'
                    : northHospitalBackedUp
                      ? 'BACKUP ACTIVE'
                      : result?.destination.junction === northHospitalMeta.junction
                        ? 'DESTINATION'
                        : 'ONLINE',
                  badgeTone: northHospitalOutage
                    ? 'rose'
                    : northHospitalBackedUp
                      ? 'amber'
                      : result?.destination.junction === northHospitalMeta.junction
                        ? 'emerald'
                        : 'cyan',
                  lines: [
                    `Junction: ${northHospitalMeta.junction}`,
                    northHospitalOutage
                      ? 'No backup power allocated during blackout'
                      : northHospitalBackedUp
                        ? 'Backup power prioritized by CityCoordinator'
                        : 'Grid power nominal',
                    ...(result?.destination.junction === northHospitalMeta.junction
                      ? [`Selected destination · ETA ${result.arrival_minutes} min`]
                      : []),
                  ],
                }}
                onHover={handleHover}
                onLeave={handleLeave}
              />
            )}

            {/* South Hospital (C3) */}
            {southHospPt && southHospitalMeta && (
              <HospitalBuilding
                cx={southHospPt.x}
                cy={southHospPt.y + 42}
                name={southHospitalMeta.name}
                isDestination={result?.destination.junction === southHospitalMeta.junction}
                isOutage={false}
                hasBackupPower={false}
                tooltip={{
                  title: southHospitalMeta.name,
                  badge:
                    result?.destination.junction === southHospitalMeta.junction
                      ? 'DIVERTED DESTINATION'
                      : 'ONLINE',
                  badgeTone:
                    result?.destination.junction === southHospitalMeta.junction
                      ? 'emerald'
                      : 'cyan',
                  lines: [
                    `Junction: ${southHospitalMeta.junction}`,
                    result?.destination.junction === southHospitalMeta.junction
                      ? `Selected destination · ETA ${result.arrival_minutes} min`
                      : 'South District backup hospital',
                  ],
                }}
                onHover={handleHover}
                onLeave={handleLeave}
              />
            )}

            {/* Patient / Medical Emergency Marker */}
            {patientPt && (
              <PatientEmergencyMarker
                x={patientPt.x}
                y={patientPt.y}
                pickedUp={patientPickedUp}
                label={simpleMode ? 'Patient Location' : `Emergency (${patientJunction})`}
                tooltip={{
                  title: patientPickedUp ? 'Patient Picked Up' : 'Medical Emergency',
                  badge: patientPickedUp ? 'ON BOARD' : 'ACTIVE',
                  badgeTone: patientPickedUp ? 'emerald' : 'rose',
                  lines: [
                    `District: ${patientLabel}`,
                    `Junction: ${patientJunction}`,
                    patientPickedUp
                      ? `En route to / arrived at ${result?.destination.hospital ?? 'hospital'}`
                      : 'Ambulance Stage 1 destination',
                  ],
                }}
                onHover={handleHover}
                onLeave={handleLeave}
              />
            )}

            {/* Simulated Emergency Ambulance (ONLY visible during/after an active mission) */}
            {ambulancePose && (
              <AmbulanceSprite
                x={ambulancePose.x}
                y={ambulancePose.y}
                angleDeg={ambulancePose.angleDeg}
              />
            )}
          </g>
        </svg>

        {/* Dynamic Hover Tooltip */}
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
        {/* Ultra-minimal translucent micro-legend inside map in Simple Mode */}
        {simpleMode && (
          <div className="pointer-events-none absolute bottom-3 left-3 z-20 hidden flex-wrap items-center gap-3 rounded-full border border-slate-800/80 bg-[#070b12]/85 px-3 py-1.5 text-[10px] text-slate-300 backdrop-blur sm:flex">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-sm bg-cyan-400" />
              To patient
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-sm bg-emerald-400" />
              To hospital
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500 ring-1 ring-rose-300" />
              Patient location
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3.5 rounded-xs border border-rose-300 bg-rose-900" />
              Blocked road
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              Backup power
            </span>
          </div>
        )}
      </div>

      {/* Full Legend (Advanced Details only) */}
      {!simpleMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-slate-950/50 px-3.5 py-2.5 text-[11px] text-slate-400">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-sm bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.65)]" />
              Emergency route
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-white ring-2 ring-rose-400" />
              Simulated ambulance
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3.5 rounded-sm bg-slate-500/80" />
              Ambient traffic <em className="text-slate-500">(decorative)</em>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-sm border border-rose-400 bg-rose-900" />
              Closed road barricade
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
              Waste truck / backup
            </span>
          </div>
          <span className="font-mono text-[10px] text-slate-500">
            {map.junctions.length} junctions · {map.roads.length} roads · Ctrl+scroll to zoom · Drag to pan
          </span>
        </div>
      )}
    </div>
  );
}
