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
  Sparkles,
  TrafficCone,
  X,
  Zap,
} from 'lucide-react';
import { agentApi, ApiError } from '../api/client';
import { AgentCard } from '../components/crisis/AgentCard';
import { AgentCommFeed } from '../components/crisis/AgentCommFeed';
import { AgentNegotiationFlow } from '../components/crisis/AgentNegotiationFlow';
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
    idleStatus: 'Ready to dispatch the ambulance when an emergency begins.',
    icon: Ambulance,
    iconBg: 'border-rose-500/25 bg-rose-500/15 text-rose-300',
  },
  traffic: {
    name: 'Traffic Agent',
    whatItDoes: 'Checks open roads and finds the fastest detour around closures.',
    idleStatus: 'Watching all roads and traffic signals.',
    icon: TrafficCone,
    iconBg: 'border-cyan-500/25 bg-cyan-500/15 text-cyan-300',
  },
  electricity: {
    name: 'Electricity Agent',
    whatItDoes: 'Monitors the power grid and assigns the mobile backup unit.',
    idleStatus: 'Power grid stable. Backup unit standing by.',
    icon: Zap,
    iconBg: 'border-amber-500/25 bg-amber-500/15 text-amber-300',
  },
  waste: {
    name: 'Waste Management Agent',
    whatItDoes: 'Moves collection trucks out of the way of emergency vehicles.',
    idleStatus: 'Trucks following their normal schedule.',
    icon: Recycle,
    iconBg: 'border-emerald-500/25 bg-emerald-500/15 text-emerald-300',
  },
};

const AGENT_ORDER: AgentId[] = ['emergency', 'traffic', 'electricity', 'waste'];
const REPLAY_INTERVAL_MS = 1450;

