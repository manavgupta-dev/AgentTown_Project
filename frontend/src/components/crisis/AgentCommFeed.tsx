import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Filter,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { cn } from '../../utils/cn';
import {
  ACTOR_META,
  type CityActorId,
  type ParsedSimulationEvent,
} from '../../utils/simulationEvents';
import type { AgentRunResponse } from '../../types/city';

interface AgentCommFeedProps {
  result: AgentRunResponse | null;
  events: ParsedSimulationEvent[];
  activeIndex: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onReplay: () => void;
  onSelectStep: (idx: number) => void;
  selectedActor: CityActorId | 'all';
  onSelectActor: (actor: CityActorId | 'all') => void;
}

const FILTER_OPTIONS: Array<{ id: CityActorId | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'coordinator', label: 'Coordinator' },
  { id: 'emergency', label: 'Emergency' },
  { id: 'electricity', label: 'Electricity' },
  { id: 'traffic', label: 'Traffic' },
  { id: 'waste', label: 'Waste' },
  { id: 'hospital', label: 'Hospital' },
  { id: 'fire', label: 'Fire' },
  { id: 'weather', label: 'Weather' },
  { id: 'infrastructure', label: 'Infra' },
];

const TONE_STYLES: Record<ParsedSimulationEvent['tone'], string> = {
  info: 'border-slate-800 bg-slate-900/60',
  conflict: 'border-amber-500/35 bg-amber-500/8',
  decision: 'border-emerald-500/35 bg-emerald-500/8',
  warning: 'border-rose-500/35 bg-rose-500/8',
  route: 'border-cyan-500/35 bg-cyan-500/8',
};

