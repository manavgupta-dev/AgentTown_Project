import { lazy, Suspense, useCallback, useState } from 'react';
import { Header } from './components/layout/Header';
import { Sidebar } from './components/layout/Sidebar';
import { LoadingState } from './components/ui/LoadingState';
import { useCitySocket } from './hooks/useCitySocket';
import { CrisisSimulatorView } from './views/CrisisSimulatorView';
import type { ConnectionState, ViewId } from './types/city';

const LiveMonitorView = lazy(() =>
  import('./views/LiveMonitorView').then((mod) => ({
    default: mod.LiveMonitorView,
  })),
);

export function App() {
  const [activeView, setActiveView] = useState<ViewId>('crisis-simulator');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [apiState, setApiState] = useState<ConnectionState>('connecting');
  const [simulatorSubtitle, setSimulatorSubtitle] = useState('9-junction map');
  const [refreshToken, setRefreshToken] = useState(0);

  const {
    data: wsData,
    status: wsStatus,
    error: wsError,
    lastUpdated: wsLastUpdated,
    reconnect: reconnectWs,
  } = useCitySocket(true);

  const handleApiStateChange = useCallback((state: ConnectionState) => {
    setApiState(state);
  }, []);

  const handleRefresh = useCallback(() => {
    if (activeView === 'crisis-simulator') {
      setRefreshToken((prev) => prev + 1);
    } else {
      reconnectWs();
    }
  }, [activeView, reconnectWs]);

  const headerState =
    activeView === 'crisis-simulator' ? apiState : wsStatus;
  const headerLabel =
    activeView === 'crisis-simulator'
      ? apiState === 'connected'
        ? 'Connected'
        : apiState === 'connecting'
          ? 'Connecting…'
          : 'Offline'
      : wsStatus === 'connected'
        ? 'Live (2s)'
        : wsStatus === 'connecting'
          ? 'Connecting…'
          : wsStatus === 'error'
            ? 'Stream Error'
            : 'Disconnected';

  return (
    <div className="flex min-h-screen bg-[#070d18] text-slate-100">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        apiState={apiState}
        wsState={wsStatus}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        simulatorSubtitle={simulatorSubtitle}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          activeView={activeView}
          connectionState={headerState}
          connectionLabel={headerLabel}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onRefresh={handleRefresh}
          refreshing={headerState === 'connecting'}
        />

        <main className="mx-auto w-full max-w-[1640px] flex-1 px-4 py-3 sm:px-5 lg:px-5">
          {activeView === 'crisis-simulator' ? (
            <CrisisSimulatorView
              onConnectionChange={handleApiStateChange}
              onCityMetaChange={setSimulatorSubtitle}
              refreshToken={refreshToken}
            />
          ) : (
            <Suspense
              fallback={
                <LoadingState
                  label="Loading Live Monitor…"
                  sublabel="Preparing real-time 4-junction grid telemetry"
                />
              }
            >
              <LiveMonitorView
                wsData={wsData}
                wsStatus={wsStatus}
                wsError={wsError}
                lastUpdated={wsLastUpdated}
                onReconnect={reconnectWs}
              />
            </Suspense>
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
