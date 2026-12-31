import {
  Activity,
  Bot,
  Cpu,
  Radio,
  ShieldAlert,
  X,
} from 'lucide-react';
import { cn } from '../../utils/cn';
import type { ConnectionState, ViewId } from '../../types/city';

interface SidebarProps {
  activeView: ViewId;
  onSelectView: (view: ViewId) => void;
  apiState: ConnectionState;
  wsState: ConnectionState;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavItem {
  id: ViewId;
  label: string;
  description: string;
  modelBadge: string;
  icon: typeof ShieldAlert;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'crisis-simulator',
    label: 'AI Crisis Simulator',
    description: '4-agent coordination & routing',
    modelBadge: '9-node · /agents/*',
    icon: ShieldAlert,
  },
  {
    id: 'live-monitor',
    label: 'Live City Monitor',
    description: 'Real-time grid & traffic stream',
    modelBadge: '4-node · /ws',
    icon: Activity,
  },
];

function StatusDot({ state }: { state: ConnectionState }) {
  return (
    <span
      className={cn(
        'h-2 w-2 rounded-full',
        state === 'connected' && 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]',
        state === 'connecting' && 'animate-pulse bg-amber-400',
        state === 'disconnected' && 'bg-slate-500',
        state === 'error' && 'bg-rose-400',
      )}
    />
  );
}

export function Sidebar({
  activeView,
  onSelectView,
  apiState,
  wsState,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const content = (
    <div className="flex h-full flex-col bg-[#090f1a]/95 backdrop-blur-xl">
      {/* Brand */}
      <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-400/30 bg-gradient-to-br from-emerald-500/25 to-cyan-500/15 text-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.2)]">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-white">
              AgentTown
            </p>
            <p className="text-[11px] font-medium text-slate-400">
              AI Smart City OS
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-2 px-3 py-5" aria-label="Dashboard views">
        <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
          Workspaces
        </p>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectView(item.id);
                onCloseMobile();
              }}
              className={cn(
                'group flex w-full items-start gap-3 rounded-xl border px-3 py-3 text-left transition-all',
                active
                  ? 'border-emerald-500/35 bg-gradient-to-r from-emerald-500/15 to-cyan-500/5 text-white shadow-[0_0_20px_-8px_rgba(16,185,129,0.5)]'
                  : 'border-transparent text-slate-400 hover:border-slate-800 hover:bg-slate-800/40 hover:text-slate-200',
              )}
            >
              <div
                className={cn(
                  'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors',
                  active
                    ? 'border-emerald-400/30 bg-emerald-500/20 text-emerald-300'
                    : 'border-slate-700/80 bg-slate-900 text-slate-400 group-hover:text-slate-200',
                )}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{item.label}</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {item.description}
                </p>
                <span
                  className={cn(
                    'mt-2 inline-block rounded-md px-1.5 py-0.5 font-mono text-[10px]',
                    active
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-slate-800/80 text-slate-400',
                  )}
                >
                  {item.modelBadge}
                </span>
              </div>
            </button>
          );
        })}

        {/* Model Separation Note */}
        <div className="mt-6 rounded-xl border border-slate-800/80 bg-slate-900/50 p-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
            <Bot className="h-3.5 w-3.5 text-cyan-400" />
            Isolated City Models
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
            The backend exposes two separate graphs. These views never mix
            state between the 9-junction agent simulator and the 4-junction
            live grid.
          </p>
        </div>
      </nav>

      {/* Backend Connection Summary */}
      <div className="border-t border-slate-800/80 px-4 py-4">
        <p className="mb-2.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
          <Radio className="h-3 w-3" />
          Backend Channels
        </p>
        <div className="space-y-2 text-xs">
          <div className="flex items-center justify-between rounded-lg border border-slate-800/70 bg-slate-900/60 px-2.5 py-2">
            <span className="font-mono text-[11px] text-slate-300">
              REST /agents
            </span>
            <div className="flex items-center gap-1.5">
              <StatusDot state={apiState} />
              <span className="text-[11px] capitalize text-slate-400">
                {apiState}
              </span>
            </div>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-slate-800/70 bg-slate-900/60 px-2.5 py-2">
            <span className="font-mono text-[11px] text-slate-300">WS /ws</span>
            <div className="flex items-center gap-1.5">
              <StatusDot state={wsState} />
              <span className="text-[11px] capitalize text-slate-400">
                {wsState}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden w-72 shrink-0 border-r border-slate-800/80 lg:block">
        {content}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 h-full w-72 max-w-[85vw] border-r border-slate-800/80 shadow-2xl">
            {content}
          </aside>
        </div>
      )}
    </>
  );
}
