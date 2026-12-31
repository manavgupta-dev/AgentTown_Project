import { useCallback, useState } from 'react';
import { Header } from './components/layout/Header';
import { Sidebar } from './components/layout/Sidebar';
import { useCitySocket } from './hooks/useCitySocket';
import { CrisisSimulatorView } from './views/CrisisSimulatorView';
import { LiveMonitorView } from './views/LiveMonitorView';
import type { ConnectionState, ViewId } from './types/city';

export function App() {
  const [activeView, setActiveView] = useState<ViewId>('crisis-simulator');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [apiState, setApiState] = useState<ConnectionState>('connecting');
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
        ? 'API Connected'
        : apiState === 'connecting'
          ? 'Checking API…'
          : apiState === 'error'
            ? 'API Error'
            : 'API Offline'
      : wsStatus === 'connected'
        ? 'WS Live (2s)'
        : wsStatus === 'connecting'
          ? 'Connecting WS…'
          : wsStatus === 'error'
            ? 'WS Error'
            : 'WS Disconnected';

  return (
    <div className="flex min-h-screen bg-[#070b12] text-slate-100">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        apiState={apiState}
        wsState={wsStatus}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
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

        <main className="mx-auto w-full max-w-[1480px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {activeView === 'crisis-simulator' ? (
            <CrisisSimulatorView
              onConnectionChange={handleApiStateChange}
              refreshToken={refreshToken}
            />
          ) : (
            <LiveMonitorView
              wsData={wsData}
              wsStatus={wsStatus}
              wsError={wsError}
              lastUpdated={wsLastUpdated}
              onReconnect={reconnectWs}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
