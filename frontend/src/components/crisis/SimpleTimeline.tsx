import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Recycle,
  Route,
  TrafficCone,
  Zap,
} from 'lucide-react';
import { cn } from '../../utils/cn';
import type { ParsedSimulationEvent } from '../../utils/simulationEvents';

interface SimpleTimelineProps {
  events: ParsedSimulationEvent[];
  summary?: string;
}

interface TimelineMeta {
  heading: string;
  icon: typeof Eye;
  dotColor: string;
  iconColor: string;
}

/** Map actual backend event text to clear, first-time-user category headings. */
function classifyEvent(message: string): TimelineMeta {
  const lower = message.toLowerCase();
  if (lower.includes('observe')) {
    return {
      heading: 'Crisis Detected',
      icon: Eye,
      dotColor: 'bg-cyan-400',
      iconColor: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/25',
    };
  }
  if (lower.includes('request the same backup unit') || lower.includes('without coordination')) {
    return {
      heading: 'Competing Requests',
      icon: AlertTriangle,
      dotColor: 'bg-amber-400',
      iconColor: 'text-amber-300 bg-amber-500/15 border-amber-500/25',
    };
  }
  if (lower.includes('detects') && lower.includes('closed')) {
    return {
      heading: 'Traffic Response',
      icon: TrafficCone,
      dotColor: 'bg-cyan-400',
      iconColor: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/25',
    };
  }
  if (lower.includes('coordinator prioritizes') || lower.includes('electricity powers')) {
    return {
      heading: 'Electricity Response',
      icon: Zap,
      dotColor: 'bg-amber-400',
      iconColor: 'text-amber-300 bg-amber-500/15 border-amber-500/25',
    };
  }
  if (lower.includes('waste clears') || lower.includes('waste truck remains')) {
    return {
      heading: lower.includes('remains') ? 'Road Delay' : 'Waste Response',
      icon: Recycle,
      dotColor: lower.includes('remains') ? 'bg-rose-400' : 'bg-emerald-400',
      iconColor: lower.includes('remains')
        ? 'text-rose-300 bg-rose-500/15 border-rose-500/25'
        : 'text-emerald-300 bg-emerald-500/15 border-emerald-500/25',
    };
  }
  if (lower.includes('ambulance routed via')) {
    return {
      heading: 'Emergency Route & Outcome',
      icon: Route,
      dotColor: 'bg-emerald-400',
      iconColor: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/25',
    };
  }
  return {
    heading: 'City Update',
    icon: CheckCircle2,
    dotColor: 'bg-slate-400',
    iconColor: 'text-slate-300 bg-slate-800 border-slate-700',
  };
}

/**
 * Clean, plain-English chronological timeline for Simple Mode.
 * Displays ONLY sorted events and timestamps returned by the backend.
 */
export function SimpleTimeline({ events, summary }: SimpleTimelineProps) {
  if (events.length === 0) {
    return (
      <div className="glass-panel rounded-2xl p-6 text-center">
        <p className="text-sm font-semibold text-slate-200">
          What happened step by step
        </p>
        <p className="mt-1.5 text-xs text-slate-400">
          Choose an emergency scenario above and click{' '}
          <strong className="text-emerald-300">Run Simulation</strong> to see
          how the city agents respond.
        </p>
      </div>
    );
  }

  return (
    <div className="glass-panel rounded-2xl p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Simulation Timeline
          </h2>
          <p className="text-xs text-slate-400">
            How the agents responded, in order from start to finish
          </p>
        </div>
        <span className="rounded-full border border-slate-800 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-400">
          {events.length} steps
        </span>
      </div>

      {summary && (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-100">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <div>
            <p className="font-semibold text-emerald-200">Final Outcome</p>
            <p className="mt-0.5 text-emerald-100/90">{summary}</p>
          </div>
        </div>
      )}

      <ol className="relative space-y-4">
        {events.map((ev, idx) => {
          const meta = classifyEvent(ev.message);
          const Icon = meta.icon;
          const isLast = idx === events.length - 1;
          return (
            <li key={`${ev.time}-${ev.index}`} className="relative flex gap-3.5">
              {/* Vertical connector line */}
              {!isLast && (
                <span
                  aria-hidden="true"
                  className="absolute left-[17px] top-9 bottom-[-16px] w-px bg-slate-800"
                />
              )}
              <div
                className={cn(
                  'relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border',
                  meta.iconColor,
                )}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1 pt-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-white">
                    {meta.heading}
                  </span>
                  <span className="rounded-md bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                    +{ev.time}s
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">
                  {ev.message}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
