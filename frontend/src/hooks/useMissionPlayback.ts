import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export type MissionPhase =
  | 'idle'
  | 'dispatched'
  | 'to_patient'
  | 'pickup'
  | 'to_hospital'
  | 'entering_hospital'
  | 'arrived';

export const MISSION_PLAYBACK_MS = 6400;

export const MISSION_PHASE_LABEL: Record<MissionPhase, string> = {
  idle: 'Ready',
  dispatched: 'Ambulance Dispatched',
  to_patient: 'Responding to Patient',
  pickup: 'Patient Pickup in Progress',
  to_hospital: 'Transporting Patient',
  entering_hospital: 'Entering Hospital',
  arrived: 'Patient Arrived',
};

/** Timeline boundaries (normalized 0..1 across MISSION_PLAYBACK_MS). */
const DISPATCH_END = 0.05;
const STAGE1_END = 0.44;
const PICKUP_END = 0.58;
const HOSPITAL_APPROACH_END = 0.9;

export interface RouteSegmentSample {
  /** Which leg the vehicle is currently on (or parked after arrival). */
  segment: 'none' | 'stage1' | 'pickup' | 'stage2' | 'complete';
  /** Normalized progress [0, 1] inside the active segment. */
  segmentProgress: number;
  /** True during patient pickup, Stage 2 transport, and after hospital arrival. */
  patientPickedUp: boolean;
  /** True once the mission playback reaches 100% (vehicle parked at hospital). */
  isComplete: boolean;
}

export interface UseMissionPlaybackResult extends RouteSegmentSample {
  phase: MissionPhase;
  phaseLabel: string;
  /** Overall normalized mission progress [0, 1]. */
  progress: number;
  /** Explicitly restart the current mission animation without refetching backend data. */
  replay: () => void;
}

function easeInOutQuad(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped < 0.5
    ? 2 * clamped * clamped
    : 1 - (-2 * clamped + 2) ** 2 / 2;
}

export function deriveMissionSample(
  progress: number,
  active: boolean,
): RouteSegmentSample {
  if (!active) {
    return {
      segment: 'none',
      segmentProgress: 0,
      patientPickedUp: false,
      isComplete: false,
    };
  }
  if (progress < DISPATCH_END) {
    return {
      segment: 'stage1',
      segmentProgress: 0,
      patientPickedUp: false,
      isComplete: false,
    };
  }
  if (progress < STAGE1_END) {
    const raw = (progress - DISPATCH_END) / (STAGE1_END - DISPATCH_END);
    return {
      segment: 'stage1',
      segmentProgress: easeInOutQuad(raw),
      patientPickedUp: false,
      isComplete: false,
    };
  }
  if (progress < PICKUP_END) {
    return {
      segment: 'pickup',
      segmentProgress: 1,
      patientPickedUp: true,
      isComplete: false,
    };
  }
  if (progress < 1) {
    const raw = (progress - PICKUP_END) / (1 - PICKUP_END);
    return {
      segment: 'stage2',
      segmentProgress: easeInOutQuad(raw),
      patientPickedUp: true,
      isComplete: false,
    };
  }
  return {
    segment: 'complete',
    segmentProgress: 1,
    patientPickedUp: true,
    isComplete: true,
  };
}

/**
 * Renderer-independent single mission playback controller.
 * Shared by the 2.5D SVG isometric map and the future Three.js 3D renderer.
 *
 * Guarantees:
 * - Fires exactly one requestAnimationFrame loop per unique missionId/replay.
 * - Never auto-restarts on unrelated React state changes, mode switches, or comparisons.
 * - Cancels cleanly on unmount, mission replacement, reset (missionId === 0), and StrictMode.
 * - Visual playback duration (6.4s) is strictly decoupled from simulated backend minutes.
 */
export function useMissionPlayback(params: {
  missionId: number;
  hasValidMission: boolean;
  onPhaseChange?: (phase: MissionPhase) => void;
}): UseMissionPlaybackResult {
  const { missionId, hasValidMission, onPhaseChange } = params;

  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<MissionPhase>('idle');
  const [localReplayNonce, setLocalReplayNonce] = useState(0);

  const lastPhaseRef = useRef<MissionPhase>('idle');
  const completedKeyRef = useRef<string>('');
  const phaseCallbackRef = useRef(onPhaseChange);
  phaseCallbackRef.current = onPhaseChange;

  const setPhaseSafe = useCallback((next: MissionPhase) => {
    if (lastPhaseRef.current === next) return;
    lastPhaseRef.current = next;
    setPhase(next);
    phaseCallbackRef.current?.(next);
  }, []);

  const replay = useCallback(() => {
    if (missionId === 0 || !hasValidMission) return;
    setLocalReplayNonce((n) => n + 1);
  }, [missionId, hasValidMission]);

  useEffect(() => {
    if (missionId === 0 || !hasValidMission) {
      completedKeyRef.current = '';
      setProgress(0);
      setPhaseSafe('idle');
      return;
    }

    const missionKey = `${missionId}-${localReplayNonce}`;
    // Prevent restarting an already-completed mission across mode toggles or re-renders
    if (completedKeyRef.current === missionKey) {
      return;
    }

    let rafId = 0;
    let cancelled = false;
    setProgress(0);
    setPhaseSafe('dispatched');
    const start = performance.now();

    const step = (now: number) => {
      if (cancelled) return;
      const p = Math.min((now - start) / MISSION_PLAYBACK_MS, 1);
      setProgress(p);

      if (p < DISPATCH_END) {
        setPhaseSafe('dispatched');
      } else if (p < STAGE1_END) {
        setPhaseSafe('to_patient');
      } else if (p < PICKUP_END) {
        setPhaseSafe('pickup');
      } else if (p < HOSPITAL_APPROACH_END) {
        setPhaseSafe('to_hospital');
      } else if (p < 1) {
        setPhaseSafe('entering_hospital');
      } else {
        completedKeyRef.current = missionKey;
        setPhaseSafe('arrived');
        return;
      }
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [missionId, localReplayNonce, hasValidMission, setPhaseSafe]);

  const sample = useMemo(
    () => deriveMissionSample(progress, missionId > 0 && hasValidMission),
    [progress, missionId, hasValidMission],
  );

  return {
    phase,
    phaseLabel: MISSION_PHASE_LABEL[phase],
    progress,
    ...sample,
    replay,
  };
}
