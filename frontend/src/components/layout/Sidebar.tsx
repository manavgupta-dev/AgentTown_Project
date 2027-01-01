import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Cpu,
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
  /** Dynamic simulator subtitle derived from active city profile graph count. */
  simulatorSubtitle?: string;
}

const NAV_ITEMS: Array<{
  id: ViewId;
  label: string;
  subtitle: string;
  icon: typeof ShieldAlert;
}> = [
  {
    id: 'crisis-simulator',
    label: 'City Simulator',
    subtitle: '9-junction map',
    icon: ShieldAlert,
  },
  {
    id: 'live-monitor',
    label: 'Live Monitor',
    subtitle: '4-junction grid',
    icon: Activity,
  },
];

function StatusDot({ state }: { state: ConnectionState }) {
  return (
    <span
      className={cn(
        'h-2 w-2 shrink-0 rounded-full',
        state === 'connected' && 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]',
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
  simulatorSubtitle = '9-junction map',
}: SidebarProps) {
  const navItems = NAV_ITEMS.map((item) =>
    item.id === 'crisis-simulator'
      ? { ...item, subtitle: simulatorSubtitle }
      : item,
  );

  const renderContent = (isCollapsed: boolean) => (
    <div className="flex h-full flex-col bg-[#0a1220]">
      {/* Brand */}
      <div
        className={cn(
          'flex h-[56px] items-center border-b border-slate-800/70',
          isCollapsed ? 'justify-center px-2' : 'justify-between px-4',
        )}
      >
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/30">
            <Cpu className="h-4 w-4" />
          </div>
          {!isCollapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight text-white">
                AgentTown
              </p>
              <p className="truncate text-[10px] text-slate-400">
                AI Smart City
              </p>
            </div>
          )}
        </div>
        {!isCollapsed && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Workspaces */}
      <nav
        className={cn('flex-1 space-y-1.5 py-4', isCollapsed ? 'px-2' : 'px-2.5')}
        aria-label="Dashboard navigation"
      >
        {!isCollapsed && (
          <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
            Views
          </p>
        )}
        {navItems.map((item) => {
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
                'flex w-full items-center rounded-xl text-left transition',
                isCollapsed ? 'justify-center p-2.5' : 'gap-2.5 px-2.5 py-2.5',
                active
                  ? 'bg-emerald-500/15 text-white ring-1 ring-emerald-500/35'
                  : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-100',
              )}
            >
              <Icon
                className={cn(
                  'h-4 w-4 shrink-0',
                  active ? 'text-emerald-300' : 'text-slate-400',
                )}
              />
              {!isCollapsed && (
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold leading-tight">
                    {item.label}
                  </p>
                  <p className="mt-0.5 truncate text-[10px] text-slate-400">
                    {item.subtitle}
                  </p>
                </div>
              )}
            </button>
          );
        })}
      </nav>

      {/* Connection + Collapse */}
      <div className={cn('border-t border-slate-800/70 py-3', isCollapsed ? 'px-2' : 'px-3')}>
        {!isCollapsed ? (
          <div className="space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between px-1 text-slate-400">
              <span>Simulator API</span>
              <StatusDot state={apiState} />
            </div>
            <div className="flex items-center justify-between px-1 text-slate-400">
              <span>Live Stream</span>
              <StatusDot state={wsState} />
            </div>
          </div>
        ) : (
          <div
            className="flex flex-col items-center gap-2 py-1"
            title={`API: ${apiState} · Stream: ${wsState}`}
          >
            <StatusDot state={apiState} />
            <StatusDot state={wsState} />
          </div>
        )}

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="mt-2.5 hidden w-full items-center justify-center gap-1 rounded-lg bg-slate-900/80 py-1.5 text-[11px] font-medium text-slate-400 transition hover:bg-slate-800 hover:text-white lg:flex"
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
      {/* Desktop sticky ~200px sidebar */}
      <aside
        className={cn(
          'sticky top-0 hidden h-screen shrink-0 border-r border-slate-800/70 transition-[width] duration-200 lg:block',
          collapsed ? 'w-[60px]' : 'w-[200px]',
        )}
      >
        {renderContent(collapsed)}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 h-full w-[220px] border-r border-slate-800/70 shadow-2xl">
            {renderContent(false)}
          </aside>
        </div>
      )}
    </>
  );
}
