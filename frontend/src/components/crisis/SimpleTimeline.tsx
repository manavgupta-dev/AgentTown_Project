import { useState } from 'react';
import {
  AlertTriangle,
  Ambulance,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  Hospital,
  PackageCheck,
  Recycle,
  Route,
  TrafficCone,
  Users,
  Zap,
} from 'lucide-react';
import { cn } from '../../utils/cn';
import { formatBackupTarget } from '../../utils/formatters';
import type { ParsedSimulationEvent } from '../../utils/simulationEvents';
import type { AgentRunResponse } from '../../types/city';
import type { MissionPhase } from './SimMapPreview';

interface SimpleTimelineProps {
  events: ParsedSimulationEvent[];
  summary?: string;
  result?: AgentRunResponse | null;
  missionPhase?: MissionPhase;
  /** Simple Mode shows 5 compact mission stages with a "View Full Timeline" toggle. */
  compact?: boolean;
}

interface TimelineMeta {
  heading: string;
  icon: typeof Eye;
  iconColor: string;
}

function classifyEvent(message: string): TimelineMeta {
  const lower = message.toLowerCase();
  if (lower.includes('medical emergency reported')) {
    return {
      heading: 'Medical Emergency Reported',
      icon: AlertTriangle,
      iconColor: 'text-rose-300 bg-rose-500/15 border-rose-500/25',
    };
  }
  if (lower.includes('ambulance dispatched')) {
    return {
      heading: 'Ambulance Dispatched',
      icon: Route,
      iconColor: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/25',
    };
  }
  if (lower.includes('request the single mobile backup') || lower.includes('without coordination')) {
    return {
      heading: 'Backup Power Request',
      icon: AlertTriangle,
      iconColor: 'text-amber-300 bg-amber-500/15 border-amber-500/25',
    };
  }
  if (lower.includes('coordinator allocates backup power')) {
    return {
      heading: 'Hospital & Grid Power Decision',
      icon: Zap,
      iconColor: 'text-amber-300 bg-amber-500/15 border-amber-500/25',
    };
  }
  if (lower.includes('detects') && lower.includes('closed')) {
    return {
      heading: 'Road Closure Detected',
      icon: TrafficCone,
      iconColor: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/25',
    };
  }
  if (lower.includes('safe route calculated')) {
    return {
      heading: 'Safe Route Calculated',
      icon: Route,
      iconColor: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/25',
    };
  }
  if (lower.includes('waste clears') || lower.includes('waste truck remained')) {
    return {
      heading: lower.includes('remained') ? 'Waste Truck Delay' : 'Waste Corridor Cleared',
      icon: Recycle,
      iconColor: lower.includes('remained')
        ? 'text-rose-300 bg-rose-500/15 border-rose-500/25'
        : 'text-emerald-300 bg-emerald-500/15 border-emerald-500/25',
    };
  }
  if (lower.includes('patient reached')) {
    return {
      heading: 'Patient Reached',
      icon: Ambulance,
      iconColor: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/25',
    };
  }
  if (lower.includes('patient picked up')) {
    return {
      heading: 'Patient Picked Up',
      icon: PackageCheck,
      iconColor: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/25',
    };
  }
  if (lower.includes('patient arrived at')) {
    return {
      heading: 'Patient Arrived at Hospital',
      icon: Hospital,
      iconColor: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/25',
    };
  }
  return {
    heading: 'City Update',
    icon: Eye,
    iconColor: 'text-slate-300 bg-slate-800 border-slate-700',
  };
}

type StageState = 'done' | 'active' | 'planned';

