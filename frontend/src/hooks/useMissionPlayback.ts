import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export type MissionPhase =
  | 'idle'
  | 'dispatched'
  | 'to_patient'
  | 'pickup'
  | 'to_hospital'
  | 'entering_hospital'
  | 'arrived';

export type FirePlaybackPhase =
  | 'standby'
  | 'dispatched'
  | 'responding'
  | 'on_scene'
  | 'suppression'
  | 'contained'
  | 'failed'
  | 'unavailable';

export const MISSION_PLAYBACK_MS = 6400;
const MAX_COMBINED_PLAYBACK_MS = 9600;

export const MISSION_PHASE_LABEL: Record<MissionPhase, string> = {
  idle: 'Ready',
  dispatched: 'Ambulance Dispatched',
  to_patient: 'Responding to Patient',
  pickup: 'Patient Pickup in Progress',
  to_hospital: 'Transporting Patient',
  entering_hospital: 'Entering Hospital',
  arrived: 'Patient Arrived',
};

export const FIRE_PHASE_LABEL: Record<FirePlaybackPhase, string> = {
  standby: 'Standby',
  dispatched: 'Dispatched',
  responding: 'Responding',
  on_scene: 'On Scene',
  suppression: 'Suppression in progress',
  contained: 'Contained',
  failed: 'Failed',
  unavailable: 'Unavailable',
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

export interface FireSegmentSample {
  firePhase: FirePlaybackPhase;
  firePhaseLabel: string;
  fireSegment: 'none' | 'responding' | 'on_scene' | 'contained';
  fireSegmentProgress: number;
}

export interface UseMissionPlaybackResult extends RouteSegmentSample, FireSegmentSample {
  phase: MissionPhase;
  phaseLabel: string;
  /** Overall normalized clock progress [0, 1]. */
  progress: number;
  /** Simulated minutes elapsed on the shared clock. */
  elapsedSimMinutes: number;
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

export function deriveFireSample(params: {
  simMinutes: number;
  active: boolean;
  clockRunning: boolean;
  backendStatus: FirePlaybackPhase;
  responseMinutes: number | null;
  suppressionMinutes: number;
}): FireSegmentSample {
  const {
    simMinutes,
    active,
    clockRunning,
    backendStatus,
    responseMinutes,
    suppressionMinutes,
  } = params;

  if (!active || backendStatus === 'standby') {
    return {
      firePhase: 'standby',
      firePhaseLabel: FIRE_PHASE_LABEL.standby,
      fireSegment: 'none',
      fireSegmentProgress: 0,
    };
  }
  if (backendStatus === 'unavailable' || backendStatus === 'failed') {
    return {
      firePhase: backendStatus,
      firePhaseLabel: FIRE_PHASE_LABEL[backendStatus],
      fireSegment: 'none',
      fireSegmentProgress: 0,
    };
  }
  if (!clockRunning || responseMinutes === null) {
    return {
      firePhase: 'standby',
      firePhaseLabel: FIRE_PHASE_LABEL.standby,
      fireSegment: 'none',
      fireSegmentProgress: 0,
    };
  }

  const respMin = Math.max(responseMinutes, 0.5);
  const suppMin = Math.max(suppressionMinutes, 0);
  const totalMin = respMin + suppMin;
  const dispatchEnd = Math.min(0.6, respMin * 0.06);
  const onSceneEnd = suppMin > 0 ? Math.min(totalMin, respMin + Math.min(0.7, suppMin * 0.14)) : respMin;

  if (simMinutes <= 0) {
    return {
      firePhase: 'standby',
      firePhaseLabel: FIRE_PHASE_LABEL.standby,
      fireSegment: 'responding',
      fireSegmentProgress: 0,
    };
  }
  if (simMinutes < dispatchEnd) {
    return {
      firePhase: 'dispatched',
      firePhaseLabel: FIRE_PHASE_LABEL.dispatched,
      fireSegment: 'responding',
      fireSegmentProgress: 0,
    };
  }
  if (simMinutes < respMin) {
    const raw = (simMinutes - dispatchEnd) / Math.max(respMin - dispatchEnd, 0.1);
    return {
      firePhase: 'responding',
      firePhaseLabel: FIRE_PHASE_LABEL.responding,
      fireSegment: 'responding',
      fireSegmentProgress: easeInOutQuad(raw),
    };
  }
  if (simMinutes < onSceneEnd) {
    return {
      firePhase: 'on_scene',
      firePhaseLabel: FIRE_PHASE_LABEL.on_scene,
      fireSegment: 'on_scene',
      fireSegmentProgress: 1,
    };
  }
  if (simMinutes < totalMin) {
    return {
      firePhase: 'suppression',
      firePhaseLabel: FIRE_PHASE_LABEL.suppression,
      fireSegment: 'on_scene',
      fireSegmentProgress: 1,
    };
  }
  return {
    firePhase: 'contained',
    firePhaseLabel: FIRE_PHASE_LABEL.contained,
    fireSegment: 'contained',
    fireSegmentProgress: 1,
  };
}

/**
 * Renderer-independent single mission playback controller.
 * Shared by the 2.5D SVG isometric map, the optional Three.js 3D renderer,
 * and synchronized Fire & Rescue playback (ONE single requestAnimationFrame clock).
 *
 * Guarantees:
 * - Fires exactly one requestAnimationFrame loop per unique missionId/replay.
 * - Never auto-restarts on unrelated React state changes, mode switches, or comparisons.
 * - Cancels cleanly on unmount, mission replacement, reset (missionId === 0), and StrictMode.
 * - Ambulance and Fire Engine progress independently against their authoritative
 *   simulated durations on the same clock; whichever finishes first parks cleanly.
 */
export function useMissionPlayback(params: {
  missionId: number;
  hasValidMission: boolean;
  ambulanceTotalMinutes?: number | null;
  fireActive?: boolean;
  fireStatus?: FirePlaybackPhase;
  fireResponseMinutes?: number | null;
  fireSuppressionMinutes?: number | null;
  onPhaseChange?: (phase: MissionPhase) => void;
  onFirePhaseChange?: (phase: FirePlaybackPhase) => void;
}): UseMissionPlaybackResult {
  const {
    missionId,
    hasValidMission,
    ambulanceTotalMinutes = null,
    fireActive = false,
    fireStatus = 'standby',
    fireResponseMinutes = null,
    fireSuppressionMinutes = 0,
    onPhaseChange,
    onFirePhaseChange,
  } = params;

  const hasValidFireMission =
    fireActive &&
    fireStatus !== 'unavailable' &&
    fireStatus !== 'failed' &&
    fireStatus !== 'standby' &&
    fireResponseMinutes !== null;

  const ambSimDuration = hasValidMission
    ? Math.max(ambulanceTotalMinutes ?? 16, 1)
    : 0;
  const fireSimDuration = hasValidFireMission
    ? Math.max(fireResponseMinutes + Math.max(fireSuppressionMinutes ?? 0, 0), 1)
    : 0;
  const totalSimDuration = Math.max(ambSimDuration, fireSimDuration, 1);
  const playbackDurationMs = useMemo(() => {
    if (!hasValidFireMission) return MISSION_PLAYBACK_MS;
    const refMin = ambSimDuration > 0 ? ambSimDuration : fireSimDuration;
    return Math.min(
      MAX_COMBINED_PLAYBACK_MS,
      Math.max(
        MISSION_PLAYBACK_MS,
        Math.round(MISSION_PLAYBACK_MS * (totalSimDuration / Math.max(refMin, 1))),
      ),
    );
  }, [hasValidFireMission, ambSimDuration, fireSimDuration, totalSimDuration]);

  const [clockProgress, setClockProgress] = useState(0);
  const [phase, setPhase] = useState<MissionPhase>('idle');
  const [firePhase, setFirePhase] = useState<FirePlaybackPhase>('standby');
  const [localReplayNonce, setLocalReplayNonce] = useState(0);

  const lastPhaseRef = useRef<MissionPhase>('idle');
  const lastFirePhaseRef = useRef<FirePlaybackPhase>('standby');
  const completedKeyRef = useRef<string>('');
  const phaseCallbackRef = useRef(onPhaseChange);
  const firePhaseCallbackRef = useRef(onFirePhaseChange);
  phaseCallbackRef.current = onPhaseChange;
  firePhaseCallbackRef.current = onFirePhaseChange;

  const setPhaseSafe = useCallback((next: MissionPhase) => {
    if (lastPhaseRef.current === next) return;
    lastPhaseRef.current = next;
    setPhase(next);
    phaseCallbackRef.current?.(next);
  }, []);

  const setFirePhaseSafe = useCallback((next: FirePlaybackPhase) => {
    if (lastFirePhaseRef.current === next) return;
    lastFirePhaseRef.current = next;
    setFirePhase(next);
    firePhaseCallbackRef.current?.(next);
  }, []);

  const replay = useCallback(() => {
    if (missionId === 0 || (!hasValidMission && !hasValidFireMission)) return;
    setLocalReplayNonce((n) => n + 1);
  }, [missionId, hasValidMission, hasValidFireMission]);

  useEffect(() => {
    const canRunClock = missionId > 0 && (hasValidMission || hasValidFireMission);
    if (!canRunClock) {
      completedKeyRef.current = '';
      setClockProgress(0);
      setPhaseSafe('idle');
      if (missionId > 0 && (fireStatus === 'unavailable' || fireStatus === 'failed')) {
        setFirePhaseSafe(fireStatus);
      } else {
        setFirePhaseSafe('standby');
      }
      return;
    }

    const missionKey = `${missionId}-${localReplayNonce}`;
    // Prevent restarting an already-completed mission across mode toggles or re-renders
    if (completedKeyRef.current === missionKey) {
      return;
    }

    let rafId = 0;
    let cancelled = false;
    setClockProgress(0);
    setPhaseSafe(hasValidMission ? 'dispatched' : 'idle');
    setFirePhaseSafe(
      hasValidFireMission
        ? 'dispatched'
        : fireStatus === 'unavailable' || fireStatus === 'failed'
          ? fireStatus
          : 'standby',
    );
    const start = performance.now();

    const step = (now: number) => {
      if (cancelled) return;
      const cp = Math.min((now - start) / playbackDurationMs, 1);
      const simMin = cp * totalSimDuration;
      setClockProgress(cp);

      if (hasValidMission) {
        const ambP = Math.min(simMin / ambSimDuration, 1);
        if (ambP < DISPATCH_END) {
          setPhaseSafe('dispatched');
        } else if (ambP < STAGE1_END) {
          setPhaseSafe('to_patient');
        } else if (ambP < PICKUP_END) {
          setPhaseSafe('pickup');
        } else if (ambP < HOSPITAL_APPROACH_END) {
          setPhaseSafe('to_hospital');
        } else if (ambP < 1) {
          setPhaseSafe('entering_hospital');
        } else {
          setPhaseSafe('arrived');
        }
      }

      if (hasValidFireMission) {
        const fSample = deriveFireSample({
          simMinutes: simMin,
          active: true,
          clockRunning: true,
          backendStatus: fireStatus,
          responseMinutes: fireResponseMinutes,
          suppressionMinutes: fireSuppressionMinutes ?? 0,
        });
        setFirePhaseSafe(fSample.firePhase);
      }

      if (cp >= 1) {
        completedKeyRef.current = missionKey;
        return;
      }
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [
    missionId,
    localReplayNonce,
    hasValidMission,
    hasValidFireMission,
    fireStatus,
    fireResponseMinutes,
    fireSuppressionMinutes,
    ambSimDuration,
    totalSimDuration,
    playbackDurationMs,
    setPhaseSafe,
    setFirePhaseSafe,
  ]);

  const elapsedSimMinutes = clockProgress * totalSimDuration;
  const ambulanceProgress =
    hasValidMission && ambSimDuration > 0
      ? Math.min(elapsedSimMinutes / ambSimDuration, 1)
      : 0;

  const sample = useMemo(
    () => deriveMissionSample(ambulanceProgress, missionId > 0 && hasValidMission),
    [ambulanceProgress, missionId, hasValidMission],
  );

  const fireSample = useMemo(
    () =>
      deriveFireSample({
        simMinutes: elapsedSimMinutes,
        active: fireActive,
        clockRunning: missionId > 0 && hasValidFireMission,
        backendStatus: missionId > 0 ? fireStatus : 'standby',
        responseMinutes: fireResponseMinutes,
        suppressionMinutes: fireSuppressionMinutes ?? 0,
      }),
    [
      elapsedSimMinutes,
      fireActive,
      missionId,
      hasValidFireMission,
      fireStatus,
      fireResponseMinutes,
      fireSuppressionMinutes,
    ],
  );

  return {
    phase,
    phaseLabel: MISSION_PHASE_LABEL[phase],
    progress: clockProgress,
    elapsedSimMinutes,
    ...sample,
    ...fireSample,
    firePhase,
    firePhaseLabel: FIRE_PHASE_LABEL[firePhase],
    replay,
  };
}
