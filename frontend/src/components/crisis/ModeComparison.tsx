import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Clock,
  Hospital,
  Scale,
  Zap,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { cn } from '../../utils/cn';
import { formatBackupTarget } from '../../utils/formatters';
import type { AgentRunResponse, CrisisScenario } from '../../types/city';

export interface ComparisonPair {
  profileLabel?: string;
  scenario: CrisisScenario;
  scenarioLabel: string;
  emergencyLabel?: string;
  independent: AgentRunResponse;
  coordinated: AgentRunResponse;
}

interface ModeComparisonProps {
  comparison: ComparisonPair;
  onDismiss?: () => void;
}

function isValidEta(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function buildSummary(
  independent: AgentRunResponse,
  coordinated: AgentRunResponse,
  timeSaved: number | null,
): string {
  if (
    independent.mission_status === 'failed' ||
    coordinated.mission_status === 'failed'
  ) {
    return 'One or both modes could not complete the emergency mission under current crisis restrictions.';
  }
  const sameHospital =
    independent.destination?.hospital === coordinated.destination?.hospital;
  const backupClause =
    coordinated.backup_target !== 'none' &&
    coordinated.backup_target !== independent.backup_target
      ? ` and allocated backup power to ${formatBackupTarget(coordinated.backup_target)}`
      : '';
  const diversionClause = !sameHospital
    ? ` (routing to ${coordinated.destination?.hospital ?? '—'} instead of ${independent.destination?.hospital ?? '—'})`
    : '';

  if (timeSaved === null) {
    return 'Comparison completed, but one or both mission times from the backend were unavailable.';
  }
  if (timeSaved > 0) {
    return `Agent teamwork reduced total simulated mission time by ${timeSaved} ${timeSaved === 1 ? 'minute' : 'minutes'}${backupClause}${diversionClause}.`;
  }
  if (timeSaved === 0) {
    return `Both modes produced the same total simulated mission time (${coordinated.arrival_minutes} min) for this scenario${backupClause}${diversionClause}.`;
  }
  const slower = Math.abs(timeSaved);
  return `In this simulated run, teamwork mode had a ${slower}-${slower === 1 ? 'minute' : 'minutes'} longer mission time than independent mode${backupClause}${diversionClause}.`;
}

/**
 * Compact, beginner-friendly comparison of Independent vs. Coordinated runs
 * using actual POST /agents/run responses. Never assumes coordination wins.
 */
export function ModeComparison({ comparison, onDismiss }: ModeComparisonProps) {
  const { scenarioLabel, independent, coordinated } = comparison;

  const indEta = isValidEta(independent.arrival_minutes)
    ? independent.arrival_minutes
    : null;
  const coordEta = isValidEta(coordinated.arrival_minutes)
    ? coordinated.arrival_minutes
    : null;

  const timeSaved =
    indEta !== null && coordEta !== null ? indEta - coordEta : null;

  const pctReduction =
    timeSaved !== null && indEta !== null && indEta > 0
      ? (timeSaved / indEta) * 100
      : null;

  const improved = timeSaved !== null && timeSaved > 0;
  const worse = timeSaved !== null && timeSaved < 0;
  const same = timeSaved !== null && timeSaved === 0;

  const chartData = [
    {
      mode: 'Without teamwork',
      minutes: indEta ?? 0,
      fill: '#64748b',
      label: indEta !== null ? `${indEta} min` : '—',
    },
    {
      mode: 'With teamwork',
      minutes: coordEta ?? 0,
      fill: '#10b981',
      label: coordEta !== null ? `${coordEta} min` : '—',
    },
  ];

  const maxEta = Math.max(indEta ?? 0, coordEta ?? 0, 10);
  const summary = buildSummary(independent, coordinated, timeSaved);

  const coordHealth = coordinated.health_score?.score ?? null;
  const indHealth = independent.health_score?.score ?? null;
  const healthDelta =
    coordHealth !== null && indHealth !== null
      ? Number((coordHealth - indHealth).toFixed(1))
      : null;

  const formatBackup = formatBackupTarget;

  return (
    <section
      aria-label="Comparison of Coordinator OFF vs ON"
      className="glass-panel rounded-2xl p-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300">
            <Scale className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">
              Mode Comparison — {comparison.profileLabel ? `${comparison.profileLabel} · ` : ''}{scenarioLabel}
              {comparison.emergencyLabel ? ` · ${comparison.emergencyLabel}` : ''}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Same scenario run twice: without teamwork vs. with teamwork
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {timeSaved !== null && (
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold',
                improved && 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
                same && 'border-slate-600/70 bg-slate-800 text-slate-200',
                worse && 'border-rose-500/35 bg-rose-500/15 text-rose-300',
              )}
            >
              {improved && <ArrowDownRight className="h-3.5 w-3.5" />}
              {same && <ArrowRight className="h-3.5 w-3.5" />}
              {worse && <ArrowUpRight className="h-3.5 w-3.5" />}
              {improved && `${timeSaved} min faster`}
              {same && 'Same response time'}
              {worse && `${Math.abs(timeSaved)} min slower`}
            </span>
          )}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-lg border border-slate-700/80 px-2.5 py-1 text-[11px] text-slate-400 transition hover:border-slate-600 hover:text-white"
            >
              Close
            </button>
          )}
        </div>
      </div>

      {/* Human-readable dynamic summary */}
      <p className="mt-3.5 rounded-xl border border-slate-800/80 bg-slate-950/60 px-4 py-2.5 text-xs leading-relaxed text-slate-200">
        {summary}
      </p>

      {/* Simulated City Health Index ON vs OFF strip */}
      {indHealth !== null && coordHealth !== null && healthDelta !== null && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-950/50 px-3.5 py-2 text-xs">
          <span className="font-semibold text-slate-300">
            Simulated City Health Index (0–100)
          </span>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
            <span className="text-slate-400">
              OFF: <strong className="text-slate-200">{indHealth.toFixed(1)}</strong>
            </span>
            <span className="text-emerald-300">
              ON: <strong>{coordHealth.toFixed(1)}</strong>
            </span>
            <span
              className={cn(
                'rounded-full border px-2 py-0.5 text-[10px] font-bold',
                healthDelta > 0
                  ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                  : healthDelta < 0
                    ? 'border-rose-500/35 bg-rose-500/15 text-rose-300'
                    : 'border-slate-700 bg-slate-800 text-slate-300',
              )}
            >
              {healthDelta > 0 ? `+${healthDelta.toFixed(1)}` : healthDelta.toFixed(1)} pts
            </span>
          </div>
        </div>
      )}

      {/* Main Split: Compact Horizontal Bar Chart + Side-by-Side Metrics */}
      <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Horizontal Bar Chart (only chart in Simple Mode) */}
        <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-4 lg:col-span-5">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-200">
              Ambulance Arrival Time
            </p>
            <span className="text-[10px] text-slate-500">Lower is better</span>
          </div>
          <div className="h-32 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 6, right: 56, left: 4, bottom: 6 }}
              >
                <XAxis
                  type="number"
                  domain={[0, Math.ceil(maxEta * 1.15)]}
                  hide
                />
                <YAxis
                  type="category"
                  dataKey="mode"
                  width={118}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#cbd5e1', fontSize: 11, fontWeight: 500 }}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(148,163,184,0.06)' }}
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                  }}
                  formatter={(value: number) => [`${value} min`, 'Arrival Time']}
                />
                <Bar dataKey="minutes" barSize={22} radius={[0, 8, 8, 0]}>
                  {chartData.map((entry) => (
                    <Cell key={entry.mode} fill={entry.fill} />
                  ))}
                  <LabelList
                    dataKey="label"
                    position="right"
                    fill="#e2e8f0"
                    fontSize={12}
                    fontWeight={700}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Time Saved & % Reduction Strip */}
          <div className="mt-2 grid grid-cols-2 gap-2 border-t border-slate-800/80 pt-3">
            <div>
              <p className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                Time Difference
              </p>
              <p
                className={cn(
                  'mt-0.5 text-sm font-bold',
                  improved && 'text-emerald-300',
                  same && 'text-slate-200',
                  worse && 'text-rose-300',
                )}
              >
                {timeSaved === null
                  ? '—'
                  : same
                    ? '0 min (same)'
                    : improved
                      ? `${timeSaved} min saved`
                      : `+${Math.abs(timeSaved)} min slower`}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                % Reduction
              </p>
              <p
                className={cn(
                  'mt-0.5 text-sm font-bold',
                  improved && 'text-emerald-300',
                  same && 'text-slate-200',
                  worse && 'text-rose-300',
                )}
              >
                {pctReduction === null
                  ? '—'
                  : same
                    ? '0%'
                    : improved
                      ? `${pctReduction.toFixed(1)}%`
                      : `${pctReduction.toFixed(1)}%`}
              </p>
            </div>
          </div>
        </div>

        {/* Side-by-Side Comparison Cards */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-7">
          {/* Independent (OFF) */}
          <div className="rounded-xl border border-slate-700/70 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200">
                Without teamwork
              </span>
              <span className="rounded-full border border-slate-600/70 bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                OFF
              </span>
            </div>
            <div className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-slate-400">
                  <Clock className="h-3.5 w-3.5" />
                  Patient response
                </span>
                <span className="font-mono font-semibold text-slate-200">
                  {independent.response_minutes != null ? `${independent.response_minutes} min` : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-slate-400">
                  <Clock className="h-3.5 w-3.5" />
                  Total mission time
                </span>
                <span className="font-mono font-bold text-white">
                  {independent.mission_status === 'failed' ? 'Failed' : indEta !== null ? `${indEta} min` : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-slate-400">
                  <Hospital className="h-3.5 w-3.5" />
                  Hospital
                </span>
                <span className="truncate font-medium text-slate-200">
                  {independent.destination?.hospital ?? 'Unavailable'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-slate-400">
                  <Zap className="h-3.5 w-3.5" />
                  Backup power
                </span>
                <span className="truncate font-medium text-slate-200">
                  {formatBackup(independent.backup_target)}
                </span>
              </div>
              <div className="border-t border-slate-800/80 pt-2 text-[11px] text-slate-400">
                Route: <span className="font-mono text-slate-300">{independent.route.roads.join(' → ')}</span>
              </div>
            </div>
          </div>

          {/* Coordinated (ON) */}
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/8 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">
                With teamwork
              </span>
              <span className="rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                ON
              </span>
            </div>
            <div className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <Clock className="h-3.5 w-3.5 text-cyan-300" />
                  Patient response
                </span>
                <span className="font-mono font-semibold text-emerald-100">
                  {coordinated.response_minutes != null ? `${coordinated.response_minutes} min` : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <Clock className="h-3.5 w-3.5 text-emerald-300" />
                  Total mission time
                </span>
                <span className="font-mono font-bold text-emerald-200">
                  {coordinated.mission_status === 'failed' ? 'Failed' : coordEta !== null ? `${coordEta} min` : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <Hospital className="h-3.5 w-3.5 text-sky-300" />
                  Hospital
                </span>
                <span className="truncate font-medium text-white">
                  {coordinated.destination?.hospital ?? 'Unavailable'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <Zap className="h-3.5 w-3.5 text-amber-300" />
                  Backup power
                </span>
                <span className="truncate font-medium text-white">
                  {formatBackup(coordinated.backup_target)}
                </span>
              </div>
              <div className="border-t border-emerald-500/20 pt-2 text-[11px] text-emerald-100/80">
                Route: <span className="font-mono text-emerald-200">{coordinated.route.roads.join(' → ')}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
