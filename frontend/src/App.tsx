import { useCallback, useState } from 'react';
import { TopNav, type NavTab } from './components/layout/TopNav';
import { useCitySocket } from './hooks/useCitySocket';
import { CrisisSimulatorView } from './views/CrisisSimulatorView';
import { LiveMonitorView } from './views/LiveMonitorView';
import type { ConnectionState } from './types/city';

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('simulator');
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
    if (activeTab === 'live-monitor') {
      reconnectWs();
    } else {
      setRefreshToken((prev) => prev + 1);
    }
  }, [activeTab, reconnectWs]);

  const connectionState =
    activeTab === 'live-monitor' ? wsStatus : apiState;

  return (
    <div className="flex min-h-screen flex-col bg-[#070b12] text-slate-100">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        connectionState={connectionState}
        onRefresh={handleRefresh}
        refreshing={connectionState === 'connecting'}
      />

      <main className="w-full flex-1 px-4 py-3 sm:px-6">
        {activeTab === 'live-monitor' ? (
          <div className="mx-auto max-w-[1440px]">
            <LiveMonitorView
              wsData={wsData}
              wsStatus={wsStatus}
              wsError={wsError}
              lastUpdated={wsLastUpdated}
              onReconnect={reconnectWs}
            />
          </div>
        ) : (
          <CrisisSimulatorView
            mode={activeTab === 'advanced' ? 'advanced' : 'simple'}
            onConnectionChange={handleApiStateChange}
            refreshToken={refreshToken}
          />
        )}
      </main>
    </div>
  );
}

export default App;
