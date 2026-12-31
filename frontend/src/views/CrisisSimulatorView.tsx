import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Ambulance,
  CheckCircle2,
  Clock,
  Hospital,
  Info,
  Layers,
  Loader2,
  MapPin,
  Play,
  Recycle,
  RotateCcw,
  Route,
  Scale,
  Sparkles,
  TrafficCone,
  X,
  Zap,
} from 'lucide-react';
import { agentApi, ApiError } from '../api/client';
import { AgentCard } from '../components/crisis/AgentCard';
import { AgentCommFeed } from '../components/crisis/AgentCommFeed';
import { AgentNegotiationFlow } from '../components/crisis/AgentNegotiationFlow';
import {
  ModeComparison,
  type ComparisonPair,
} from '../components/crisis/ModeComparison';
import {
  RunHistoryTable,
  type RunHistoryEntry,
} from '../components/crisis/RunHistoryTable';
import { SimMapPreview } from '../components/crisis/SimMapPreview';
import { SimpleTimeline } from '../components/crisis/SimpleTimeline';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { LoadingState } from '../components/ui/LoadingState';
import { cn } from '../utils/cn';
import {
  getCoordinatorSummary,
  parseSimulationEvents,
  type CityActorId,
} from '../utils/simulationEvents';
import type {
  AgentId,
  AgentMapResponse,
  AgentRunResponse,
  ConnectionState,
  CrisisScenario,
} from '../types/city';

interface CrisisSimulatorViewProps {
  onConnectionChange: (state: ConnectionState) => void;
  refreshToken: number;
}

type UiMode = 'simple' | 'advanced';

const SCENARIO_OPTIONS: Array<{
  value: CrisisScenario;
  label: string;
  desc: string;
  icon: typeof CheckCircle2;
  accent: string;
}> = [
  {
    value: 'normal',
    label: 'Normal Operations',
    desc: 'All roads open, power stable',
    icon: CheckCircle2,
    accent: 'text-emerald-300',
  },
  {
    value: 'closure',
    label: 'Road Closure',
    desc: 'Main road R1 is blocked',
    icon: TrafficCone,
    accent: 'text-cyan-300',
  },
  {
    value: 'blackout',
    label: 'Power Failure',
    desc: 'North District loses electricity',
    icon: Zap,
    accent: 'text-amber-300',
  },
  {
    value: 'both',
    label: 'Combined Emergency',
    desc: 'Power failure + road R1 blocked',
    icon: Ambulance,
    accent: 'text-rose-300',
  },
];

const SIMPLE_AGENT_INFO: Record<
  AgentId,
  { name: string; whatItDoes: string; idleStatus: string; icon: typeof Ambulance; iconBg: string }
> = {
  emergency: {
    name: 'Emergency Agent',
    whatItDoes: 'Dispatches the ambulance and chooses the safest hospital.',
    idleStatus: 'Ready to dispatch when an emergency begins.',
    icon: Ambulance,
    iconBg: 'border-rose-500/25 bg-rose-500/15 text-rose-300',
  },
  traffic: {
    name: 'Traffic Agent',
    whatItDoes: 'Checks open roads and finds the fastest detour.',
    idleStatus: 'Watching all roads and traffic signals.',
    icon: TrafficCone,
    iconBg: 'border-cyan-500/25 bg-cyan-500/15 text-cyan-300',
  },
  electricity: {
    name: 'Electricity Agent',
    whatItDoes: 'Monitors power and assigns the mobile backup unit.',
    idleStatus: 'Power grid stable. Backup unit standing by.',
    icon: Zap,
    iconBg: 'border-amber-500/25 bg-amber-500/15 text-amber-300',
  },
  waste: {
    name: 'Waste Management Agent',
    whatItDoes: 'Moves trucks out of the emergency corridor.',
    idleStatus: 'Trucks following normal schedule.',
    icon: Recycle,
    iconBg: 'border-emerald-500/25 bg-emerald-500/15 text-emerald-300',
  },
};

const AGENT_ORDER: AgentId[] = ['emergency', 'traffic', 'electricity', 'waste'];
const REPLAY_INTERVAL_MS = 1450;
const MAX_HISTORY_ITEMS = 40;

