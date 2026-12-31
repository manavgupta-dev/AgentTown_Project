import { Ambulance, Recycle, TrafficCone, X, Zap } from 'lucide-react';
import { cn } from '../../utils/cn';
import type { AgentId, AgentReport } from '../../types/city';

interface AgentDetailModalProps {
  agentId: AgentId | null;
  report?: AgentReport;
  idleDescription: string;
  whatItDoes: string;
  onClose: () => void;
}

const META: Record<
  AgentId,
  { name: string; icon: typeof Ambulance; iconBg: string }
> = {
  emergency: {
    name: 'Emergency Agent',
    icon: Ambulance,
    iconBg: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
  },
  traffic: {
    name: 'Traffic Agent',
    icon: TrafficCone,
    iconBg: 'border-cyan-500/30 bg-cyan-500/15 text-cyan-300',
  },
  electricity: {
    name: 'Electricity Agent',
    icon: Zap,
    iconBg: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  },
  waste: {
    name: 'Waste Agent',
    icon: Recycle,
    iconBg: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
};

export function AgentDetailModal({
  agentId,
  report,
  idleDescription,
  whatItDoes,
  onClose,
}: AgentDetailModalProps) {
  if (!agentId) return null;
  const meta = META[agentId];
  const Icon = meta.icon;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${meta.name} details`}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-700/80 bg-[#0b1220] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={cn(
                'flex h-10 w-10 items-center justify-center rounded-xl border',
                meta.iconBg,
              )}
            >
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">{meta.name}</h3>
              <p className="text-xs text-slate-400">{whatItDoes}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close agent details"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {report ? 'Latest Decision' : 'Status'}
              </span>
              {report && (
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                  {report.status}
                </span>
              )}
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-100">
              {report ? report.message : idleDescription}
            </p>
          </div>

          {report?.proposal && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Initial Proposal
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                {report.proposal}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
