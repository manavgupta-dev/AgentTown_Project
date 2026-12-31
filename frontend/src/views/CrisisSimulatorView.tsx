import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Clock,
  Hospital,
  MapPin,
  Play,
  RotateCcw,
  Route,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { agentApi, ApiError } from '../api/client';
import { AgentCard } from '../components/crisis/AgentCard';
import { SimMapPreview } from '../components/crisis/SimMapPreview';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { LoadingState } from '../components/ui/LoadingState';
import { cn } from '../utils/cn';
import type {
  AgentId,
  AgentMapResponse,
  AgentRunResponse,
  AgentStatus,
  ConnectionState,
  CrisisScenario,
} from '../types/city';

interface CrisisSimulatorViewProps {
  onConnectionChange: (state: ConnectionState) => void;
  refreshToken: number;
}

const SCENARIO_OPTIONS: Array<{ value: CrisisScenario; label: string; desc: string }> = [
  { value: 'normal', label: 'Normal operations', desc: 'All roads open, grid stable' },
  { value: 'blackout', label: 'North District blackout', desc: 'Transformer failure at A3' },
  { value: 'closure', label: 'Road closure (R1)', desc: 'R1 blocked; traffic detour required' },
  { value: 'both', label: 'Blackout + R1 closure', desc: 'Combined multi-agent crisis' },
];

const DEFAULT_AGENT_COPY: Record<AgentId, string> = {
  emergency: 'Standing by for urgent dispatch requests and hospital availability.',
  electricity: 'Grid stable. One mobile backup unit available for deployment.',
  traffic: 'Monitoring the 9-junction road network and signal status.',
  waste: 'Collection trucks operating on standard schedule.',
};

const AGENT_ORDER: AgentId[] = ['emergency', 'electricity', 'traffic', 'waste'];