function buildFiveStages(
  result: AgentRunResponse,
  phase: MissionPhase,
): Array<{
  title: string;
  detail: string;
  simTime: string;
  state: StageState;
  icon: typeof Eye;
  iconColor: string;
}> {
  const rank: Record<MissionPhase, number> = {
    idle: 0,
    dispatched: 1,
    to_patient: 2,
    pickup: 3,
    to_hospital: 4,
    entering_hospital: 4,
    arrived: 5,
  };
  const r = rank[phase];

  const backupText =
    result.backup_target === 'none'
      ? 'No backup power needed.'
      : `Backup power: ${formatBackupTarget(result.backup_target)}.`;
  const wasteText =
    (result.waste_delay_minutes ?? 0) > 0
      ? ` Waste delay: +${result.waste_delay_minutes} min.`
      : result.coordinated
        ? ' Corridor cleared.'
        : '';

  const stage2Title = result.coordinated
    ? 'Agents Respond and Coordinate'
    : 'Agents Respond Independently';

  return [
    {
      title: '1. Emergency Reported',
      detail: `${result.emergency?.label ?? 'Patient location'} medical emergency received.`,
      simTime: 'Planned',
      state: r >= 1 ? 'done' : 'planned',
      icon: AlertTriangle,
      iconColor: 'text-rose-300 bg-rose-500/15 border-rose-500/25',
    },
    {
      title: `2. ${stage2Title}`,
      detail: `${backupText}${wasteText}`,
      simTime: result.closed_roads.length > 0 ? `Avoided ${result.closed_roads.join(', ')}` : 'Routes ready',
      state: r >= 2 ? 'done' : r === 1 ? 'active' : 'planned',
      icon: Users,
      iconColor: result.coordinated
        ? 'text-cyan-300 bg-cyan-500/15 border-cyan-500/25'
        : 'text-amber-300 bg-amber-500/15 border-amber-500/25',
    },
    {
      title: '3. Ambulance Reaches Patient',
      detail: `Patient response travel to ${result.emergency?.label ?? 'patient location'}.`,
      simTime: `${result.response_minutes ?? 0} min`,
      state: r >= 3 ? 'done' : r === 2 ? 'active' : 'planned',
      icon: Ambulance,
      iconColor: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/25',
    },
    {
      title: '4. Patient Picked Up',
      detail: 'Stabilized and loaded for hospital transport.',
      simTime: `+${result.pickup_minutes ?? 0} min`,
      state: r >= 4 ? 'done' : r === 3 ? 'active' : 'planned',
      icon: PackageCheck,
      iconColor: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/25',
    },
    {
      title: '5. Patient Arrives at Hospital',
      detail:
        result.mission_status === 'failed'
          ? `Mission failed: ${result.failure_reason ?? 'No valid route.'}`
          : `Transport to ${result.destination?.hospital ?? 'hospital'} (${result.transport_minutes ?? 0} min leg).`,
      simTime:
        result.mission_status === 'failed'
          ? 'Failed'
          : `${result.arrival_minutes ?? 0} min total`,
      state: r >= 5 ? 'done' : r === 4 ? 'active' : 'planned',
      icon: Hospital,
      iconColor:
        result.mission_status === 'failed'
          ? 'text-rose-300 bg-rose-500/15 border-rose-500/25'
          : 'text-emerald-300 bg-emerald-500/15 border-emerald-500/25',
    },
  ];
}

export function SimpleTimeline({
  events,
  summary,
  result = null,
  missionPhase = 'idle',
  compact = false,
}: SimpleTimelineProps) {
  const [showFull, setShowFull] = useState(false);

  if (events.length === 0) {
    return (
      <div className="glass-panel rounded-xl px-4 py-5 text-center">
        <p className="text-xs font-semibold text-slate-200">
          Mission Timeline
        </p>
        <p className="mt-1 text-[11px] text-slate-400">
          Choose an emergency location and scenario, then click{' '}
          <strong className="text-emerald-300">Start Simulation</strong>.
        </p>
      </div>
    );
  }

  const useFiveStageView = compact && !showFull && result !== null;
  const stages = useFiveStageView ? buildFiveStages(result, missionPhase) : [];

  return (
    <div className="glass-panel flex flex-col rounded-xl p-4">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">
            {useFiveStageView ? 'Mission Stages' : 'Simulation Timeline'}
          </h2>
          <p className="text-[11px] text-slate-400">
            {useFiveStageView
              ? 'Simulated mission minutes (separate from animation speed)'
              : 'Detailed backend events in chronological order'}
          </p>
        </div>
        {compact && (
          <button
            type="button"
            onClick={() => setShowFull((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-cyan-300 transition hover:bg-slate-800 hover:text-cyan-200"
          >
            {showFull ? (
              <>
                5-Stage Summary
                <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                View Full Timeline
                <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        )}
      </div>

      {useFiveStageView ? (
        <ol className="max-h-[268px] space-y-2 overflow-y-auto pr-1">
          {stages.map((st) => {
            const Icon = st.icon;
            return (
              <li
                key={st.title}
                className={cn(
                  'flex items-start gap-2.5 rounded-lg border px-2.5 py-2 transition-colors',
                  st.state === 'active'
                    ? 'border-cyan-400/45 bg-cyan-500/10'
                    : st.state === 'done'
                      ? 'border-slate-800/80 bg-slate-950/60'
                      : 'border-slate-800/60 bg-slate-950/35 opacity-75',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border',
                    st.iconColor,
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-white">
                      {st.title}
                    </span>
                    <span
                      className={cn(
                        'shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px]',
                        st.state === 'active'
                          ? 'bg-cyan-500/20 text-cyan-200'
                          : 'bg-slate-800/90 text-slate-300',
                      )}
                    >
                      {st.state === 'active' ? 'In Progress' : st.simTime}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-400">
                    {st.detail}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <div className={cn(compact && 'max-h-[290px] overflow-y-auto pr-1')}>
          {summary && (
            <div className="mb-3 flex items-start gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>{summary}</span>
            </div>
          )}

          <ol className="relative space-y-3">
            {events.map((ev, idx) => {
              const meta = classifyEvent(ev.message);
              const Icon = meta.icon;
              const isLast = idx === events.length - 1;
              return (
                <li key={`${ev.time}-${ev.index}`} className="relative flex gap-3">
                  {!isLast && (
                    <span
                      aria-hidden="true"
                      className="absolute left-[13px] top-7 bottom-[-12px] w-px bg-slate-800"
                    />
                  )}
                  <div
                    className={cn(
                      'relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border',
                      meta.iconColor,
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-white">
                        {meta.heading}
                      </span>
                      <span className="rounded bg-slate-800/80 px-1.5 py-0.5 font-mono text-[9.5px] text-cyan-300">
                        Event {ev.time}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-300">
                      {ev.message}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
