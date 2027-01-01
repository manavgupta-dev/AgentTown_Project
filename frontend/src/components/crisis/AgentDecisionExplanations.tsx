import { useState } from 'react';
import { ChevronDown, ChevronUp, FileText } from 'lucide-react';
import { cn } from '../../utils/cn';
import { ACTOR_META, type CityActorId } from '../../utils/simulationEvents';
import type { AgentDecisionRecordContract } from '../../types/city';

interface AgentDecisionExplanationsProps {
  decisions: AgentDecisionRecordContract[];
}

/**
 * Compact, collapsible panel inside Advanced Mode displaying structured
 * backend rule-based decision explanations (no fabricated reasoning or LLM claims).
 */
export function AgentDecisionExplanations({
  decisions,
}: AgentDecisionExplanationsProps) {
  const [expanded, setExpanded] = useState(true);

  if (decisions.length === 0) return null;

  return (
    <section className="glass-panel rounded-2xl p-4">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 text-left"
      >
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-cyan-300" />
          <div>
            <h2 className="text-sm font-semibold text-white">
              Agent Decision Explanations
            </h2>
            <p className="text-[11px] text-slate-400">
              {decisions.length} deterministic backend decision record(s) · actual reasons, alternatives, and outcomes
            </p>
          </div>
        </div>
        {expanded ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
        )}
      </button>

      {expanded && (
        <div className="mt-3 grid max-h-[360px] grid-cols-1 gap-2.5 overflow-y-auto pr-1 md:grid-cols-2">
          {decisions.map((dec) => {
            const actorKey = dec.source_agent as CityActorId;
            const meta = ACTOR_META[actorKey];
            const rejected = dec.alternatives.filter((a) => !a.selected);
            return (
              <article
                key={dec.id}
                className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span
                    className={cn(
                      'rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                      meta?.badgeBg ?? 'border-slate-700 bg-slate-800 text-slate-300',
                    )}
                  >
                    {meta?.shortName ?? dec.source_agent}
                  </span>
                  <span className="font-mono text-[9.5px] uppercase tracking-wider text-slate-500">
                    #{dec.sequence} · {dec.decision_type.replace(/_/g, ' ')}
                  </span>
                </div>

                <p className="mt-2 font-medium leading-snug text-slate-100">
                  {dec.summary}
                </p>

                <dl className="mt-2 space-y-1 text-[11px] leading-snug">
                  <div>
                    <dt className="inline font-semibold text-slate-400">Action: </dt>
                    <dd className="inline font-mono text-cyan-200">{dec.selected_action}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-slate-400">Reason: </dt>
                    <dd className="inline text-slate-300">{dec.reason}</dd>
                  </div>
                  {dec.outcome && (
                    <div>
                      <dt className="inline font-semibold text-slate-400">Impact / outcome: </dt>
                      <dd className="inline text-emerald-300">{dec.outcome}</dd>
                    </div>
                  )}
                </dl>

                {rejected.length > 0 && (
                  <div className="mt-2 rounded-lg border border-slate-800 bg-slate-900/60 px-2.5 py-1.5">
                    <p className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">
                      Rejected alternative(s)
                    </p>
                    <ul className="mt-1 space-y-0.5 text-[10.5px] text-slate-400">
                      {rejected.map((alt, i) => (
                        <li key={i}>
                          <span className="font-medium text-slate-300">{alt.label}</span>
                          {alt.total_minutes !== null && (
                            <span className="font-mono text-slate-500"> ({alt.total_minutes}m)</span>
                          )}
                          : {alt.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
