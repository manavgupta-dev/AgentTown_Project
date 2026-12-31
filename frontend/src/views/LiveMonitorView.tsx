import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  Car,
  RotateCcw,
  Route,
  Zap,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ApiError, legacyCityApi } from '../api/client';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { LoadingState } from '../components/ui/LoadingState';
import { cn } from '../utils/cn';
import type { ConnectionState, LegacyWebSocketPayload } from '../types/city';

interface LiveMonitorViewProps {
  wsData: LegacyWebSocketPayload | null;
  wsStatus: ConnectionState;
  wsError: string | null;
  lastUpdated: Date | null;
  onReconnect: () => void;
}

/**
 * Dedicated view for the legacy 4-junction mutable city API and WS /ws.
 * Completely isolated from the 9-junction /agents/* model.
 */
export function LiveMonitorView({
  wsData,
  wsStatus,
  wsError,
  lastUpdated,
  onReconnect,
}: LiveMonitorViewProps) {
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const runAction = async (key: string, fn: () => Promise<unknown>) => {
    setBusyKey(key);
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.detail : 'Failed to update legacy city state.',
      );
    } finally {
      setBusyKey(null);
    }
  };

  if (!wsData) {
    return (
      <div className="space-y-4">
        {wsError && (
          <ErrorBanner
            title="WebSocket stream unavailable (WS /ws)"
            message={wsError}
            onRetry={onReconnect}
            retryLabel="Reconnect"
          />
        )}
        <LoadingState
          label={
            wsStatus === 'connecting'
              ? 'Connecting to live WS /ws stream…'
              : 'Waiting for legacy 4-junction telemetry…'
          }
          sublabel="Server pushes city state every 2 seconds"
        />
      </div>
    );
  }

  const roadIds = Object.keys(wsData.roads);
  const junctionIds = Object.keys(wsData.electricity);
  const closedSet = new Set(wsData.closed_roads);
  const shortages = junctionIds.filter((j) => wsData.electricity[j] < 50);

  const trafficChartData = roadIds.map((id) => ({
    road: id,
    cars: wsData.traffic[id] ?? 0,
    closed: closedSet.has(id),
  }));

  const powerChartData = junctionIds.map((id) => ({
    junction: id,
    level: wsData.electricity[id] ?? 0,
  }));

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="space-y-6"
    >
      {/* Model Notice & Error */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/20 bg-amber-500/8 px-4 py-2.5 text-xs text-amber-200">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>
            Viewing the separate <strong>4-junction legacy city model</strong>{' '}
            (<code className="font-mono">WS /ws</code>). Changes here do not affect the
            9-junction AI Crisis Simulator.
          </span>
        </div>
        <span className="font-mono text-[10px] text-amber-300/80">
          Last packet: {lastUpdated ? lastUpdated.toLocaleTimeString() : '—'}
        </span>
      </div>

      {(wsError || actionError) && (
        <ErrorBanner
          title={actionError ? 'Control action failed' : 'WebSocket error'}
          message={actionError ?? wsError ?? 'Unknown error'}
          onRetry={onReconnect}
          retryLabel="Reconnect"
        />
      )}

      {/* KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-400">Active Route</p>
            <Route className="h-4 w-4 text-emerald-300" />
          </div>
          <p className="mt-2 truncate font-mono text-lg font-bold text-white">
            {wsData.route ? wsData.route.join(' → ') : 'Blocked'}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            A1 → City Hospital ({wsData.hospitals['City Hospital'] ?? 'B2'})
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-400">Closed Roads</p>
            <Car className="h-4 w-4 text-cyan-300" />
          </div>
          <p className="mt-2 text-xl font-bold text-white">
            {wsData.closed_roads.length} / {roadIds.length}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500">
            {wsData.closed_roads.length > 0
              ? wsData.closed_roads.join(', ')
              : 'All roads open'}
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-400">Power Shortages</p>
            <Zap className="h-4 w-4 text-amber-300" />
          </div>
          <p className="mt-2 text-xl font-bold text-white">
            {shortages.length} / {junctionIds.length}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500">
            {shortages.length > 0 ? `Low: ${shortages.join(', ')}` : 'All ≥ 50%'}
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-400">Logged Decisions</p>
            <Activity className="h-4 w-4 text-violet-300" />
          </div>
          <p className="mt-2 text-xl font-bold text-white">
            {wsData.decisions.length}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Last 5 accepted via POST /decision
          </p>
        </div>
      </section>

      {/* Live Recharts Telemetry */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="glass-panel rounded-2xl p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Road Traffic Density (cars)
              </h2>
              <p className="text-xs text-slate-400">Live from WS /ws</p>
            </div>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trafficChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="road" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#94a3b8" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="cars" radius={[6, 6, 0, 0]}>
                  {trafficChartData.map((entry) => (
                    <Cell
                      key={entry.road}
                      fill={entry.closed ? '#fb7185' : entry.cars >= 50 ? '#fbbf24' : '#38bdf8'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Junction Electricity Level (%)
              </h2>
              <p className="text-xs text-slate-400">
                Threshold &lt; 50% triggers shortage
              </p>
            </div>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={powerChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="junction" stroke="#94a3b8" fontSize={12} />
                <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="level" radius={[6, 6, 0, 0]}>
                  {powerChartData.map((entry) => (
                    <Cell
                      key={entry.junction}
                      fill={entry.level < 50 ? '#fb7185' : '#34d399'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Road & Power Quick Controls */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="glass-panel rounded-2xl p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Road Controls (R1–R4)
              </h2>
              <p className="text-xs text-slate-400">
                Calls <code className="font-mono text-cyan-300">/close/&#123;road&#125;</code> &amp;{' '}
                <code className="font-mono text-cyan-300">/open/&#123;road&#125;</code>
              </p>
            </div>
            <button
              type="button"
              disabled={busyKey === 'reset'}
              onClick={() => void runAction('reset', () => legacyCityApi.resetCity())}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:text-white disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Grid
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {roadIds.map((id) => {
              const [start, end] = wsData.roads[id];
              const isClosed = closedSet.has(id);
              return (
                <button
                  key={id}
                  type="button"
                  disabled={busyKey === id}
                  onClick={() =>
                    void runAction(id, () =>
                      isClosed
                        ? legacyCityApi.openRoad(id)
                        : legacyCityApi.closeRoad(id),
                    )
                  }
                  className={cn(
                    'flex items-center justify-between rounded-xl border px-3.5 py-3 text-left transition disabled:opacity-50',
                    isClosed
                      ? 'border-rose-500/35 bg-rose-500/12 text-rose-100'
                      : 'border-slate-800 bg-slate-900/60 text-slate-200 hover:border-slate-700',
                  )}
                >
                  <div>
                    <p className="font-mono text-xs font-semibold">{id}</p>
                    <p className="text-[11px] text-slate-400">
                      {start} ↔ {end} · {wsData.traffic[id] ?? 0} cars
                    </p>
                  </div>
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                      isClosed
                        ? 'bg-rose-500/25 text-rose-200'
                        : 'bg-emerald-500/15 text-emerald-300',
                    )}
                  >
                    {isClosed ? 'CLOSED' : 'OPEN'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-white">
            Accepted Decisions Feed
          </h2>
          <p className="text-xs text-slate-400">
            Recent routes accepted via <code className="font-mono text-cyan-300">POST /decision</code>
          </p>
          <div className="mt-4 space-y-2">
            {wsData.decisions.length > 0 ? (
              wsData.decisions.map((d, i) => (
                <div
                  key={i}
                  className="rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5 font-mono text-xs text-slate-300"
                >
                  {JSON.stringify(d)}
                </div>
              ))
            ) : (
              <div className="rounded-xl border border-dashed border-slate-800 py-8 text-center text-xs text-slate-500">
                No decisions logged yet in the legacy backend.
              </div>
            )}
          </div>
        </div>
      </section>
    </motion.div>
  );
}