export function AgentCommFeed({
  result,
  events,
  activeIndex,
  isPlaying,
  onTogglePlay,
  onReplay,
  onSelectStep,
  selectedActor,
  onSelectActor,
}: AgentCommFeedProps) {
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  const itemRefs = useRef<Record<number, HTMLLIElement | null>>({});

  const visibleEvents =
    selectedActor === 'all'
      ? events
      : events.filter((e) => e.actors.includes(selectedActor));

  // Auto-scroll active replay event into view smoothly inside the feed container
  useEffect(() => {
    const el = itemRefs.current[activeIndex];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeIndex]);

  const progressPct =
    events.length > 0 ? Math.round(((activeIndex + 1) / events.length) * 100) : 0;

  return (
    <div className="glass-panel flex flex-col rounded-2xl p-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Agent Communication Feed
          </h2>
          <p className="text-xs text-slate-400">
            Simulation replay of sorted backend events · no LLM reasoning claimed
          </p>
        </div>
        {events.length > 0 && (
          <span className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 font-mono text-[10px] text-slate-300">
            Step {activeIndex + 1} / {events.length}
          </span>
        )}
      </div>

      {/* Simulation Replay Toolbar */}
      {events.length > 0 && (
        <div className="mt-3 space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onTogglePlay}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25"
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Play Replay
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onReplay}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:border-slate-600 hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
                Replay
              </button>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
              Simulation Replay
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Agent Filters */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Filter className="mr-0.5 h-3 w-3 text-slate-500" />
        {FILTER_OPTIONS.map((opt) => {
          const active = selectedActor === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onSelectActor(opt.id)}
              className={cn(
                'rounded-full border px-2.5 py-0.5 text-[10px] font-medium transition',
                active
                  ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200',
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Chat-style Chronological Activity List */}
      {!result ? (
        <div className="mt-4 flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 py-10 text-center">
          <p className="text-xs font-medium text-slate-400">
            Waiting for simulation run
          </p>
          <p className="mt-1 max-w-xs text-[11px] text-slate-500">
            Run a crisis scenario above to inspect chronological agent events,
            proposals, and coordination outcomes.
          </p>
        </div>
      ) : (
        <ol className="mt-3 max-h-[340px] flex-1 space-y-2.5 overflow-y-auto pr-1">
          {visibleEvents.length === 0 ? (
            <li className="rounded-xl border border-dashed border-slate-800 py-8 text-center text-xs text-slate-500">
              No events mention this agent in the current run.
            </li>
          ) : (
            visibleEvents.map((ev) => {
              const isCurrent = ev.index === activeIndex;
              const isFuture = ev.index > activeIndex && isPlaying;
              const isExpanded = expandedIdx === ev.index;
              const matchedReports = result.agents.filter((rep) =>
                ev.actors.includes(rep.id),
              );

              return (
                <li
                  key={`${ev.time}-${ev.index}`}
                  ref={(node) => {
                    itemRefs.current[ev.index] = node;
                  }}
                  onClick={() => onSelectStep(ev.index)}
                  className={cn(
                    'cursor-pointer rounded-xl border p-3 transition-all',
                    TONE_STYLES[ev.tone],
                    isCurrent && 'ring-1 ring-cyan-400/60 shadow-[0_0_16px_-6px_rgba(34,211,238,0.5)]',
                    isFuture && 'opacity-45',
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-slate-950/90 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-300">
                        T+{String(ev.time).padStart(2, '0')}s
                      </span>
                      {ev.primaryActor ? (
                        <span
                          className={cn(
                            'rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                            ACTOR_META[ev.primaryActor].badgeBg,
                          )}
                        >
                          {ACTOR_META[ev.primaryActor].shortName}
                        </span>
                      ) : (
                        <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                          System Observation
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedIdx(isExpanded ? null : ev.index);
                      }}
                      className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-slate-400 hover:bg-slate-800 hover:text-white"
                      aria-label={isExpanded ? 'Collapse details' : 'Expand details'}
                    >
                      Details
                      {isExpanded ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                    </button>
                  </div>

                  {/* Directional route line only when backend explicitly provides wording */}
                  {ev.links.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {ev.links.map((lk, i) => (
                        <span
                          key={i}
                          className="rounded bg-slate-950/70 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300"
                        >
                          {ACTOR_META[lk.from].shortName} → {ACTOR_META[lk.to].shortName}: {lk.label}
                        </span>
                      ))}
                    </div>
                  )}

                  <p className="mt-2 text-xs leading-relaxed text-slate-200">
                    {ev.message}
                  </p>

                  {/* Expandable Decision Details */}
                  {isExpanded && (
                    <div className="mt-2.5 space-y-2 border-t border-slate-800/80 pt-2.5 text-[11px]">
                      <p className="text-slate-400">
                        <span className="font-semibold text-slate-300">Coordination mode:</span>{' '}
                        {result.coordinated ? 'Coordinated' : 'Independent'} ·{' '}
                        <span className="font-semibold text-slate-300">Backup target:</span>{' '}
                        {result.backup_target}
                      </p>
                      {ev.links.length === 0 && (
                        <p className="italic text-slate-500">
                          Sender/recipient metadata not provided by backend for this event.
                        </p>
                      )}
                      {matchedReports.map((rep) => (
                        <div
                          key={rep.id}
                          className="rounded-lg border border-slate-800 bg-slate-950/70 p-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-200">
                              {ACTOR_META[rep.id].name}
                            </span>
                            <span className="font-mono text-[9.5px] text-emerald-300">
                              {rep.status}
                            </span>
                          </div>
                          <p className="mt-1 text-slate-300">{rep.message}</p>
                          {rep.proposal && (
                            <p className="mt-1 text-[10px] text-slate-400">
                              Proposal: {rep.proposal}
                            </p>
                          )}
                        </div>
                      ))}
                      {(result.snapshot?.decisions ?? [])
                        .filter((d) => ev.actors.includes(d.source_agent as CityActorId))
                        .slice(0, 2)
                        .map((dec) => {
                          const rejected = dec.alternatives.filter((a) => !a.selected);
                          return (
                            <div
                              key={dec.id}
                              className="rounded-lg border border-cyan-500/20 bg-slate-950/80 p-2"
                            >
                              <p className="font-mono text-[9.5px] text-cyan-300">
                                {dec.source_agent} · {dec.selected_action}
                              </p>
                              <p className="mt-0.5 text-slate-300">{dec.reason}</p>
                              {rejected.length > 0 && (
                                <p className="mt-0.5 text-[10px] text-slate-400">
                                  Rejected: {rejected.map((r) => r.label).join(', ')}
                                </p>
                              )}
                              {dec.outcome && (
                                <p className="mt-0.5 text-[10px] text-emerald-300">
                                  Outcome: {dec.outcome}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      {ev.triggersAmbulance && (
                        <p className="font-mono text-[10px] text-emerald-300">
                          Outcome: {result.route.nodes.join(' → ')} via {result.route.roads.join(', ')} ({result.arrival_minutes} min)
                        </p>
                      )}
                    </div>
                  )}
                </li>
              );
            })
          )}
        </ol>
      )}
    </div>
  );
}
