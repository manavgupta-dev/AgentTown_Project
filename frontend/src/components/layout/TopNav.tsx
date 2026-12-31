import { Activity, Cpu, RefreshCw, SlidersHorizontal, Sparkles } from 'lucide-react';
import { cn } from '../../utils/cn';
import type { ConnectionState } from '../../types/city';

export type NavTab = 'simulator' | 'live-monitor' | 'advanced';

interface TopNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  connectionState: ConnectionState;
  onRefresh: () => void;
  refreshing?: boolean;
}

const TABS: Array<{ id: NavTab; label: string; icon: typeof Sparkles }> = [
  { id: 'simulator', label: 'Simulator', icon: Sparkles },
  { id: 'live-monitor', label: 'Live Monitor', icon: Activity },
  { id: 'advanced', label: 'Advanced Details', icon: SlidersHorizontal },
];

export function TopNav({
  activeTab,
  onSelectTab,
  connectionState,
  onRefresh,
  refreshing,
}: TopNavProps) {
  const dotColor =
    connectionState === 'connected'
      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
      : connectionState === 'connecting'
        ? 'bg-amber-400 animate-pulse'
        : 'bg-rose-400';

  const statusText =
    connectionState === 'connected'
      ? 'Online'
      : connectionState === 'connecting'
        ? 'Connecting'
        : 'Offline';

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/70 bg-[#070b12]/90 backdrop-blur-xl">
      <div className="mx-auto flex h-13 max-w-[1600px] items-center justify-between gap-3 px-4 sm:px-6">
        {/* Brand */}
        <button
          type="button"
          onClick={() => onSelectTab('simulator')}
          className="flex shrink-0 items-center gap-2.5 text-left"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-400/30 bg-emerald-500/15 text-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.2)]">
            <Cpu className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold tracking-tight text-white">
            AgentTown
          </span>
        </button>

        {/* Horizontal Navigation */}
        <nav
          className="flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-800/80 bg-slate-950/70 p-1"
          aria-label="Main navigation"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                  active
                    ? tab.id === 'advanced'
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'bg-emerald-500/20 text-emerald-200'
                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100',
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{tab.label}</span>
                <span className="sm:hidden">
                  {tab.id === 'live-monitor' ? 'Live' : tab.id === 'advanced' ? 'Details' : 'Play'}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Minimal Connection Dot + Refresh */}
        <div className="flex shrink-0 items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-800/80 bg-slate-900/70 px-2.5 py-1 text-[11px] font-medium text-slate-300"
            title={`Backend status: ${statusText}`}
          >
            <span className={cn('h-2 w-2 rounded-full', dotColor)} />
            <span className="hidden md:inline">{statusText}</span>
          </span>
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh backend connection"
            title="Refresh connection"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800/80 bg-slate-900/70 text-slate-400 transition hover:border-slate-700 hover:text-white"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} />
          </button>
        </div>
      </div>
    </header>
  );
}