export function CrisisSimulatorView({
  onConnectionChange,
  refreshToken,
}: CrisisSimulatorViewProps) {
  const [cityMap, setCityMap] = useState<AgentMapResponse | null>(null);
  const [mapLoading, setMapLoading] = useState(true);
  const [mapError, setMapError] = useState<string | null>(null);

  const [scenario, setScenario] = useState<CrisisScenario>('normal');
  const [coordinated, setCoordinated] = useState(true);

  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [result, setResult] = useState<AgentRunResponse | null>(null);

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
          : 'Failed to load city map from GET /agents/map.';
      setMapError(msg);
      onConnectionChange('error');
    } finally {
      setMapLoading(false);
    }
  }, [onConnectionChange]);

  useEffect(() => {
    void fetchMap();
  }, [fetchMap, refreshToken]);

  const handleRun = async () => {
    if (running) return;
    setRunning(true);
    setRunError(null);
    try {
      const response = await agentApi.runSimulation({
        crisis: scenario,
        coordinated,
      });
      setResult(response);
      onConnectionChange('connected');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.detail
          : 'Failed to run simulation via POST /agents/run.';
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
  };

  const resolveAgentCard = (id: AgentId) => {
    if (running) {
      return {
        status: 'DECIDING' as AgentStatus,
        message: 'Evaluating crisis conditions and submitting proposal…',
        proposal: undefined,
      };
    }
    if (runError && !result) {
      return {
        status: 'ERROR' as AgentStatus,
        message: 'Unable to retrieve decision from the Python simulation.',
        proposal: undefined,
      };
    }
    const found = result?.agents.find((a) => a.id === id);
    if (!found) {
      return {
        status: 'READY' as AgentStatus,
        message: DEFAULT_AGENT_COPY[id],
        proposal: undefined,
      };
    }
    const normalizedStatus: AgentStatus =
      found.status === 'DONE' || found.status === 'ERROR' || found.status === 'DECIDING'
        ? found.status
        : 'DONE';
    return {
      status: normalizedStatus,
      message: found.message,
      proposal: found.proposal || undefined,
    };
  };

  const kpis = [
    {
      label: 'Estimated Arrival',
      value: result ? `${result.arrival_minutes} min` : '—',
      hint: result ? (result.coordinated ? 'Coordinated run' : 'Independent run') : 'Awaiting run',
      icon: Clock,
      color: 'text-emerald-300',
    },
    {
      label: 'Backup Power Target',
      value: result ? (result.backup_target === 'none' ? 'Not needed' : result.backup_target) : '—',
      hint: result ? 'Allocated by simulation' : '1 mobile unit ready',
      icon: Zap,
      color: 'text-amber-300',
    },
    {
      label: 'Destination Hospital',
      value: result ? result.destination.hospital : '—',
      hint: result ? `Junction ${result.destination.junction}` : 'North / South available',
      icon: Hospital,
      color: 'text-sky-300',
    },
    {
      label: 'Route Segments',
      value: result ? `${result.route.roads.length} roads` : '—',
      hint: result ? result.route.nodes.join(' → ') : 'Calculated on run',
      icon: Route,
      color: 'text-cyan-300',
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="space-y-6"
    >
      {/* Errors */}
      {mapError && (
        <ErrorBanner
          title="Could not reach GET /agents/map"
          message={mapError}
          onRetry={() => void fetchMap()}
        />
      )}
      {runError && (
        <ErrorBanner
          title="Simulation request failed (POST /agents/run)"
          message={runError}
          onRetry={() => void handleRun()}
          retryLabel="Retry run"
        />
      )}

      {/* KPI Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="glass-panel rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-400">{item.label}</p>
                <Icon className={cn('h-4 w-4', item.color)} />
              </div>
              <p className="mt-2 truncate text-xl font-bold tracking-tight text-white">
                {item.value}
              </p>
              <p className="mt-1 truncate font-mono text-[11px] text-slate-500">
                {item.hint}
              </p>
            </div>
          );
        })}
      </section>

      {/* Main Split: Map + Controls */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* City Map */}
        <div className="glass-panel rounded-2xl p-5 xl:col-span-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">
                City Operations Map
              </h2>
              <p className="text-xs text-slate-400">
                Live geometry loaded from <code className="font-mono text-cyan-300">GET /agents/map</code>
              </p>
            </div>
            {result && (
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold',
                  result.coordinated
                    ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                    : 'border-amber-500/30 bg-amber-500/15 text-amber-300',
                )}
              >
                <ShieldCheck className="h-3 w-3" />
                {result.coordinated ? 'COORDINATED' : 'INDEPENDENT'}
              </span>
            )}
          </div>

          {mapLoading && !cityMap ? (
            <LoadingState
              label="Loading 9-junction city map…"
              sublabel="Requesting GET /agents/map from FastAPI backend"
            />
          ) : cityMap ? (
            <SimMapPreview map={cityMap} scenario={scenario} result={result} />
          ) : (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-700 py-14 text-center">
              <MapPin className="h-7 w-7 text-slate-500" />
              <p className="mt-2 text-sm text-slate-300">Map unavailable</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Confirm the FastAPI server is running on port 8000 and retry.
              </p>
            </div>
          )}
        </div>

        {/* Simulation Control Rail */}
        <div className="glass-panel flex flex-col justify-between rounded-2xl p-5 xl:col-span-4">
          <div className="space-y-5">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Crisis Controls
              </h2>
              <p className="text-xs text-slate-400">
                Execute <code className="font-mono text-cyan-300">POST /agents/run</code>
              </p>
            </div>

            {/* Scenario selector */}
            <div className="space-y-2">
              <label
                htmlFor="scenario-select"
                className="block text-xs font-medium text-slate-300"
              >
                Scenario preset
              </label>
              <div className="space-y-2" id="scenario-select">
                {SCENARIO_OPTIONS.map((opt) => {
                  const selected = scenario === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setScenario(opt.value)}
                      className={cn(
                        'w-full rounded-xl border px-3.5 py-2.5 text-left transition',
                        selected
                          ? 'border-emerald-500/40 bg-emerald-500/12 text-white'
                          : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700 hover:bg-slate-800/50',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">{opt.label}</span>
                        <span className="font-mono text-[10px] text-slate-500">
                          {opt.value}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Coordination toggle */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
              <div>
                <p className="text-xs font-semibold text-white">
                  Coordinator Mode
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {coordinated
                    ? 'Agents negotiate via CityCoordinator'
                    : 'Agents act independently (no arbitration)'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={coordinated}
                onClick={() => setCoordinated((prev) => !prev)}
                className={cn(
                  'relative h-6 w-11 shrink-0 rounded-full transition-colors',
                  coordinated ? 'bg-emerald-500' : 'bg-slate-700',
                )}
              >
                <span
                  className={cn(
                    'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform',
                    coordinated ? 'left-[22px]' : 'left-0.5',
                  )}
                />
              </button>
            </div>
          </div>

          {/* Action buttons */}
          <div className="mt-6 flex gap-2.5">
            <button
              type="button"
              onClick={() => void handleRun()}
              disabled={running || !cityMap}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-[0_0_24px_-6px_rgba(16,185,129,0.75)] transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="h-4 w-4 fill-current" />
              {running ? 'Running…' : 'Run Simulation'}
            </button>
            <button
              type="button"
              onClick={handleReset}
              title="Reset scenario selection"
              className="inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-slate-300 transition hover:border-slate-600 hover:text-white"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Bottom Split: 4 Agents + Event Timeline */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Autonomous City Agents
            </h2>
            <span className="font-mono text-[11px] text-slate-500">
              {result ? `Scenario: ${result.crisis}` : '4 registered agents'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {AGENT_ORDER.map((id) => {
              const card = resolveAgentCard(id);
              return (
                <AgentCard
                  key={id}
                  id={id}
                  status={card.status}
                  message={card.message}
                  proposal={card.proposal}
                />
              );
            })}
          </div>
        </div>

        {/* Event Log */}
        <div className="glass-panel flex flex-col rounded-2xl p-5 xl:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Decision Timeline
              </h2>
              <p className="text-xs text-slate-400">
                Chronological <code className="font-mono text-cyan-300">events[]</code> from backend
              </p>
            </div>
            {result && (
              <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                {result.events.length} events
              </span>
            )}
          </div>

          {result ? (
            <div className="flex-1 space-y-3">
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/8 px-3.5 py-2.5 text-xs text-emerald-100">
                {result.summary}
              </div>
              <ol className="space-y-2.5">
                {[...result.events]
                  .sort((a, b) => a.time - b.time)
                  .map((ev, idx) => (
                    <li
                      key={`${ev.time}-${idx}`}
                      className="flex items-start gap-3 text-xs"
                    >
                      <span className="mt-0.5 w-12 shrink-0 rounded bg-slate-800/90 px-1.5 py-0.5 text-center font-mono text-[10px] text-cyan-300">
                        T+{String(ev.time).padStart(2, '0')}s
                      </span>
                      <span className="leading-relaxed text-slate-300">
                        {ev.message}
                      </span>
                    </li>
                  ))}
              </ol>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 py-10 text-center">
              <p className="text-xs font-medium text-slate-400">
                No simulation executed yet
              </p>
              <p className="mt-1 max-w-xs text-[11px] text-slate-500">
                Choose a crisis scenario and run the simulation to inspect real
                agent decisions and timestamps.
              </p>
            </div>
          )}
        </div>
      </section>
    </motion.div>
  );
}
