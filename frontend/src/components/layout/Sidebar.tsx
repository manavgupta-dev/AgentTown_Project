import {
  Activity,
  Bot,
  ChevronLeft,
  ChevronRight,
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
  collapsed: boolean;
  onToggleCollapse: () => void;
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
    label: 'Smart City Simulator',
    description: 'Run emergencies & watch AI agents respond',
    modelBadge: '9-junction city',
    icon: ShieldAlert,
  },
  {
    id: 'live-monitor',
    label: 'Live City Monitor',
    description: 'Track live traffic & power controls',
    modelBadge: '4-junction grid',
    icon: Activity,
  },
];

function StatusDot({ state }: { state: ConnectionState }) {
  return (
    <span
      className={cn(
        'h-2 w-2 shrink-0 rounded-full',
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
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const renderContent = (isCollapsed: boolean) => (
    <div className="flex h-full flex-col bg-[#090f1a]/95 backdrop-blur-xl">
      {/* Brand */}
      <div
        className={cn(
          'flex items-center border-b border-slate-800/80 py-4',
          isCollapsed ? 'justify-center px-2' : 'justify-between px-4',
        )}
      >
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-400/30 bg-gradient-to-br from-emerald-500/25 to-cyan-500/15 text-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.2)]">
            <Cpu className="h-4.5 w-4.5" />
          </div>
          {!isCollapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight text-white">
                AgentTown
              </p>
              <p className="truncate text-[10px] font-medium text-slate-400">
                AI Smart City OS
              </p>
            </div>
          )}
        </div>
        {!isCollapsed && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav
        className={cn('flex-1 space-y-2 py-4', isCollapsed ? 'px-2' : 'px-3')}
        aria-label="Dashboard views"
      >
        {!isCollapsed && (
          <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            Workspaces
          </p>
        )}
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={isCollapsed ? item.label : undefined}
              onClick={() => {
                onSelectView(item.id);
                onCloseMobile();
              }}
              className={cn(
                'group flex w-full items-start rounded-xl border text-left transition-all',
                isCollapsed ? 'justify-center p-2.5' : 'gap-2.5 px-3 py-2.5',
                active
                  ? 'border-emerald-500/35 bg-gradient-to-r from-emerald-500/15 to-cyan-500/5 text-white shadow-[0_0_20px_-8px_rgba(16,185,129,0.5)]'
                  : 'border-transparent text-slate-400 hover:border-slate-800 hover:bg-slate-800/40 hover:text-slate-200',
              )}
            >
              <div
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors',
                  active
                    ? 'border-emerald-400/30 bg-emerald-500/20 text-emerald-300'
                    : 'border-slate-700/80 bg-slate-900 text-slate-400 group-hover:text-slate-200',
                )}
              >
                <Icon className="h-4 w-4" />
              </div>
              {!isCollapsed && (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold">{item.label}</p>
                  <p className="mt-0.5 text-[10px] leading-snug text-slate-400">
                    {item.description}
                  </p>
                  <span
                    className={cn(
                      'mt-1.5 inline-block rounded-md px-1.5 py-0.5 font-mono text-[9.5px]',
                      active
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-slate-800/80 text-slate-400',
                    )}
                  >
                    {item.modelBadge}
                  </span>
                </div>
              )}
            </button>
          );
        })}

        {!isCollapsed && (
          <div className="mt-5 rounded-xl border border-slate-800/80 bg-slate-900/50 p-3">
            <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-300">
              <Bot className="h-3.5 w-3.5 text-cyan-400" />
              Two Separate City Maps
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
              Simulator and Live Monitor each use their own map and never mix
              state.
            </p>
          </div>
        )}
      </nav>

      {/* Connection Status */}
      <div className={cn('border-t border-slate-800/80 py-3', isCollapsed ? 'px-2' : 'px-3.5')}>
        {!isCollapsed ? (
          <>
            <p className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              <Radio className="h-3 w-3" />
              Connection Status
            </p>
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between rounded-lg border border-slate-800/70 bg-slate-900/60 px-2.5 py-1.5">
                <span className="text-[11px] text-slate-300">Simulator API</span>
                <div className="flex items-center gap-1.5">
                  <StatusDot state={apiState} />
                  <span className="text-[10px] capitalize text-slate-400">
                    {apiState}
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-slate-800/70 bg-slate-900/60 px-2.5 py-1.5">
                <span className="text-[11px] text-slate-300">Live Stream</span>
                <div className="flex items-center gap-1.5">
                  <StatusDot state={wsState} />
                  <span className="text-[10px] capitalize text-slate-400">
                    {wsState}
                  </span>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-2 py-1" title={`API: ${apiState} | WS: ${wsState}`}>
            <StatusDot state={apiState} />
            <StatusDot state={wsState} />
          </div>
        )}

        {/* Desktop Collapse Toggle */}
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="mt-2.5 hidden w-full items-center justify-center gap-1.5 rounded-lg border border-slate-800/80 bg-slate-900/60 py-1.5 text-[11px] font-medium text-slate-400 transition hover:border-slate-700 hover:text-white lg:flex"
        >
          {isCollapsed ? (
            <ChevronRight className="h-3.5 w-3.5" />
          ) : (
            <>
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Collapse</span>
            </>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop collapsible sidebar */}
      <aside
        className={cn(
          'hidden shrink-0 border-r border-slate-800/80 transition-[width] duration-200 lg:block',
          collapsed ? 'w-[68px]' : 'w-60',
        )}
      >
        {renderContent(collapsed)}
      </aside>

      {/* Mobile drawer (always expanded) */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 h-full w-64 max-w-[85vw] border-r border-slate-800/80 shadow-2xl">
            {renderContent(false)}
          </aside>
        </div>
      )}
    </>
  );
}
