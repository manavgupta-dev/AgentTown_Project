import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import {
  Camera,
  Compass,
  Navigation,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import type { CityViewModel } from '../../adapters/cityViewModel';
import type { UseMissionPlaybackResult } from '../../hooks/useMissionPlayback';
import { cn } from '../../utils/cn';
import { CityBuildings } from './CityBuildings';
import { CityCameraControls, type CameraPreset } from './CityCameraControls';
import { CityFacilities } from './CityFacilities';
import { CityGround } from './CityGround';
import { CityLighting } from './CityLighting';
import { CityRoads } from './CityRoads';
import { CityRoutes } from './CityRoutes';
import { CityVehicle } from './CityVehicle';
import { buildWorldLayout } from './worldCoords';

export interface CityScene3DProps {
  vm: CityViewModel;
  playback: UseMissionPlaybackResult;
  simpleMode: boolean;
  onReplayMission: () => void;
  onContextLost: () => void;
}

/**
 * Genuine WebGL-rendered 3D futuristic urban digital twin of AgentTown.
 * Driven strictly by the shared CityViewModel and useMissionPlayback controller.
 * Lazy-loaded inside CityViewport so Three.js is excluded from the initial JS bundle.
 */
export function CityScene3D({
  vm,
  playback,
  simpleMode,
  onReplayMission,
  onContextLost,
}: CityScene3DProps) {
  const layout = useMemo(() => buildWorldLayout(vm), [vm]);
  const [preset, setPreset] = useState<CameraPreset>('perspective');
  const [resetToken, setResetToken] = useState(0);
  const ambulancePosRef = useRef<{ x: number; z: number } | null>(null);
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const contextLostHandlerRef = useRef<((e: Event) => void) | null>(null);
  const onContextLostRef = useRef(onContextLost);
  onContextLostRef.current = onContextLost;

  // Return from follow mode gracefully if mission is reset
  useEffect(() => {
    if (preset === 'follow' && playback.segment === 'none') {
      setPreset('perspective');
    }
  }, [preset, playback.segment]);

  // Detach WebGL context-loss listener on unmount
  useEffect(() => {
    return () => {
      if (canvasElRef.current && contextLostHandlerRef.current) {
        canvasElRef.current.removeEventListener(
          'webglcontextlost',
          contextLostHandlerRef.current,
        );
      }
    };
  }, []);

  const handleResetCamera = () => {
    setPreset('perspective');
    setResetToken((n) => n + 1);
  };

  const canFollow = playback.segment !== 'none';

  return (
    <div className="space-y-3">
      <div className="relative h-[430px] min-h-[340px] w-full overflow-hidden rounded-xl border border-slate-800/70 bg-[#081224] lg:h-[calc(100vh-278px)] lg:max-h-[580px]">
        <Canvas
          shadows
          dpr={[1, 1.5]}
          camera={{ position: [16.5, 16.5, 17.5], fov: 38, near: 0.1, far: 120 }}
          gl={{ antialias: true, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            const el = gl.domElement;
            const handler = (event: Event) => {
              event.preventDefault();
              onContextLostRef.current();
            };
            canvasElRef.current = el;
            contextLostHandlerRef.current = handler;
            el.addEventListener('webglcontextlost', handler, { once: true });
          }}
        >
          <CityLighting isBlackout={vm.crisis.isBlackout} />
          <CityGround vm={vm} layout={layout} />
          <CityRoads vm={vm} layout={layout} showIds={!simpleMode} />
          <CityBuildings vm={vm} layout={layout} />
          <CityFacilities
            vm={vm}
            layout={layout}
            patientPickedUp={playback.patientPickedUp}
            showIds={!simpleMode}
          />
          <CityRoutes vm={vm} layout={layout} />
          <CityVehicle
            vm={vm}
            layout={layout}
            playback={playback}
            ambulancePosRef={ambulancePosRef}
          />
          <CityCameraControls
            preset={preset}
            resetToken={resetToken}
            ambulancePosRef={ambulancePosRef}
          />
        </Canvas>

        {/* Top-left floating mission status & crisis pills */}
        <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap items-center gap-2">
          {!simpleMode && (
            <span className="rounded-full border border-cyan-500/30 bg-[#070b12]/85 px-2.5 py-1 font-mono text-[10px] font-semibold tracking-wider text-cyan-300 backdrop-blur">
              3D DIGITAL TWIN
            </span>
          )}
          {playback.phase !== 'idle' && (
            <span
              className={cn(
                'rounded-full border px-2.5 py-1 text-[10.5px] font-semibold backdrop-blur',
                playback.phase === 'arrived'
                  ? 'border-emerald-400/45 bg-emerald-950/90 text-emerald-200'
                  : playback.phase === 'pickup'
                    ? 'border-amber-400/45 bg-amber-950/90 text-amber-200'
                    : 'border-cyan-400/45 bg-cyan-950/90 text-cyan-200',
              )}
            >
              {playback.phaseLabel}
            </span>
          )}
          {vm.crisis.isBlackout && (
            <span className="rounded-full border border-rose-500/35 bg-rose-950/85 px-2.5 py-1 text-[10px] font-semibold text-rose-200 backdrop-blur">
              {vm.crisis.northHospitalBackedUp ? 'Backup Power Active' : 'Power Cut'}
            </span>
          )}
          {vm.crisis.closedRoads.length > 0 && (
            <span className="rounded-full border border-rose-500/35 bg-rose-950/85 px-2.5 py-1 text-[10px] font-semibold text-rose-200 backdrop-blur">
              {simpleMode
                ? 'Road Blocked'
                : `CLOSED: ${vm.crisis.closedRoads.join(', ')}`}
            </span>
          )}
        </div>

        {/* Top-right floating camera preset & replay controls */}
        <div className="absolute right-3 top-3 z-20 flex flex-wrap items-center gap-1 rounded-xl border border-slate-700/70 bg-[#070b12]/85 p-1 backdrop-blur">
          <button
            type="button"
            onClick={() => setPreset('perspective')}
            title="Perspective 3D view"
            className={cn(
              'inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[10px] font-semibold transition',
              preset === 'perspective'
                ? 'bg-cyan-500/20 text-cyan-200'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white',
            )}
          >
            <Compass className="h-3 w-3" />
            <span className="hidden sm:inline">3D</span>
          </button>
          <button
            type="button"
            onClick={() => setPreset('topdown')}
            title="Top-down tactical view"
            className={cn(
              'inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[10px] font-semibold transition',
              preset === 'topdown'
                ? 'bg-cyan-500/20 text-cyan-200'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white',
            )}
          >
            <Camera className="h-3 w-3" />
            <span className="hidden sm:inline">Top</span>
          </button>
          <button
            type="button"
            disabled={!canFollow}
            onClick={() => setPreset('follow')}
            title={
              canFollow
                ? 'Follow the ambulance'
                : 'Start a simulation to follow the ambulance'
            }
            className={cn(
              'inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[10px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40',
              preset === 'follow'
                ? 'bg-emerald-500/20 text-emerald-200'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white',
            )}
          >
            <Navigation className="h-3 w-3" />
            <span className="hidden sm:inline">Follow</span>
          </button>
          <div className="mx-0.5 h-4 w-px bg-slate-700/80" />
          <button
            type="button"
            onClick={handleResetCamera}
            title="Reset camera"
            aria-label="Reset camera"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!vm.mission.hasResult}
            onClick={onReplayMission}
            title="Replay completed ambulance mission (no backend request)"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 text-[10px] font-semibold text-emerald-300 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCw className="h-3 w-3" />
            <span className="hidden sm:inline">Replay</span>
          </button>
        </div>

        {/* Bottom-left translucent micro-legend (Simple Mode) */}
        {simpleMode && (
          <div className="pointer-events-none absolute bottom-3 left-3 z-20 hidden flex-wrap items-center gap-3 rounded-full border border-slate-800/80 bg-[#070b12]/85 px-3 py-1.5 text-[10px] text-slate-300 backdrop-blur sm:flex">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-sm bg-cyan-400" />
              To patient
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-sm bg-emerald-400" />
              To hospital
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500 ring-1 ring-rose-300" />
              Patient location
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3.5 rounded-xs border border-rose-300 bg-rose-900" />
              Blocked road
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              Backup power
            </span>
          </div>
        )}

        {/* Bottom-right subtle orbit hint */}
        <div className="pointer-events-none absolute bottom-3 right-3 z-20 hidden rounded-full border border-slate-800/70 bg-[#070b12]/75 px-2.5 py-1 font-mono text-[9.5px] text-slate-400 backdrop-blur md:block">
          Drag: orbit · Scroll: zoom · Right-drag: pan
        </div>
      </div>

      {/* Full Legend (Advanced Mode only) */}
      {!simpleMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-slate-950/50 px-3.5 py-2.5 text-[11px] text-slate-400">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-sm bg-cyan-400" />
              Stage 1 (to patient)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-sm bg-emerald-400" />
              Stage 2 (to hospital)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-white ring-2 ring-rose-400" />
              Simulated ambulance
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-3.5 rounded-sm bg-slate-500/80" />
              Ambient traffic <em className="text-slate-500">(decorative)</em>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-sm border border-rose-400 bg-rose-900" />
              Closed road barricade
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
              Waste truck / backup
            </span>
          </div>
          <span className="font-mono text-[10px] text-slate-500">
            {vm.junctions.length} junctions · {vm.roads.length} roads · WebGL 3D · schema v{vm.schemaVersion}
          </span>
        </div>
      )}
    </div>
  );
}

export default CityScene3D;
