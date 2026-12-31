import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Ambulance,
  CheckCircle2,
  Clock,
  Hospital,
  Info,
  Loader2,
  MapPin,
  Play,
  Recycle,
  RotateCcw,
  Scale,
  TrafficCone,
  Zap,
} from 'lucide-react';
import { agentApi, ApiError } from '../api/client';
import { AgentCard } from '../components/crisis/AgentCard';
import { AgentCommFeed } from '../components/crisis/AgentCommFeed';
import { AgentDetailModal } from '../components/crisis/AgentDetailModal';
import { AgentNegotiationFlow } from '../components/crisis/AgentNegotiationFlow';
import { ComparisonModal } from '../components/crisis/ComparisonModal';
import { type ComparisonPair } from '../components/crisis/ModeComparison';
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
  /** 'simple' renders the city-first game view; 'advanced' renders technical panels. */
  mode: 'simple' | 'advanced';
  onConnectionChange: (state: ConnectionState) => void;
  refreshToken: number;
}

const SCENARIO_OPTIONS: Array<{
  value: CrisisScenario;
  label: string;
  icon: typeof CheckCircle2;
  activeClass: string;
  iconClass: string;
}> = [
  {
    value: 'normal',
    label: 'Normal',
    icon: CheckCircle2,
    activeClass: 'border-emerald-400/50 bg-emerald-500/18 text-emerald-200 shadow-[0_0_18px_-8px_rgba(16,185,129,0.9)]',
    iconClass: 'text-emerald-300',
  },
  {
    value: 'closure',
    label: 'Road Closure',
    icon: TrafficCone,
    activeClass: 'border-rose-400/50 bg-rose-500/18 text-rose-200 shadow-[0_0_18px_-8px_rgba(244,63,94,0.85)]',
    iconClass: 'text-rose-300',
  },
  {
    value: 'blackout',
    label: 'Power Cut',
    icon: Zap,
    activeClass: 'border-amber-400/50 bg-amber-500/18 text-amber-200 shadow-[0_0_18px_-8px_rgba(245,158,11,0.85)]',
    iconClass: 'text-amber-300',
  },
  {
    value: 'both',
    label: 'Combined Crisis',
    icon: Ambulance,
    activeClass: 'border-rose-400/60 bg-gradient-to-r from-rose-500/20 to-amber-500/20 text-white shadow-[0_0_20px_-8px_rgba(244,63,94,0.9)]',
    iconClass: 'text-rose-300',
  },
];

const AGENT_INFO: Record<
  AgentId,
  {
    name: string;
    whatItDoes: string;
    idleText: string;
    icon: typeof Ambulance;
    accentColor: string;
    iconBg: string;
    activeBorder: string;
  }
