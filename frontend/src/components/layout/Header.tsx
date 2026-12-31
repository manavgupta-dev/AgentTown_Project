import { Menu, RefreshCw } from 'lucide-react';
import { StatusBadge } from '../ui/StatusBadge';
import type { ConnectionState, ViewId } from '../../types/city';

interface HeaderProps {
  activeView: ViewId;
  connectionState: ConnectionState;
  connectionLabel: string;
  onOpenMobileMenu: () => void;
  onRefresh: () => void;
  refreshing?: boolean;
}

const VIEW_META: Record<ViewId, { title: string; subtitle: string; badge?: string }> = {
  'crisis-simulator': {
    title: 'AgentTown — AI Smart City',
    subtitle: 'AI agents coordinating traffic, power, waste & emergency response.',
  },
  'live-monitor': {
    title: 'Live City Monitor',
    subtitle: 'Real-time traffic density and electricity levels from the 4-junction grid.',
    badge: '4-Junction Grid',
  },
};

export function Header({
  activeView,
  connectionState,
  connectionLabel,
  onOpenMobileMenu,
  onRefresh,
  refreshing,
}: HeaderProps) {
  const meta = VIEW_META[activeView];

  return (
    <header className="sticky top-0 z-30 flex h-[56px] items-center justify-between gap-4 border-b border-slate-800/70 bg-[#070d18]/85 px-4 backdrop-blur-xl sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-slate-300 transition hover:border-slate-700 hover:text-white lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-base font-bold tracking-tight text-white sm:text-lg">
              {meta.title}
            </h1>
            {meta.badge && (
              <span className="hidden rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-[10px] font-medium text-cyan-300 sm:inline-flex">
                {meta.badge}
              </span>
            )}
          </div>
          <p className="hidden truncate text-xs text-slate-400 sm:block">
            {meta.subtitle}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <div className="hidden sm:block">
          <StatusBadge state={connectionState} label={connectionLabel} />
        </div>
        <div className="sm:hidden">
          <StatusBadge
            state={connectionState}
            label={connectionState === 'connected' ? 'Live' : connectionState}
            compact
          />
        </div>
        <button
          type="button"
          onClick={onRefresh}
          title="Reconnect / refresh backend data"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/70 text-slate-300 transition hover:border-slate-700 hover:text-white"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>
    </header>
  );
}