function getScenarioLabel(value: CrisisScenario): string {
  return SCENARIO_OPTIONS.find((s) => s.value === value)?.label ?? value;
}

function makeHistoryEntry(
  response: AgentRunResponse,
  idSuffix: string,
): RunHistoryEntry {
  return {
    id: `${Date.now()}-${idSuffix}-${Math.random().toString(36).slice(2, 6)}`,
    scenarioLabel: getScenarioLabel(response.crisis),
    coordinated: response.coordinated,
    arrivalMinutes: response.arrival_minutes,
    hospital: response.destination.hospital,
    backupTarget: response.backup_target,
    timestamp: new Date().toLocaleTimeString(),
  };
}

export function CrisisSimulatorView({
  onConnectionChange,
  refreshToken,
}: CrisisSimulatorViewProps) {
  const [cityMap, setCityMap] = useState<AgentMapResponse | null>(null);
  const [mapLoading, setMapLoading] = useState(true);
  const [mapError, setMapError] = useState<string | null>(null);

  const [uiMode, setUiMode] = useState<UiMode>('simple');
  const [showIntro, setShowIntro] = useState(true);

  const [scenario, setScenario] = useState<CrisisScenario>('normal');
  const [coordinated, setCoordinated] = useState(true);

  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [result, setResult] = useState<AgentRunResponse | null>(null);

  // Compare Both Modes state
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [comparison, setComparison] = useState<ComparisonPair | null>(null);

  // Lightweight session-only run history (Advanced Mode)
  const [history, setHistory] = useState<RunHistoryEntry[]>([]);

  // Advanced Mode: synchronized simulation replay & feed filtering
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedActor, setSelectedActor] = useState<CityActorId | 'all'>('all');
  const [ambulanceTrigger, setAmbulanceTrigger] = useState(0);

  const parsedEvents = useMemo(() => parseSimulationEvents(result), [result]);
  const activeEvent =
    parsedEvents.length > 0 ? parsedEvents[Math.min(activeStepIndex, parsedEvents.length - 1)] : null;
  const activeActorSet = useMemo(
    () => new Set<CityActorId>(activeEvent?.actors ?? []),
    [activeEvent],
  );
  const coordinatorSummary = useMemo(() => getCoordinatorSummary(result), [result]);

  const fetchMap = useCallback(async () => {
    setMapLoading(true);
    setMapError(null);
    onConnectionChange('connecting');
    try {
      const data = await agentApi.getMap();
      setCityMap(data);
      onConnectionChange('connected');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.detail
          : 'Could not load the city map. Make sure the backend server is running.';
      setMapError(msg);
      onConnectionChange('error');
    } finally {
      setMapLoading(false);
    }
  }, [onConnectionChange]);

  useEffect(() => {
    void fetchMap();
  }, [fetchMap, refreshToken]);

  useEffect(() => {
    if (!isPlaying || parsedEvents.length === 0) return;
    if (activeStepIndex >= parsedEvents.length - 1) {
      setIsPlaying(false);
      return;
    }

    const timer = window.setTimeout(() => {
      const nextIdx = activeStepIndex + 1;
      setActiveStepIndex(nextIdx);
      if (parsedEvents[nextIdx]?.triggersAmbulance) {
        setAmbulanceTrigger((n) => n + 1);
      }
    }, REPLAY_INTERVAL_MS);

    return () => window.clearTimeout(timer);
  }, [isPlaying, activeStepIndex, parsedEvents]);

  const appendHistory = (entries: RunHistoryEntry[]) => {
    setHistory((prev) => [...entries, ...prev].slice(0, MAX_HISTORY_ITEMS));
  };

  const handleRun = async () => {
    if (running || comparing) return;
    setRunning(true);
    setRunError(null);
    setIsPlaying(false);
    try {
      const response = await agentApi.runSimulation({
        crisis: scenario,
        coordinated,
      });
      setResult(response);
      appendHistory([makeHistoryEntry(response, 'single')]);
      setActiveStepIndex(0);
      setSelectedActor('all');
      setIsPlaying(uiMode === 'advanced' && response.events.length > 1);
      onConnectionChange('connected');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.detail
          : 'Could not run the simulation. Please check the backend connection and try again.';
      setRunError(msg);
      onConnectionChange('error');
    } finally {
      setRunning(false);
    }
  };

  /**
   * Runs the currently selected scenario with BOTH Coordinator OFF and Coordinator ON.
   * Verified backend behavior: simulation.py creates fresh stateless instances per call,
   * so neither run affects the other. On error, existing city state is preserved.
   */
  const handleCompareBoth = async () => {
    if (comparing || running) return;
    const targetScenario = scenario;
    const label = getScenarioLabel(targetScenario);

    setComparing(true);
    setCompareError(null);
    try {
      const [independent, coord] = await Promise.all([
        agentApi.runSimulation({ crisis: targetScenario, coordinated: false }),
        agentApi.runSimulation({ crisis: targetScenario, coordinated: true }),
      ]);
      setComparison({
        scenario: targetScenario,
        scenarioLabel: label,
        independent,
        coordinated: coord,
      });
      appendHistory([
        makeHistoryEntry(coord, 'cmp-on'),
        makeHistoryEntry(independent, 'cmp-off'),
      ]);
      onConnectionChange('connected');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.detail
          : 'One or both comparison runs failed. Your previous city state was preserved.';
      setCompareError(msg);
      onConnectionChange('error');
    } finally {
      setComparing(false);
    }
  };

  const handleReset = () => {
    setScenario('normal');
    setCoordinated(true);
    setResult(null);
    setComparison(null);
    setRunError(null);
    setCompareError(null);
    setActiveStepIndex(0);
    setIsPlaying(false);
    setSelectedActor('all');
  };

  const handleReplay = () => {
    if (parsedEvents.length === 0) return;
    setActiveStepIndex(0);
    setIsPlaying(parsedEvents.length > 1);
    if (parsedEvents[0]?.triggersAmbulance) {
      setAmbulanceTrigger((n) => n + 1);
    }
  };

  const handleTogglePlay = () => {
    if (parsedEvents.length === 0) return;
    if (!isPlaying && activeStepIndex >= parsedEvents.length - 1) {
      handleReplay();
      return;
    }
    setIsPlaying((prev) => !prev);
  };

  const handleSelectStep = (idx: number) => {
    setIsPlaying(false);
    setActiveStepIndex(idx);
    if (parsedEvents[idx]?.triggersAmbulance) {
      setAmbulanceTrigger((n) => n + 1);
    }
  };

  const resolveAdvancedCard = (id: AgentId) => {
    if (running) {
      return {
        statusLabel: 'WORKING',
        statusTone: 'working' as const,
        message: 'Evaluating the situation and preparing a decision…',
        proposal: undefined,
      };
    }
    if (runError && !result) {
      return {
        statusLabel: 'ERROR',
        statusTone: 'error' as const,
        message: 'Could not load a decision from the simulator.',
        proposal: undefined,
      };
    }
    const found = result?.agents.find((a) => a.id === id);
    if (!found) {
      return {
        statusLabel: 'READY',
        statusTone: 'neutral' as const,
        message: SIMPLE_AGENT_INFO[id].idleStatus,
        proposal: undefined,
      };
    }
    const statusTone =
      found.status === 'ERROR'
        ? ('error' as const)
        : found.status === 'DECIDING'
          ? ('working' as const)
          : ('done' as const);
    return {
      statusLabel: found.status,
      statusTone,
      message: found.message,
      proposal: found.proposal || undefined,
    };
  };

  const busy = running || comparing;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="space-y-4"
    >
      {/* Compact Intro Guide + Simple / Advanced Switch */}
      <section className="flex flex-col gap-2.5 rounded-xl border border-slate-800/80 bg-slate-900/50 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          {showIntro ? (
            <>
              <Info className="h-4 w-4 shrink-0 text-cyan-300" />
              <p className="truncate text-xs text-slate-300 sm:whitespace-normal">
                <strong className="text-white">Simulated smart city:</strong> Pick a crisis,
                toggle Coordinator ON/OFF, then click{' '}
                <strong className="text-emerald-300">Run Simulation</strong> or{' '}
                <strong className="text-cyan-300">Compare Both Modes</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIntro(false)}
                aria-label="Hide guide"
                className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setShowIntro(true)}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-cyan-300"
            >
              <Info className="h-3.5 w-3.5" />
              Show quick guide
            </button>
          )}
        </div>

        {/* Simple / Advanced Switch */}
        <div
          className="inline-flex shrink-0 items-center self-start rounded-lg border border-slate-800 bg-[#070b12] p-0.5 sm:self-center"
          role="group"
          aria-label="Dashboard view mode"
        >
          <button
            type="button"
            onClick={() => {
              setUiMode('simple');
              setIsPlaying(false);
            }}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition',
              uiMode === 'simple'
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'text-slate-400 hover:text-slate-200',
            )}
          >
            <Sparkles className="h-3 w-3" />
            Simple Mode
          </button>
          <button
            type="button"
            onClick={() => setUiMode('advanced')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition',
              uiMode === 'advanced'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:text-slate-200',
            )}
          >
            <Layers className="h-3 w-3" />
            Advanced Mode
          </button>
        </div>
      </section>

      {/* Errors / Success Banners */}
      {mapError && (
        <ErrorBanner
          title="Could not load the city map"
          message={mapError}
          onRetry={() => void fetchMap()}
        />
      )}
      {runError && (
        <ErrorBanner
          title="Simulation could not run"
          message={runError}
          onRetry={() => void handleRun()}
          retryLabel="Try again"
        />
      )}
      {compareError && (
        <ErrorBanner
          title="Could not compare both modes"
          message={compareError}
          onRetry={() => void handleCompareBoth()}
          retryLabel="Retry comparison"
        />
      )}

      {/* HERO ROW — Optimized to fit completely above the fold at 1366x768 & 1920x1080 */}
      <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* 2.5D Smart City Map */}
        <div className="glass-panel rounded-2xl p-3.5 sm:p-4 xl:col-span-9">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white">
                Miniature Smart City
              </h2>
              <p className="truncate text-[11px] text-slate-400">
                {result
                  ? `Ambulance route to ${result.destination.hospital} (${result.arrival_minutes} min)${result.closed_roads.length > 0 ? ` · Avoiding ${result.closed_roads.join(', ')}` : ''}`
                  : 'Hover over roads or buildings to explore. Click Run Simulation to dispatch.'}
              </p>
            </div>
            {(running || comparing) && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-200">
                <Loader2 className="h-3 w-3 animate-spin" />
                {comparing ? 'Comparing both modes…' : 'Running agents…'}
              </span>
            )}
          </div>

          {mapLoading && !cityMap ? (
            <LoadingState
              label="Loading smart city…"
              sublabel="Preparing roads, hospitals, and buildings"
            />
          ) : cityMap ? (
            <SimMapPreview
              map={cityMap}
              scenario={scenario}
              result={result}
              ambulanceTrigger={ambulanceTrigger}
            />
          ) : (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-700 py-14 text-center">
              <MapPin className="h-7 w-7 text-slate-500" />
              <p className="mt-2 text-sm text-slate-300">City map unavailable</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Check that the simulator backend is running on port 8000.
              </p>
            </div>
          )}
        </div>

        {/* Compact Crisis Controls — Run Simulation & Compare Both Modes visible immediately */}
        <div className="glass-panel flex flex-col justify-between rounded-2xl p-4 xl:col-span-3">
          <div className="space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Choose a Scenario
              </h2>
              <p className="text-[11px] text-slate-400">
                Pick an emergency and run the AI agents
              </p>
            </div>

            <div className="space-y-1.5">
              {SCENARIO_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const selected = scenario === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={busy}
                    onClick={() => setScenario(opt.value)}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition disabled:opacity-60',
                      selected
                        ? 'border-emerald-500/45 bg-emerald-500/12 text-white shadow-[0_0_18px_-10px_rgba(16,185,129,0.8)]'
                        : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700 hover:bg-slate-800/50',
                    )}
                  >
                    <Icon className={cn('h-4 w-4 shrink-0', opt.accent)} />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold leading-tight">
                        {opt.label}
                      </p>
                      <p className="text-[10px] text-slate-400">{opt.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Coordinator ON/OFF */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">
                  Coordinator
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={coordinated}
                  disabled={busy}
                  onClick={() => setCoordinated((prev) => !prev)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition disabled:opacity-60',
                    coordinated
                      ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-300'
                      : 'border-amber-400/40 bg-amber-500/15 text-amber-300',
                  )}
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      coordinated ? 'bg-emerald-400' : 'bg-amber-400',
                    )}
                  />
                  {coordinated ? 'ON' : 'OFF'}
                </button>
              </div>
              <p className="mt-1 text-[10px] leading-snug text-slate-400">
                {coordinated
                  ? 'Agents work together and share decisions.'
                  : 'Agents act independently without coordination.'}
              </p>
            </div>
          </div>

          {/* Primary Actions — always above the fold */}
          <div className="mt-3.5 space-y-2">
            <button
              type="button"
              onClick={() => void handleRun()}
              disabled={busy || !cityMap}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 shadow-[0_0_24px_-6px_rgba(16,185,129,0.85)] transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {running ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Simulating…
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  Run Simulation
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleCompareBoth()}
              disabled={busy || !cityMap}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-500/35 bg-cyan-500/12 px-4 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {comparing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Comparing Modes…
                </>
              ) : (
                <>
                  <Scale className="h-3.5 w-3.5" />
                  Compare Both Modes
                </>
              )}
            </button>

            {(result || comparison) && (
              <button
                type="button"
                disabled={busy}
                onClick={handleReset}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-1.5 text-[11px] font-medium text-slate-400 transition hover:border-slate-700 hover:text-white disabled:opacity-50"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
          </div>
        </div>
      </section>

      {/* COMPARISON SECTION — Shown after Compare Both Modes */}
      {comparison && (
        <ModeComparison
          comparison={comparison}
          onDismiss={() => setComparison(null)}
        />
      )}

      {/* KEY RESULTS — Hidden before simulation */}
      {result && (
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="glass-panel rounded-xl px-4 py-3">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-slate-400">
                Ambulance Arrival
              </p>
              <Clock className="h-3.5 w-3.5 text-emerald-300" />
            </div>
            <p className="mt-1 text-xl font-bold tracking-tight text-white">
              {result.arrival_minutes} min
            </p>
            <p className="text-[10px] text-slate-400">
              {result.coordinated ? 'Coordinator ON' : 'Coordinator OFF'}
            </p>
          </div>

          <div className="glass-panel rounded-xl px-4 py-3">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-slate-400">
                Destination Hospital
              </p>
              <Hospital className="h-3.5 w-3.5 text-sky-300" />
            </div>
            <p className="mt-1 truncate text-lg font-bold tracking-tight text-white">
              {result.destination.hospital}
            </p>
            <p className="text-[10px] text-slate-400">
              Junction {result.destination.junction}
            </p>
          </div>

          <div className="glass-panel rounded-xl px-4 py-3">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-slate-400">
                Road Status
              </p>
              <Route className="h-3.5 w-3.5 text-cyan-300" />
            </div>
            <p className="mt-1 truncate text-lg font-bold tracking-tight text-white">
              {result.closed_roads.length > 0
                ? `${result.closed_roads.join(', ')} closed`
                : 'All roads open'}
            </p>
            <p className="truncate text-[10px] text-slate-400">
              Route: {result.route.roads.join(' → ')}
            </p>
          </div>

          <div className="glass-panel rounded-xl px-4 py-3">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-slate-400">
                Backup Power
              </p>
              <Zap className="h-3.5 w-3.5 text-amber-300" />
            </div>
            <p className="mt-1 truncate text-lg font-bold tracking-tight text-white">
              {result.backup_target === 'none'
                ? 'Not needed'
                : result.backup_target}
            </p>
            <p className="text-[10px] text-slate-400">
              {result.backup_target === 'none'
                ? 'Grid running normally'
                : 'Mobile generator assigned'}
            </p>
          </div>
        </section>
      )}

      {/* ---------------- SIMPLE MODE (Default) ---------------- */}
      {uiMode === 'simple' && (
        <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* 4 Compact Agent Cards */}
          <div className="xl:col-span-7">
            <div className="mb-2.5 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  City AI Agents
                </h2>
                <p className="text-[11px] text-slate-400">
                  Four specialized agents manage different city services
                </p>
              </div>
              {result && (
                <button
                  type="button"
                  onClick={() => setUiMode('advanced')}
                  className="text-[11px] font-medium text-cyan-300 hover:text-cyan-200"
                >
                  Open Advanced details →
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {AGENT_ORDER.map((id) => {
                const info = SIMPLE_AGENT_INFO[id];
                const Icon = info.icon;
                const report = result?.agents.find((a) => a.id === id);

                return (
                  <article
                    key={id}
                    className="glass-panel flex flex-col justify-between rounded-xl p-3.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <div
                          className={cn(
                            'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                            info.iconBg,
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </div>
                        <h3 className="text-xs font-semibold text-white">
                          {info.name}
                        </h3>
                      </div>
                      <p className="mt-1.5 text-[11px] text-slate-400">
                        {info.whatItDoes}
                      </p>
                    </div>

                    <div className="mt-2.5 rounded-lg border border-slate-800/80 bg-slate-950/60 px-2.5 py-2">
                      <p className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">
                        {running
                          ? 'Right now'
                          : report
                            ? 'Decision made'
                            : 'Current status'}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-200">
                        {running
                          ? 'Checking conditions…'
                          : report
                            ? report.message
                            : info.idleStatus}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>

          {/* Simple Chronological Timeline */}
          <div className="xl:col-span-5">
            <SimpleTimeline events={parsedEvents} summary={result?.summary} />
          </div>
        </section>
      )}

      {/* ---------------- ADVANCED MODE (All Phase 3 + Run History) ---------------- */}
      {uiMode === 'advanced' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-500/20 bg-cyan-500/8 px-4 py-2 text-xs text-cyan-100">
            <span>
              <strong>Advanced Mode:</strong> Technical negotiation graph,
              communication feed, synchronized replay, and session run history.
            </span>
            <span className="font-mono text-[10px] text-cyan-300/80">
              GET /agents/map · POST /agents/run
            </span>
          </div>

          <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="xl:col-span-6">
              <AgentNegotiationFlow
                result={result}
                activeEvent={activeEvent}
                selectedActor={selectedActor}
                onSelectActor={setSelectedActor}
              />
            </div>
            <div className="xl:col-span-6">
              <AgentCommFeed
                result={result}
                events={parsedEvents}
                activeIndex={activeStepIndex}
                isPlaying={isPlaying}
                onTogglePlay={handleTogglePlay}
                onReplay={handleReplay}
                onSelectStep={handleSelectStep}
                selectedActor={selectedActor}
                onSelectActor={setSelectedActor}
              />
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Detailed Agent Reports &amp; Coordinator
                </h2>
                <p className="text-xs text-slate-400">
                  Click any card to filter the communication feed above
                </p>
              </div>
              {result && (
                <span className="font-mono text-[11px] text-slate-400">
                  route: {result.route.nodes.join(' → ')} · backup_target: {result.backup_target}
                </span>
              )}
            </div>

            <AgentCard
              id="coordinator"
              statusLabel={coordinatorSummary.modeLabel}
              statusTone={
                coordinatorSummary.modeLabel === 'COORDINATED'
                  ? 'coordinator'
                  : coordinatorSummary.modeLabel === 'BYPASSED'
                    ? 'bypassed'
                    : 'neutral'
              }
              message={coordinatorSummary.message}
              proposal={coordinatorSummary.detail}
              proposalHeading="Outcome Derived From Simulation"
              highlighted={activeActorSet.has('coordinator')}
              onClick={() =>
                setSelectedActor((prev) =>
                  prev === 'coordinator' ? 'all' : 'coordinator',
                )
              }
            />

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              {AGENT_ORDER.map((id) => {
                const card = resolveAdvancedCard(id);
                return (
                  <AgentCard
                    key={id}
                    id={id}
                    statusLabel={card.statusLabel}
                    statusTone={card.statusTone}
                    message={card.message}
                    proposal={card.proposal}
                    highlighted={activeActorSet.has(id)}
                    onClick={() =>
                      setSelectedActor((prev) => (prev === id ? 'all' : id))
                    }
                  />
                );
              })}
            </div>
          </section>

          {/* Session-only Run History (Advanced Mode only) */}
          <RunHistoryTable entries={history} onClear={() => setHistory([])} />
        </div>
      )}
    </motion.div>
  );
}
