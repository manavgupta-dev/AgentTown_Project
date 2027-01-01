import { Activity } from 'lucide-react';
import { cn } from '../../utils/cn';
import type { CityHealthScore } from '../../types/city';

interface CityHealthScoreCardProps {
  health: CityHealthScore;
}

const GRADE_STYLES: Record<string, string> = {
  Healthy: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
  Strained: 'border-amber-500/35 bg-amber-500/15 text-amber-300',
  Degraded: 'border-orange-500/35 bg-orange-500/15 text-orange-300',
  Critical: 'border-rose-500/35 bg-rose-500/15 text-rose-300',
};

const BAR_COLORS: Record<string, string> = {
  road_accessibility: 'bg-cyan-400',
  power_availability: 'bg-amber-400',
  hospital_readiness: 'bg-sky-400',
  emergency_performance: 'bg-emerald-400',
  unresolved_hazards: 'bg-purple-400',
};

/**
 * Compact deterministic Simulated City Health Index card (0–100).
 * Computed strictly from backend simulation metrics; identical rules for ON/OFF.
 */
export function CityHealthScoreCard({ health }: CityHealthScoreCardProps) {
  const gradeStyle = GRADE_STYLES[health.grade] ?? GRADE_STYLES.Strained;

  return (
    <section
      aria-label="Simulated City Health Index"
      className="glass-panel rounded-2xl px-4 py-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/25">
            <Activity className="h-3.5 w-3.5" />
          </span>
          <div>
            <h2 className="text-xs font-semibold text-white">
              {health.label}{' '}
              <span className="font-normal text-slate-400">(0–100)</span>
            </h2>
            <p className="text-[10.5px] text-slate-400">
              Deterministic index from actual simulation outputs · formula v{health.formula_version}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-xl font-bold tracking-tight text-white">
            {health.score.toFixed(1)}
            <span className="text-xs font-normal text-slate-400">/100</span>
          </span>
          <span
            className={cn(
              'rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide',
              gradeStyle,
            )}
          >
            {health.grade}
          </span>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {health.components.map((comp) => {
          const pct =
            comp.max_score > 0
              ? Math.max(0, Math.min(100, (comp.score / comp.max_score) * 100))
              : 0;
          return (
            <div
              key={comp.id}
              className="rounded-xl border border-slate-800/80 bg-slate-950/55 px-2.5 py-2"
              title={comp.detail}
            >
              <div className="flex items-baseline justify-between gap-1">
                <span className="truncate text-[10px] font-semibold text-slate-300">
                  {comp.label}
                </span>
                <span className="shrink-0 font-mono text-[10px] font-bold text-white">
                  {comp.score.toFixed(1)}/{comp.max_score}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-300',
                    BAR_COLORS[comp.id] ?? 'bg-emerald-400',
                  )}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="mt-1 truncate text-[9.5px] text-slate-400">
                {comp.detail}
              </p>
            </div>
          );
        })}
      </div>

      {health.missing_metrics.length > 0 && (
        <p className="mt-2 text-[10px] text-amber-300">
          Missing metric(s) scored 0: {health.missing_metrics.join(', ')}
        </p>
      )}
    </section>
  );
}
