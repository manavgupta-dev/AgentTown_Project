import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Box, Map } from 'lucide-react';
import { buildCityViewModel } from '../../adapters/cityViewModel';
import {
  useMissionPlayback,
  type FirePlaybackPhase,
  type MissionPhase,
} from '../../hooks/useMissionPlayback';
import { cn } from '../../utils/cn';
import {
  isWebGLAvailable,
  WebGLErrorBoundary,
} from '../city3d/WebGLErrorBoundary';
import { LoadingState } from '../ui/LoadingState';
import { ExpandedCityMap } from './ExpandedCityMap';
import { SimMapPreview } from './SimMapPreview';
import type {
  AgentMapResponse,
  AgentRunResponse,
  CrisisScenario,
  EmergencyDistrict,
} from '../../types/city';

export type CityRenderMode = 'isometric' | '3d';

const CityScene3DLazy = lazy(() => import('../city3d/CityScene3D'));

interface CityViewportProps {
  map: AgentMapResponse;
  scenario: CrisisScenario;
  emergencyDistrict: EmergencyDistrict;
  result: AgentRunResponse | null;
  /** Monotonic counter incremented ONLY on Start Simulation or explicit Replay. */
  missionId: number;
  /** Optional explicit replay callback (restarts animation without refetching). */
  onReplayMission?: () => void;
  /** Reports live animation phase to parent so badges & timeline stay in sync. */
  onMissionPhaseChange?: (phase: MissionPhase) => void;
  /** Reports live fire engine lifecycle phase from the same shared clock. */
  onFirePhaseChange?: (phase: FirePlaybackPhase) => void;
  /** Hides road/junction IDs and technical badges for a clean Simple Mode view. */
  simpleMode?: boolean;
}

/**
 * Shared city viewport owning the single CityViewModel and single useMissionPlayback
 * controller so switching between Isometric and 3D (Classic City only) never
 * restarts missions, skips pickup, resets progress, duplicates rAF loops, or refetches APIs.
 *
 * Expanded City renders the dedicated 25-junction Isometric digital twin; 3D mode is
 * explicitly disabled for Expanded City during this phase to avoid incomplete 3D geometry.
 */
