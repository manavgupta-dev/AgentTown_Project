import { motion } from 'framer-motion';
import {
  Ambulance,
  Recycle,
  TrafficCone,
  Zap,
} from 'lucide-react';
import { cn } from '../../utils/cn';
import type { AgentId, AgentStatus } from '../../types/city';

interface AgentCardProps {
  id: AgentId;
  status: AgentStatus;
  message: string;
  proposal?: string;
}

const AGENT_META: Record<
  AgentId,
  {
    name: string;
    role: string;
    icon: typeof Ambulance;
    accent: string;
    iconBg: string;
  }
> = {
  emergency: {
    name: 'Emergency Agent',
    role: 'Ambulance dispatch & hospital triage',
    icon: Ambulance,
    accent: 'text-rose-300',
    iconBg: 'border-rose-500/25 bg-rose-500/15 text-rose-300',
  },
  electricity: {
    name: 'Electricity Agent',
    role: 'Grid monitoring & mobile backup power',
    icon: Zap,
    accent: 'text-amber-300',
    iconBg: 'border-amber-500/25 bg-amber-500/15 text-amber-300',
  },
  traffic: {
    name: 'Traffic Agent',
    role: 'Signals & shortest-path rerouting',
    icon: TrafficCone,
    accent: 'text-cyan-300',
    iconBg: 'border-cyan-500/25 bg-cyan-500/15 text-cyan-300',
  },
  waste: {
    name: 'Waste Agent',
    role: 'Collection truck corridor clearance',
    icon: Recycle,
    accent: 'text-emerald-300',
    iconBg: 'border-emerald-500/25 bg-emerald-500/15 text-emerald-300',
  },
};

const STATUS_BADGE: Record<AgentStatus, string> = {
  READY: 'border-slate-700 bg-slate-800/80 text-slate-300',
  DECIDING: 'border-amber-500/30 bg-amber-500/15 text-amber-300 animate-pulse',
  DONE: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  ERROR: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
};

export function AgentCard({ id, status, message, proposal }: AgentCardProps) {
  const meta = AGENT_META[id];
  const Icon = meta.icon;

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="glass-panel flex flex-col justify-between rounded-2xl p-4 transition-colors hover:border-slate-700/80"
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
            <div>
              <h3 className="text-sm font-semibold text-white">{meta.name}</h3>
              <p className="text-[11px] text-slate-400">{meta.role}</p>
            </div>
          </div>
          <span
            className={cn(
              'shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider',
              STATUS_BADGE[status],
            )}
          >
            {status}
          </span>
        </div>

        <p className="mt-3.5 text-xs leading-relaxed text-slate-200">{message}</p>
      </div>

      {proposal && (
        <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Initial Proposal
          </p>
          <p className="mt-0.5 text-[11px] text-slate-300">{proposal}</p>
        </div>
      )}
    </motion.article>
  );
}