> = {
  emergency: {
    name: 'Emergency',
    whatItDoes: 'Dispatches the ambulance and picks the safest hospital.',
    idleText: 'Standby',
    icon: Ambulance,
    accentColor: 'text-rose-300',
    iconBg: 'bg-rose-500/15 text-rose-300 border-rose-500/25',
    activeBorder: 'border-rose-400/70 bg-rose-500/12 shadow-[0_0_18px_-8px_rgba(251,113,133,0.9)]',
  },
  traffic: {
    name: 'Traffic',
    whatItDoes: 'Monitors roads and finds detours around closures.',
    idleText: 'Clear',
    icon: TrafficCone,
    accentColor: 'text-cyan-300',
    iconBg: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/25',
    activeBorder: 'border-cyan-400/70 bg-cyan-500/12 shadow-[0_0_18px_-8px_rgba(34,211,238,0.9)]',
  },
  electricity: {
    name: 'Electricity',
    whatItDoes: 'Monitors power and allocates the mobile backup unit.',
    idleText: 'Stable',
    icon: Zap,
    accentColor: 'text-amber-300',
    iconBg: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
    activeBorder: 'border-amber-400/70 bg-amber-500/12 shadow-[0_0_18px_-8px_rgba(251,191,36,0.9)]',
  },
  waste: {
    name: 'Waste',
    whatItDoes: 'Clears collection trucks from the emergency corridor.',
    idleText: 'Scheduled',
    icon: Recycle,
    accentColor: 'text-emerald-300',
    iconBg: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
    activeBorder: 'border-emerald-400/70 bg-emerald-500/12 shadow-[0_0_18px_-8px_rgba(52,211,153,0.9)]',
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

/** Short, factual status line derived directly from each actual backend AgentReport. */
function getShortAgentStatus(id: AgentId, result: AgentRunResponse | null, running: boolean): string {
  if (running) return 'Thinking…';
  if (!result) return AGENT_INFO[id].idleText;
  const rep = result.agents.find((a) => a.id === id);
  if (!rep) return AGENT_INFO[id].idleText;
  const lower = rep.message.toLowerCase();

  if (id === 'emergency') {
    if (lower.includes('divert')) return `Diverted → ${result.destination.hospital}`;
    return `→ ${result.destination.hospital}`;
  }
  if (id === 'traffic') {
    if (lower.includes('closed')) return 'Rerouted';
    if (lower.includes('dark')) return 'Signals dark';
    if (lower.includes('restored')) return 'Signals powered';
    return 'Route ready';
  }
  if (id === 'electricity') {
    if (result.backup_target === 'none') return 'Grid stable';
    return `Backup → ${result.backup_target}`;
  }
  if (id === 'waste') {
    if (lower.includes('obstruct') || lower.includes('remained')) return 'Blocking R10';
    if (lower.includes('pulled aside')) return 'Cleared path';
    return 'No conflict';
  }
  return rep.status;
}

export function CrisisSimulatorView({
  mode,
  onConnectionChange,
  refreshToken,
}: CrisisSimulatorViewProps) {
  const [cityMap, setCityMap] = useState<AgentMapResponse | null>(null);
  const [mapLoading, setMapLoading] = useState(true);
  const [mapError, setMapError] = useState<string | null>(null);

  const [scenario, setScenario] = useState<CrisisScenario>('normal');
  const [teamwork, setTeamwork] = useState(true);

  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [result, setResult] = useState<AgentRunResponse | null>(null);

  // Comparison modal
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [comparison, setComparison] = useState<ComparisonPair | null>(null);
  const [compareModalOpen, setCompareModalOpen] = useState(false);

  // Agent detail modal (when clicking any agent pill in Simple Mode)
  const [inspectAgentId, setInspectAgentId] = useState<AgentId | null>(null);

  // Session run history (shown in Advanced Details)
  const [history, setHistory] = useState<RunHistoryEntry[]>([]);

  // Synchronized simulation replay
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
          : 'Could not reach the simulation backend on port 8000.';
      setMapError(msg);
      onConnectionChange('error');
    } finally {
      setMapLoading(false);
    }
  }, [onConnectionChange]);

  useEffect(() => {
    void fetchMap();
  }, [fetchMap, refreshToken]);

  // Auto-advance replay steps so agent indicators pulse in real time with actual backend events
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
          : 'Simulation could not complete. Please verify the backend is running.';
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
      setCompareModalOpen(true);
      appendHistory([
        makeHistoryEntry(coord, 'cmp-on'),
        makeHistoryEntry(independent, 'cmp-off'),
      ]);
      onConnectionChange('connected');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.detail
          : 'Could not compare both modes. Your current city state was preserved.';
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
    setCompareModalOpen(false);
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
        message: AGENT_INFO[id].whatItDoes,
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
  const inspectedReport = inspectAgentId
    ? result?.agents.find((a) => a.id === inspectAgentId)
    : undefined;

  /* ------------------------------------------------------------------------ */
  /*  A. SIMPLE CITY-FIRST SIMULATION GAME VIEW (DEFAULT)                     */
  /* ------------------------------------------------------------------------ */
  if (mode === 'simple') {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2 }}
        className="mx-auto flex w-full max-w-[1440px] flex-col gap-3"
      >
        {/* Minimal Title + Horizontal Scenario Buttons */}
        <div className="flex flex-col items-center justify-between gap-2.5 lg:flex-row">
          <div className="text-center lg:text-left">
            <div className="flex flex-wrap items-baseline justify-center gap-x-2.5 lg:justify-start">
              <h1 className="text-lg font-bold tracking-tight text-white">
                AgentTown
              </h1>
              <span className="text-xs font-medium text-emerald-300/90">
                A city that thinks together.
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Create a crisis. Watch the agents respond.
            </p>
          </div>

          {/* 4 Compact Horizontal Scenario Pills */}
          <div
            className="flex flex-wrap items-center justify-center gap-1.5"
            role="group"
            aria-label="Choose crisis scenario"
          >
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
                    'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition disabled:opacity-60',
                    selected
                      ? opt.activeClass
                      : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700 hover:text-white',
                  )}
                >
                  <Icon className={cn('h-3.5 w-3.5', selected ? '' : opt.iconClass)} />
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Inline Errors */}
        {mapError && (
          <ErrorBanner
            title="City map unavailable"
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

        {/* MAIN ATTRACTION: Full-Width Clean 2.5D Miniature City */}
        <section className="w-full">
          {mapLoading && !cityMap ? (
            <LoadingState
              label="Building smart city…"
              sublabel="Loading roads, hospitals, and neighborhoods"
            />
          ) : cityMap ? (
            <SimMapPreview
              map={cityMap}
              scenario={scenario}
              result={result}
              ambulanceTrigger={ambulanceTrigger}
              simpleMode
            />
          ) : (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 py-16 text-center">
              <MapPin className="h-7 w-7 text-slate-500" />
              <p className="mt-2 text-sm text-slate-300">City unavailable</p>
            </div>
          )}
        </section>

        {/* ONE CLEAN HORIZONTAL CONTROL BAR */}
        <section className="flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-slate-800/80 bg-slate-950/70 px-4 py-2.5 backdrop-blur sm:justify-between">
          {/* Agent Teamwork ON/OFF */}
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-semibold text-slate-200">
              Agent Teamwork
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={teamwork}
              disabled={busy}
              onClick={() => setTeamwork((prev) => !prev)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition disabled:opacity-60',
                teamwork
                  ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-300'
                  : 'border-amber-400/45 bg-amber-500/15 text-amber-300',
              )}
            >
              <span
                className={cn(
                  'h-2 w-2 rounded-full',
                  teamwork ? 'bg-emerald-400' : 'bg-amber-400',
                )}
              />
              {teamwork ? 'ON' : 'OFF'}
            </button>
            <span
              title="When ON, agents coordinate decisions together (such as prioritizing hospital backup power and clearing ambulance roads). When OFF, each agent acts alone."
              className="hidden cursor-help items-center gap-1 text-[11px] text-slate-400 sm:inline-flex"
            >
              <Info className="h-3.5 w-3.5 text-slate-500" />
              <span className="hidden md:inline">
                {teamwork ? 'Agents coordinate' : 'Agents act alone'}
              </span>
            </span>
          </div>

          {/* Primary & Secondary Actions */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void handleRun()}
              disabled={busy || !cityMap}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2 text-sm font-bold text-slate-950 shadow-[0_0_24px_-6px_rgba(16,185,129,0.85)] transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {running ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Simulating…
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
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/12 px-4 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-50"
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

            {(result || comparison) && (
              <button
                type="button"
                disabled={busy}
                onClick={handleReset}
                title="Reset city"
                aria-label="Reset city"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-800 bg-slate-900/70 text-slate-400 transition hover:border-slate-700 hover:text-white disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </section>

        {/* COMPACT HORIZONTAL 4-AGENT STRIP (click any agent for details) */}
        <section
          className="grid grid-cols-2 gap-2 sm:grid-cols-4"
          aria-label="City agents"
        >
          {AGENT_ORDER.map((id) => {
            const info = AGENT_INFO[id];
            const Icon = info.icon;
            const isHighlighted = activeActorSet.has(id) && (isPlaying || running);
            const status = getShortAgentStatus(id, result, running);

            return (
              <button
                key={id}
                type="button"
                onClick={() => setInspectAgentId(id)}
                className={cn(
                  'flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition',
                  isHighlighted
                    ? info.activeBorder
                    : 'border-slate-800/80 bg-slate-950/60 hover:border-slate-700 hover:bg-slate-900/80',
                )}
              >
                <span
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                    info.iconBg,
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-white">
                    {info.name}
                  </p>
                  <p className={cn('truncate text-[11px]', isHighlighted ? info.accentColor : 'text-slate-400')}>
                    {status}
                  </p>
                </div>
              </button>
            );
          })}
        </section>

        {/* SIMPLE RESULT STRIP (Hidden before simulation runs) */}
        {result && (
          <section className="flex flex-col gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/8 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2 text-xs">
              <span
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider',
                  isPlaying
                    ? 'border-cyan-400/40 bg-cyan-500/20 text-cyan-200 animate-pulse'
                    : 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200',
                )}
              >
                {isPlaying ? 'Replaying' : 'Complete'}
              </span>

              <span className="inline-flex items-center gap-1.5 text-slate-200">
                <Clock className="h-3.5 w-3.5 text-emerald-300" />
                <strong className="text-white">{result.arrival_minutes} min</strong>
              </span>

              <span className="inline-flex items-center gap-1.5 text-slate-200">
                <Hospital className="h-3.5 w-3.5 text-sky-300" />
                <strong className="text-white">{result.destination.hospital}</strong>
              </span>

              <span className="inline-flex items-center gap-1.5 text-slate-200">
                <Zap className="h-3.5 w-3.5 text-amber-300" />
                <span className="text-slate-300">Backup:</span>{' '}
                <strong className="text-white">
                  {result.backup_target === 'none' ? 'Not needed' : result.backup_target}
                </strong>
              </span>
            </div>

            <p className="text-xs text-emerald-100/90 sm:max-w-md sm:text-right">
              {result.summary}
            </p>
          </section>
        )}

        {/* Modals */}
        <AgentDetailModal
          agentId={inspectAgentId}
          report={inspectedReport}
          whatItDoes={inspectAgentId ? AGENT_INFO[inspectAgentId].whatItDoes : ''}
          idleDescription={
            inspectAgentId
              ? `${AGENT_INFO[inspectAgentId].name} is ready. Start a simulation to see its decision.`
              : ''
          }
          onClose={() => setInspectAgentId(null)}
        />
        <ComparisonModal
          comparison={compareModalOpen ? comparison : null}
          onClose={() => setCompareModalOpen(false)}
        />
      </motion.div>
    );
  }

  /* ------------------------------------------------------------------------ */
  /*  B. ADVANCED DETAILS VIEW (All Technical Panels Preserved Here)          */
  /* ------------------------------------------------------------------------ */
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="mx-auto w-full max-w-[1440px] space-y-5"
    >
      {/* Top Info Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-500/20 bg-cyan-500/8 px-4 py-2.5 text-xs text-cyan-100">
        <span>
          <strong>Advanced Details:</strong> Full negotiation network,
          communication feed, replay, agent decisions, run history, and map metadata.
        </span>
        <span className="font-mono text-[10px] text-cyan-300/85">
          GET /agents/map · POST /agents/run · 9-junction model
        </span>
      </div>

      {!result && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3 text-xs text-slate-300">
          <span>
            No simulation run yet. Run a scenario here or in the{' '}
            <strong>Simulator</strong> tab to populate agent events and decisions.
          </span>
          <button
            type="button"
            disabled={busy || !cityMap}
            onClick={() => void handleRun()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            Run {getScenarioLabel(scenario)}
          </button>
        </div>
      )}

      {/* Full Technical Map (shows road/junction IDs & full legend) */}
      {cityMap && (
        <section className="glass-panel rounded-2xl p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              Technical City Map (Road &amp; Junction IDs)
            </h2>
            <span className="font-mono text-[10px] text-slate-400">
              {cityMap.junctions.length} junctions · {cityMap.roads.length} roads · ambulance_base: {cityMap.ambulance_base}
            </span>
          </div>
          <SimMapPreview
            map={cityMap}
            scenario={scenario}
            result={result}
            ambulanceTrigger={ambulanceTrigger}
            simpleMode={false}
          />
        </section>
      )}

      {/* Agent Negotiation Network & Communication Feed */}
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

      {/* Full Simulation Timeline */}
      <SimpleTimeline events={parsedEvents} summary={result?.summary} />

      {/* Central Coordinator + Detailed Agent Reports */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-white">
            Coordinator &amp; Detailed Agent Reports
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

      {/* Session Run History */}
      <RunHistoryTable entries={history} onClear={() => setHistory([])} />

      {/* Isolated Model Architecture Note (kept exclusively in Advanced Details) */}
      <section className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-4 text-xs text-slate-400">
        <p className="font-semibold text-slate-200">Backend Model Notes</p>
        <p className="mt-1 leading-relaxed">
          The <strong>Simulator</strong> and <strong>Advanced Details</strong> tabs
          use the 9-junction city model (<code className="font-mono text-cyan-300">GET /agents/map</code>,{' '}
          <code className="font-mono text-cyan-300">POST /agents/run</code>). The{' '}
          <strong>Live Monitor</strong> tab uses the separate 4-junction live grid (
          <code className="font-mono text-cyan-300">WS /ws</code>). Both models are kept
          strictly isolated. Simulation events are deterministic Python agent outputs,
          not live LLM reasoning.
        </p>
      </section>
    </motion.div>
  );
}
