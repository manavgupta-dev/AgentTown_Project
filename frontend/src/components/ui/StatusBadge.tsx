import { cn } from '../../utils/cn';
import type { ConnectionState } from '../../types/city';

interface StatusBadgeProps {
  state: ConnectionState;
  label?: string;
  compact?: boolean;
}

const STATE_CONFIG: Record<
  ConnectionState,
  { dot: string; text: string; bg: string; defaultLabel: string }
> = {
  connected: {
    dot: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]',
    text: 'text-emerald-300',
    bg: 'border-emerald-500/25 bg-emerald-500/10',
    defaultLabel: 'Backend Connected',
  },
  connecting: {
    dot: 'bg-amber-400 animate-pulse',
    text: 'text-amber-300',
    bg: 'border-amber-500/25 bg-amber-500/10',
    defaultLabel: 'Connecting…',
  },
  disconnected: {
    dot: 'bg-slate-400',
    text: 'text-slate-300',
    bg: 'border-slate-500/25 bg-slate-500/10',
    defaultLabel: 'Disconnected',
  },
  error: {
    dot: 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.7)]',
    text: 'text-rose-300',
    bg: 'border-rose-500/25 bg-rose-500/10',
    defaultLabel: 'Connection Error',
  },
};

export function StatusBadge({ state, label, compact }: StatusBadgeProps) {
  const cfg = STATE_CONFIG[state];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-full border text-xs font-medium tracking-wide transition-colors',
        compact ? 'px-2.5 py-1' : 'px-3 py-1.5',
        cfg.bg,
        cfg.text,
      )}
    >
      <span className={cn('h-2 w-2 rounded-full', cfg.dot)} />
      <span>{label ?? cfg.defaultLabel}</span>
    </span>
  );
}