export function CrisisSimulatorView({
  onConnectionChange,
  refreshToken,
}: CrisisSimulatorViewProps) {
  const [cityMap, setCityMap] = useState<AgentMapResponse | null>(null);
  const [mapLoading, setMapLoading] = useState(true);
  const [mapError, setMapError] = useState<string | null>(null);

  // Default to Simple Mode for first-time users
  const [uiMode, setUiMode] = useState<UiMode>('simple');
  const [showIntro, setShowIntro] = useState(true);

  const [scenario, setScenario] = useState<CrisisScenario>('normal');
  const [coordinated, setCoordinated] = useState(true);

  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [result, setResult] = useState<AgentRunResponse | null>(null);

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

  // Auto-advance replay timer when in Advanced Mode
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

  const handleRun = async () => {
    if (running) return;
    setRunning(true);
    setRunError(null);
    setIsPlaying(false);
    try {
      const response = await agentApi.runSimulation({
        crisis: scenario,
        coordinated,
      });
      setResult(response);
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

  const handleReset = () => {
    setScenario('normal');
    setCoordinated(true);
    setResult(null);
    setRunError(null);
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

  const selectedScenarioMeta = SCENARIO_OPTIONS.find((s) => s.value === scenario);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="space-y-6"
    >
      {/* First-Time User Guide + Simple / Advanced Switch */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/50 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          {showIntro ? (
            <>
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cyan-500/25 bg-cyan-500/10 text-cyan-300">
                <Info className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white">
                  How it works
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                  This is a <strong className="text-slate-200">simulated smart city</strong> run
                  by four AI agents (Emergency, Traffic, Electricity, and Waste). Pick a crisis
                  on the right, choose whether agents coordinate, and click{' '}
                  <strong className="text-emerald-300">Run Simulation</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIntro(false)}
                aria-label="Hide guide"
                className="shrink-0 rounded-lg p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-300"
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

        {/* Simple / Advanced Segmented Control */}
        <div
          className="inline-flex shrink-0 items-center self-start rounded-xl border border-slate-800 bg-[#070b12] p-1 sm:self-center"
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
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
              uiMode === 'simple'
                ? 'bg-emerald-500/20 text-emerald-300 shadow-inner'
                : 'text-slate-400 hover:text-slate-200',
            )}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Simple Mode
          </button>
          <button
            type="button"
            onClick={() => setUiMode('advanced')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
              uiMode === 'advanced'
                ? 'bg-cyan-500/20 text-cyan-300 shadow-inner'
                : 'text-slate-400 hover:text-slate-200',
            )}
          >
            <Layers className="h-3.5 w-3.5" />
            Advanced Mode
          </button>
        </div>
      </section>

      {/* Errors / Success Feedback */}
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
      {result && !running && !runError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-100">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              <strong>Simulation complete:</strong> Ambulance routed to{' '}
              <strong>{result.destination.hospital}</strong> in{' '}
              <strong>{result.arrival_minutes} min</strong> (
              {result.coordinated ? 'Coordinator ON' : 'Coordinator OFF'}).
            </span>
          </div>
          {uiMode === 'simple' && (
            <button
              type="button"
              onClick={() => setUiMode('advanced')}
              className="font-medium text-cyan-300 hover:text-cyan-200"
            >
              Inspect agent details →
            </button>
          )}
        </div>
      )}

      {/* HERO ROW: Expanded 2.5D Smart City + Clean Crisis Controls */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* City Map — Main Attraction */}
        <div className="glass-panel rounded-2xl p-4 sm:p-5 xl:col-span-9">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Miniature Smart City
              </h2>
              <p className="text-xs text-slate-400">
                {result
                  ? `Showing route to ${result.destination.hospital}${result.closed_roads.length > 0 ? ` · Avoiding ${result.closed_roads.join(', ')}` : ''}`
                  : 'Hover over roads or buildings to explore. Click Run Simulation to dispatch the ambulance.'}
              </p>
            </div>
            {running && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/15 px-3 py-1 text-xs font-medium text-amber-200">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Running agents…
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

        {/* Crisis Control Panel */}
        <div className="glass-panel flex flex-col justify-between rounded-2xl p-5 xl:col-span-3">
          <div className="space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Choose a Scenario
              </h2>
              <p className="text-xs text-slate-400">
                Test how the city handles an emergency
              </p>
            </div>

            <div className="space-y-2">
              {SCENARIO_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const selected = scenario === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setScenario(opt.value)}
                    className={cn(
                      'flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition',
                      selected
                        ? 'border-emerald-500/45 bg-emerald-500/12 text-white shadow-[0_0_18px_-10px_rgba(16,185,129,0.8)]'
                        : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700 hover:bg-slate-800/50',
                    )}
                  >
                    <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', opt.accent)} />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold leading-tight">
                        {opt.label}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {opt.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Coordinator ON/OFF */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-white">
                  Coordinator
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={coordinated}
                  onClick={() => setCoordinated((prev) => !prev)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition',
                    coordinated
                      ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-300'
                      : 'border-amber-400/40 bg-amber-500/15 text-amber-300',
                  )}
                >
                  <span
                    className={cn(
                      'h-2 w-2 rounded-full',
                      coordinated ? 'bg-emerald-400' : 'bg-amber-400',
                    )}
                  />
                  {coordinated ? 'ON' : 'OFF'}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] leading-snug text-slate-400">
                {coordinated
                  ? 'ON: Agents work together to prioritize life safety and clear roads.'
                  : 'OFF: Agents act independently without sharing decisions.'}
              </p>
            </div>
          </div>

          {/* Primary Action */}
          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              onClick={() => void handleRun()}
              disabled={running || !cityMap}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold text-slate-950 shadow-[0_0_26px_-6px_rgba(16,185,129,0.85)] transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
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
            {result && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-slate-600 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
            {!result && selectedScenarioMeta && (
              <p className="text-center text-[11px] text-slate-500">
                Ready: <span className="text-slate-300">{selectedScenarioMeta.label}</span>
              </p>
            )}
          </div>
        </div>
      </section>

      {/* KEY RESULTS — Hidden before simulation! */}
      {result && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="glass-panel rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-400">
                Ambulance Arrival
              </p>
              <Clock className="h-4 w-4 text-emerald-300" />
            </div>
            <p className="mt-2 text-2xl font-bold tracking-tight text-white">
              {result.arrival_minutes} min
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              {result.coordinated ? 'With Coordinator ON' : 'With Coordinator OFF'}
            </p>
          </div>

          <div className="glass-panel rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-400">
                Destination Hospital
              </p>
              <Hospital className="h-4 w-4 text-sky-300" />
            </div>
            <p className="mt-2 truncate text-xl font-bold tracking-tight text-white">
              {result.destination.hospital}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              At junction {result.destination.junction}
            </p>
          </div>

          <div className="glass-panel rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-400">Road Status</p>
              <Route className="h-4 w-4 text-cyan-300" />
            </div>
            <p className="mt-2 truncate text-xl font-bold tracking-tight text-white">
              {result.closed_roads.length > 0
                ? `${result.closed_roads.join(', ')} closed`
                : 'All roads open'}
            </p>
            <p className="mt-1 truncate text-[11px] text-slate-400">
              Route: {result.route.roads.join(' → ')}
            </p>
          </div>

          <div className="glass-panel rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-400">Backup Power</p>
              <Zap className="h-4 w-4 text-amber-300" />
            </div>
            <p className="mt-2 truncate text-xl font-bold tracking-tight text-white">
              {result.backup_target === 'none'
                ? 'Not needed'
                : result.backup_target}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              {result.backup_target === 'none'
                ? 'Grid running normally'
                : '1 mobile generator assigned'}
            </p>
          </div>
        </section>
      )}

      {/* ---------------- SIMPLE MODE (Default) ---------------- */}
      {uiMode === 'simple' && (
        <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* 4 Compact Plain-English Agent Cards */}
          <div className="xl:col-span-7">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  City AI Agents
                </h2>
                <p className="text-xs text-slate-400">
                  Four specialized agents manage different parts of the city
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {AGENT_ORDER.map((id) => {
                const info = SIMPLE_AGENT_INFO[id];
                const Icon = info.icon;
                const report = result?.agents.find((a) => a.id === id);

                return (
                  <article
                    key={id}
                    className="glass-panel flex flex-col justify-between rounded-2xl p-4"
                  >
                    <div>
                      <div className="flex items-center gap-2.5">
                        <div
                          className={cn(
                            'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border',
                            info.iconBg,
                          )}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <h3 className="text-sm font-semibold text-white">
                          {info.name}
                        </h3>
                      </div>
                      <p className="mt-2.5 text-[11px] text-slate-400">
                        {info.whatItDoes}
                      </p>
                    </div>

                    <div className="mt-3 rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        {running
                          ? 'Right now'
                          : report
                            ? 'Decision made'
                            : 'Current status'}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-200">
                        {running
                          ? 'Checking conditions and deciding how to respond…'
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

      {/* ---------------- ADVANCED MODE (All Phase 3 Components Preserved) ---------------- */}
      {uiMode === 'advanced' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-500/20 bg-cyan-500/8 px-4 py-2.5 text-xs text-cyan-100">
            <span>
              <strong>Advanced Mode:</strong> Showing technical agent
              negotiation graph, raw simulation events, and synchronized replay.
            </span>
            <span className="font-mono text-[10px] text-cyan-300/80">
              GET /agents/map · POST /agents/run
            </span>
          </div>

          {/* Interactive Negotiation Network & Communication Feed */}
          <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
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

          {/* All 5 Detailed Agent Cards */}
          <section className="space-y-4">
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

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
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
        </div>
      )}
    </motion.div>
  );
}
