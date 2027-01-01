import { motion } from 'framer-motion';
import {
  Ambulance,
  CloudRain,
  Flame,
  Hospital,
  Network,
  Recycle,
  TrafficCone,
  Wrench,
  Zap,
} from 'lucide-react';
import { cn } from '../../utils/cn';
import type { CityActorId } from '../../utils/simulationEvents';

interface AgentCardProps {
  id: CityActorId;
  /** Execution/mode badge text derived strictly from backend data. */
  statusLabel: string;
  statusTone: 'neutral' | 'working' | 'done' | 'error' | 'coordinator' | 'bypassed';
  message: string;
  proposal?: string;
  proposalHeading?: string;
  /** Highlights this card during synchronized simulation replay. */
  highlighted?: boolean;
  /** Optional click handler (e.g. filter communication feed). */
  onClick?: () => void;
  className?: string;
}

const CARD_META: Record<
  CityActorId,
  {
    name: string;
    role: string;
    icon: typeof Ambulance;
    iconBg: string;
    highlightRing: string;
  }
> = {
  coordinator: {
    name: 'Central Coordinator',
    role: 'Cross-agent arbitration & life-safety priority',
    icon: Network,
    iconBg: 'border-violet-500/30 bg-violet-500/15 text-violet-300',
    highlightRing: 'border-violet-400/70 shadow-[0_0_24px_-6px_rgba(167,139,250,0.55)]',
  },
  emergency: {
    name: 'Emergency Response',
    role: 'Ambulance dispatch & hospital triage',
    icon: Ambulance,
    iconBg: 'border-rose-500/25 bg-rose-500/15 text-rose-300',
    highlightRing: 'border-rose-400/70 shadow-[0_0_24px_-6px_rgba(251,113,133,0.55)]',
  },
  electricity: {
    name: 'Electricity Agent',
    role: 'Grid monitoring & mobile backup unit',
    icon: Zap,
    iconBg: 'border-amber-500/25 bg-amber-500/15 text-amber-300',
    highlightRing: 'border-amber-400/70 shadow-[0_0_24px_-6px_rgba(251,191,36,0.55)]',
  },
  traffic: {
    name: 'Traffic Agent',
    role: 'Signal monitoring & shortest-path detour',
    icon: TrafficCone,
    iconBg: 'border-cyan-500/25 bg-cyan-500/15 text-cyan-300',
    highlightRing: 'border-cyan-400/70 shadow-[0_0_24px_-6px_rgba(34,211,238,0.55)]',
  },
  hospital: {
    name: 'Hospital Agent',
    role: 'Bed capacity, eligibility, reservation & admission',
    icon: Hospital,
    iconBg: 'border-sky-500/25 bg-sky-500/15 text-sky-300',
    highlightRing: 'border-sky-400/70 shadow-[0_0_24px_-6px_rgba(56,189,248,0.55)]',
  },
  fire: {
    name: 'Fire & Rescue Agent',
    role: 'Fire station dispatch, routing & containment',
    icon: Flame,
    iconBg: 'border-orange-500/25 bg-orange-500/15 text-orange-300',
    highlightRing: 'border-orange-400/70 shadow-[0_0_24px_-6px_rgba(251,146,60,0.55)]',
  },
  weather: {
    name: 'Weather Agent',
    role: 'Flood hazard assessment & district advisories',
    icon: CloudRain,
    iconBg: 'border-blue-500/25 bg-blue-500/15 text-blue-300',
    highlightRing: 'border-blue-400/70 shadow-[0_0_24px_-6px_rgba(96,165,250,0.55)]',
  },
  infrastructure: {
    name: 'Infrastructure Agent',
    role: 'Road accessibility, damage & recovery tracking',
    icon: Wrench,
    iconBg: 'border-purple-500/25 bg-purple-500/15 text-purple-300',
    highlightRing: 'border-purple-400/70 shadow-[0_0_24px_-6px_rgba(192,132,252,0.55)]',
  },
  waste: {
    name: 'Waste Management',
    role: 'Collection truck corridor clearance',
    icon: Recycle,
    iconBg: 'border-emerald-500/25 bg-emerald-500/15 text-emerald-300',
    highlightRing: 'border-emerald-400/70 shadow-[0_0_24px_-6px_rgba(52,211,153,0.55)]',
  },
};

const TONE_CLASSES: Record<AgentCardProps['statusTone'], string> = {
  neutral: 'border-slate-700 bg-slate-800/80 text-slate-300',
  working: 'border-amber-500/35 bg-amber-500/15 text-amber-300 animate-pulse',
  done: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  error: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
  coordinator: 'border-violet-500/35 bg-violet-500/15 text-violet-300',
  bypassed: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
};

export function AgentCard({
  id,
  statusLabel,
  statusTone,
  message,
  proposal,
  proposalHeading = 'Initial Proposal',
  highlighted = false,
  onClick,
  className,
}: AgentCardProps) {
  const meta = CARD_META[id];
  const Icon = meta.icon;

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      onClick={onClick}
      className={cn(
        'glass-panel flex flex-col justify-between rounded-2xl p-4 transition-all duration-200',
        highlighted ? meta.highlightRing : 'hover:border-slate-700/80',
        onClick && 'cursor-pointer',
        className,
      )}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border',
                meta.iconBg,
              )}
            >
              <Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-white">
                {meta.name}
              </h3>
              <p className="text-[11px] text-slate-400">{meta.role}</p>
            </div>
          </div>
          <span
            className={cn(
              'shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider',
              TONE_CLASSES[statusTone],
            )}
          >
            {statusLabel}
          </span>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-slate-200">{message}</p>
      </div>

      {proposal && (
        <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {proposalHeading}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-300">{proposal}</p>
        </div>
      )}
    </motion.article>
  );
}
