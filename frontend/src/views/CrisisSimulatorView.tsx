import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  Ambulance,
  CheckCircle2,
  Clock,
  Hospital,
  Layers,
  Loader2,
  MapPin,
  Play,
  Recycle,
  RotateCcw,
  Scale,
  Sparkles,
  TrafficCone,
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
    desc: 'Main road blocked',
    icon: TrafficCone,
    accent: 'text-cyan-300',
  },
  {
    value: 'blackout',
    label: 'Power Failure',
    desc: 'North District outage',
    icon: Zap,
    accent: 'text-amber-300',
  },
  {
    value: 'both',
    label: 'Combined Emergency',
    desc: 'Power outage + road blocked',
    icon: Ambulance,
    accent: 'text-rose-300',
  },
];

const SIMPLE_AGENT_INFO: Record<
  AgentId,
  {
    name: string;
    idleText: string;
    icon: typeof Ambulance;
    iconBg: string;
    highlightRing: string;
  }
> = {
  emergency: {
    name: 'Emergency Agent',
    idleText: 'Ready for dispatch.',
    icon: Ambulance,
    iconBg: 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/25',
    highlightRing: 'ring-1 ring-rose-400/70 shadow-[0_0_20px_-8px_rgba(251,113,133,0.75)]',
  },
  traffic: {
    name: 'Traffic Agent',
    idleText: 'Monitoring open roads.',
    icon: TrafficCone,
    iconBg: 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/25',
    highlightRing: 'ring-1 ring-cyan-400/70 shadow-[0_0_20px_-8px_rgba(34,211,238,0.75)]',
  },
  electricity: {
    name: 'Electricity Agent',
    idleText: 'Backup unit on standby.',
    icon: Zap,
    iconBg: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/25',
    highlightRing: 'ring-1 ring-amber-400/70 shadow-[0_0_20px_-8px_rgba(251,191,36,0.75)]',
  },
  waste: {
    name: 'Waste Management Agent',
    idleText: 'Trucks on normal schedule.',
    icon: Recycle,
    iconBg: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/25',
    highlightRing: 'ring-1 ring-emerald-400/70 shadow-[0_0_20px_-8px_rgba(52,211,153,0.75)]',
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
  const [scenario, setScenario] = useState<CrisisScenario>('normal');
  const [teamwork, setTeamwork] = useState(true);

  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [result, setResult] = useState<AgentRunResponse | null>(null);

  // Compare Results state
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [comparison, setComparison] = useState<ComparisonPair | null>(null);

  // Session run history (Advanced Mode)
  const [history, setHistory] = useState<RunHistoryEntry[]>([]);

  // Synchronized simulation replay & filtering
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
          : 'Could not load the city map from the backend.';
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
        coordinated: teamwork,
      });
      setResult(response);
      appendHistory([makeHistoryEntry(response, 'single')]);
      setActiveStepIndex(0);
      setSelectedActor('all');
      setIsPlaying(response.events.length > 1);
      onConnectionChange('connected');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.detail
          : 'Could not run simulation. Check the backend connection.';
      setRunError(msg);
      onConnectionChange('error');
    } finally {
      setRunning(false);
    }
  };

  const handleCompare = async () => {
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
          : 'Comparison failed. Existing city state was preserved.';
      setCompareError(msg);
      onConnectionChange('error');
    } finally {
      setComparing(false);
    }
  };

  const handleReset = () => {
    setScenario('normal');
    setTeamwork(true);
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
        message: 'Evaluating conditions and preparing a proposal…',
        proposal: undefined,
      };
    }
    if (runError && !result) {
      return {
        statusLabel: 'ERROR',
        statusTone: 'error' as const,
        message: 'Unable to load decision from backend.',
        proposal: undefined,
      };
    }
    const found = result?.agents.find((a) => a.id === id);
    if (!found) {
      return {
        statusLabel: 'READY',
        statusTone: 'neutral' as const,
        message: SIMPLE_AGENT_INFO[id].idleText,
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
      transition={{ duration: 0.2 }}
      className="space-y-3"
    >
      {/* Mode Bar — clean Simple / Advanced switch */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-400">
          {uiMode === 'simple'
            ? 'Choose a crisis on the right and start the simulation.'
            : 'Technical view: road/junction IDs, negotiation network, feed replay, and run history.'}
        </p>
        <div
          className="inline-flex shrink-0 items-center rounded-lg border border-slate-800 bg-[#0a1220] p-0.5"
          role="group"
          aria-label="Dashboard mode"
        >
          <button
            type="button"
            onClick={() => setUiMode('simple')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-[11px] font-semibold transition',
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
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-[11px] font-semibold transition',
              uiMode === 'advanced'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:text-slate-200',
            )}
          >
            <Layers className="h-3 w-3" />
            Advanced Mode
          </button>
        </div>
      </div>

      {/* Error Banners */}
      {mapError && (
        <ErrorBanner
          title="Could not load city map"
          message={mapError}
          onRetry={() => void fetchMap()}
        />
      )}
      {runError && (
        <ErrorBanner
          title="Simulation failed"
          message={runError}
          onRetry={() => void handleRun()}
          retryLabel="Try again"
        />
      )}
      {compareError && (
        <ErrorBanner
          title="Comparison failed"
          message={compareError}
          onRetry={() => void handleCompare()}
          retryLabel="Retry"
        />
      )}

      {/* 4 TOP RESULT CARDS (Always visible with waiting states before simulation) */}
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="glass-panel rounded-xl px-4 py-2.5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-slate-400">
              Ambulance Arrival
            </p>
            <Clock className="h-3.5 w-3.5 text-emerald-300" />
          </div>
          <p className="mt-0.5 text-lg font-bold tracking-tight text-white">
            {result ? `${result.arrival_minutes} min` : '—'}
          </p>
          <p className="text-[11px] text-slate-500">
            {result
              ? result.coordinated
                ? 'With teamwork'
                : 'Without teamwork'
              : 'Waiting for run'}
          </p>
        </div>

        <div className="glass-panel rounded-xl px-4 py-2.5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-slate-400">
              Destination Hospital
            </p>
            <Hospital className="h-3.5 w-3.5 text-sky-300" />
          </div>
          <p className="mt-0.5 truncate text-lg font-bold tracking-tight text-white">
            {result ? result.destination.hospital : '—'}
          </p>
          <p className="text-[11px] text-slate-500">
            {result
              ? uiMode === 'advanced'
                ? `Junction ${result.destination.junction}`
                : 'Assigned hospital'
              : 'Waiting for run'}
          </p>
        </div>

        <div className="glass-panel rounded-xl px-4 py-2.5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-slate-400">
              Backup Power
            </p>
            <Zap className="h-3.5 w-3.5 text-amber-300" />
          </div>
          <p className="mt-0.5 truncate text-lg font-bold tracking-tight text-white">
            {result
              ? result.backup_target === 'none'
                ? 'Not needed'
                : result.backup_target
              : '—'}
          </p>
          <p className="text-[11px] text-slate-500">
            {result
              ? result.backup_target === 'none'
                ? 'Grid stable'
                : 'Generator assigned'
              : 'Waiting for run'}
          </p>
        </div>

        <div className="glass-panel rounded-xl px-4 py-2.5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-slate-400">
              Emergency Status
            </p>
            <Activity
              className={cn(
                'h-3.5 w-3.5',
                running || comparing
                  ? 'animate-pulse text-amber-300'
                  : result
                    ? isPlaying
                      ? 'text-cyan-300'
                      : 'text-emerald-300'
                    : 'text-slate-500',
              )}
            />
          </div>
          <p className="mt-0.5 truncate text-lg font-bold tracking-tight text-white">
            {running
              ? 'Running…'
              : comparing
                ? 'Comparing…'
                : result
                  ? isPlaying
                    ? 'Replaying'
                    : 'Complete'
                  : 'Waiting'}
          </p>
          <p className="truncate text-[11px] text-slate-500">
            {result
              ? getScenarioLabel(result.crisis)
              : 'Ready to simulate'}
          </p>
        </div>
      </section>

      {/* HERO ROW: Central 2.5D Miniature City + Right-Side Crisis Control Panel */}
      <section className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
        {/* Central Miniature City */}
        <div className="glass-panel rounded-2xl p-3 xl:col-span-9">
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
              simpleMode={uiMode === 'simple'}
            />
          ) : (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 py-14 text-center">
              <MapPin className="h-7 w-7 text-slate-500" />
              <p className="mt-2 text-sm text-slate-300">City map unavailable</p>
            </div>
          )}
        </div>

        {/* Right-Side Crisis Control Panel */}
        <aside className="glass-panel flex flex-col justify-between rounded-2xl p-4 xl:col-span-3">
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-white">
              Crisis Controls
            </h2>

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
                      'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition disabled:opacity-60',
                      selected
                        ? 'bg-emerald-500/15 text-white ring-1 ring-emerald-400/45'
                        : 'bg-slate-900/60 text-slate-300 hover:bg-slate-800/70',
                    )}
                  >
                    <Icon className={cn('h-4 w-4 shrink-0', opt.accent)} />
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-semibold leading-tight">
                        {opt.label}
                      </p>
                      <p className="text-[10.5px] text-slate-400">{opt.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Agent Teamwork ON/OFF */}
            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-900/60 px-3 py-2.5">
              <span className="text-xs font-semibold text-white">
                Agent Teamwork
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={teamwork}
                disabled={busy}
                onClick={() => setTeamwork((prev) => !prev)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold transition disabled:opacity-60',
                  teamwork
                    ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40'
                    : 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/40',
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    teamwork ? 'bg-emerald-400' : 'bg-amber-400',
                  )}
                />
                {teamwork ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          {/* Primary Actions — Always visible at laptop resolution */}
          <div className="mt-3.5 space-y-2">
            <button
              type="button"
              onClick={() => void handleRun()}
              disabled={busy || !cityMap}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 shadow-[0_0_22px_-6px_rgba(16,185,129,0.85)] transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {running ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Starting…
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  Start Simulation
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleCompare()}
              disabled={busy || !cityMap}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-200 ring-1 ring-cyan-500/35 transition hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {comparing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Comparing…
                </>
              ) : (
                <>
                  <Scale className="h-3.5 w-3.5" />
                  Compare Results
                </>
              )}
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={handleReset}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-400 transition hover:bg-slate-800 hover:text-white disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>
        </aside>
      </section>

      {/* INLINE COMPARISON RESULT (when Compare Results clicked) */}
      {comparison && (
        <ModeComparison
          comparison={comparison}
          onDismiss={() => setComparison(null)}
        />
      )}

      {/* ---------------- SIMPLE MODE: 4 Agent Cards + Timeline ---------------- */}
      {uiMode === 'simple' && (
        <section className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:col-span-7">
            {AGENT_ORDER.map((id) => {
              const info = SIMPLE_AGENT_INFO[id];
              const Icon = info.icon;
              const report = result?.agents.find((a) => a.id === id);
              const isHighlighted = activeActorSet.has(id) && (isPlaying || running);

              return (
                <article
                  key={id}
                  className={cn(
                    'glass-panel rounded-xl p-3.5 transition-all',
                    isHighlighted && info.highlightRing,
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                          info.iconBg,
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <h3 className="text-[13px] font-semibold text-white">
                        {info.name}
                      </h3>
                    </div>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        running
                          ? 'bg-amber-500/15 text-amber-300'
                          : report
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-slate-800 text-slate-400',
                      )}
                    >
                      {running ? 'Working' : report ? report.status : 'Ready'}
                    </span>
                  </div>
                  <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
                    {running
                      ? 'Evaluating the crisis…'
                      : report
                        ? report.message
                        : info.idleText}
                  </p>
                </article>
              );
            })}
          </div>

          <div className="xl:col-span-5">
            <SimpleTimeline events={parsedEvents} summary={result?.summary} />
          </div>
        </section>
      )}

      {/* ---------------- ADVANCED MODE: All Technical Features Preserved ---------------- */}
      {uiMode === 'advanced' && (
        <div className="space-y-4">
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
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
              <h2 className="text-sm font-semibold text-white">
                Coordinator &amp; Detailed Agent Decisions
              </h2>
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

          <SimpleTimeline events={parsedEvents} summary={result?.summary} />
          <RunHistoryTable entries={history} onClear={() => setHistory([])} />
        </div>
      )}
    </motion.div>
  );
}