export function CityViewport({
  map,
  scenario,
  emergencyDistrict,
  result,
  missionId,
  onReplayMission,
  onMissionPhaseChange,
  onFirePhaseChange,
  simpleMode = false,
}: CityViewportProps) {
  const [renderMode, setRenderMode] = useState<CityRenderMode>('isometric');
  const [webglFallback, setWebglFallback] = useState<boolean>(
    () => !isWebGLAvailable(),
  );
  const [fallbackReason, setFallbackReason] = useState<string | null>(() =>
    isWebGLAvailable()
      ? null
      : 'WebGL is not supported on this device or browser.',
  );

  // Single authoritative City View Model shared by active renderers
  const vm = useMemo(
    () =>
      buildCityViewModel({
        map,
        scenario,
        emergencyDistrict,
        result,
        missionId,
      }),
    [map, scenario, emergencyDistrict, result, missionId],
  );

  const isExpanded = vm.profile === 'expanded';
  const isAdvancedCrisis =
    vm.crisisMeta?.group === 'advanced' ||
    vm.crisis.fireIncident !== null ||
    vm.crisis.unavailableHospitals.length > 0 ||
    Object.keys(vm.crisis.congestionDelays).length > 0 ||
    Object.keys(vm.crisis.floodDelays).length > 0 ||
    vm.crisis.floodClosedRoads.length > 0;
  const threeDDisabled = isExpanded || isAdvancedCrisis;

  // Keep Isometric active for Expanded City and advanced crisis hazards not yet modeled in 3D
  useEffect(() => {
    if (threeDDisabled && renderMode === '3d') {
      setRenderMode('isometric');
    }
  }, [threeDDisabled, renderMode]);

  // Single mission playback controller shared across renderer switches AND Fire & Rescue
  const playback = useMissionPlayback({
    missionId,
    hasValidMission: vm.mission.hasResult,
    ambulanceTotalMinutes:
      vm.metrics?.total_mission_minutes ?? vm.missions[0]?.total_minutes ?? null,
    fireActive: vm.fireResponse.active,
    fireStatus: vm.fireResponse.status,
    fireResponseMinutes: vm.fireResponse.responseMinutes,
    fireSuppressionMinutes: vm.fireResponse.suppressionMinutes,
    onPhaseChange: onMissionPhaseChange,
    onFirePhaseChange,
  });

  const handleReplay = useCallback(() => {
    if (onReplayMission) {
      onReplayMission();
    } else {
      playback.replay();
    }
  }, [onReplayMission, playback]);

  const handleContextLost = useCallback(() => {
    setWebglFallback(true);
    setFallbackReason('WebGL rendering context was lost.');
  }, []);

  const handleWebGLError = useCallback(() => {
    setWebglFallback(true);
    setFallbackReason('3D renderer encountered an unexpected error.');
  }, []);

  const handleRetry3D = useCallback(() => {
    if (isWebGLAvailable()) {
      setWebglFallback(false);
      setFallbackReason(null);
      setRenderMode('3d');
    }
  }, []);

  const isometricNode = isExpanded ? (
    <ExpandedCityMap
      map={map}
      vm={vm}
      playback={playback}
      onReplayMission={handleReplay}
      simpleMode={simpleMode}
    />
  ) : (
    <SimMapPreview
      map={map}
      vm={vm}
      playback={playback}
      onReplayMission={handleReplay}
      simpleMode={simpleMode}
    />
  );

  const showing3D = !threeDDisabled && renderMode === '3d' && !webglFallback;

  return (
    <div className="space-y-2.5">
      {/* Compact viewport header with Isometric / 3D City segmented control */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold tracking-tight text-slate-200">
            {isExpanded ? 'Expanded City View' : 'Classic City View'}
          </span>
          {!simpleMode && (
            <span className="hidden rounded-full border border-slate-700/70 bg-slate-900/70 px-2 py-0.5 font-mono text-[10px] text-slate-400 sm:inline">
              {vm.junctions.length} junctions · {vm.roads.length} roads
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {threeDDisabled && (
            <span className="hidden text-[10px] text-slate-500 lg:inline">
              {isExpanded
                ? '3D available for Classic City'
                : 'Advanced hazards render in Isometric'}
            </span>
          )}
          <div
            className="inline-flex shrink-0 items-center rounded-lg border border-slate-800 bg-[#0a1220] p-0.5"
            role="group"
            aria-label="City visualization renderer"
          >
            <button
              type="button"
              onClick={() => setRenderMode('isometric')}
              aria-pressed={renderMode === 'isometric' || threeDDisabled}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition',
                renderMode === 'isometric' || threeDDisabled
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200',
              )}
            >
              <Map className="h-3 w-3" />
              Isometric
            </button>
            <button
              type="button"
              disabled={threeDDisabled}
              onClick={() => setRenderMode('3d')}
              aria-pressed={!threeDDisabled && renderMode === '3d'}
              title={
                isExpanded
                  ? '3D view is currently available for Classic City only. Expanded City uses the high-detail Isometric digital twin.'
                  : isAdvancedCrisis
                    ? 'Advanced crisis hazards (congestion, flooding, fire, overcapacity) are currently rendered in Isometric view only.'
                    : 'Switch to optional WebGL 3D City view'
              }
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40',
                !threeDDisabled && renderMode === '3d'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200',
              )}
            >
              <Box className="h-3 w-3" />
              3D City
            </button>
          </div>
        </div>
      </div>

      {/* Non-blocking WebGL fallback notice when user selects 3D City on Classic */}
      {!threeDDisabled && renderMode === '3d' && webglFallback && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            {fallbackReason ?? 'WebGL unavailable.'} Showing the 2.5D Isometric map instead.
          </span>
          {isWebGLAvailable() && (
            <button
              type="button"
              onClick={handleRetry3D}
              className="rounded-md border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[10.5px] font-semibold text-amber-100 transition hover:bg-amber-500/25"
            >
              Retry 3D
            </button>
          )}
        </div>
      )}

      {/* Active renderer sharing vm + playback */}
      {showing3D ? (
        <WebGLErrorBoundary fallback={isometricNode} onError={handleWebGLError}>
          <Suspense
            fallback={
              <div className="flex h-[430px] min-h-[340px] items-center justify-center rounded-xl border border-slate-800/70 bg-[#081224] lg:h-[calc(100vh-278px)] lg:max-h-[580px]">
                <LoadingState
                  label="Loading 3D City…"
                  sublabel="Initializing WebGL urban scene"
                />
              </div>
            }
          >
            <CityScene3DLazy
              vm={vm}
              playback={playback}
              simpleMode={simpleMode}
              onReplayMission={handleReplay}
              onContextLost={handleContextLost}
            />
          </Suspense>
        </WebGLErrorBoundary>
      ) : (
        isometricNode
      )}
    </div>
  );
}
