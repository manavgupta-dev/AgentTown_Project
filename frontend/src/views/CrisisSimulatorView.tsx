import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Ambulance,
  AlertTriangle,
  Building2,
  CarFront,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudRain,
  Droplets,
  Flame,
  Hospital,
  Layers,
  Loader2,
  MapPin,
  Play,
  Recycle,
  RotateCcw,
  Scale,
  Sparkles,
  TrafficCone,
  Wrench,
  Zap,
} from 'lucide-react';
import { agentApi, ApiError } from '../api/client';
import { AgentCard } from '../components/crisis/AgentCard';
import { AgentCommFeed } from '../components/crisis/AgentCommFeed';
import { AgentNegotiationFlow } from '../components/crisis/AgentNegotiationFlow';
import {
  ModeComparison,
  type ComparisonPair,
} from '../components/crisis/ModeComparison';
import {
  RunHistoryTable,
  type RunHistoryEntry,
} from '../components/crisis/RunHistoryTable';
import { CityViewport } from '../components/crisis/CityViewport';
import { CityHealthScoreCard } from '../components/crisis/CityHealthScoreCard';
import { AgentDecisionExplanations } from '../components/crisis/AgentDecisionExplanations';
import { HospitalResourcesPanel } from '../components/crisis/HospitalResourcesPanel';
import {
  FIRE_PHASE_LABEL,
  type FirePlaybackPhase,
  type MissionPhase,
} from '../hooks/useMissionPlayback';
import { SimpleTimeline } from '../components/crisis/SimpleTimeline';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { LoadingState } from '../components/ui/LoadingState';
import { cn } from '../utils/cn';
import { formatBackupTarget } from '../utils/formatters';
import {
  getCoordinatorSummary,
  parseSimulationEvents,
  type CityActorId,
} from '../utils/simulationEvents';
import type {
  AgentId,
  AgentMapResponse,
  AgentRunResponse,
  CityProfileId,
  ConnectionState,
  CrisisScenario,
  CustomCrisisHazards,
  EmergencyDistrict,
  PatientSeverity,
} from '../types/city';

interface CrisisSimulatorViewProps {
  onConnectionChange: (state: ConnectionState) => void;
  onCityMetaChange?: (subtitle: string) => void;
  refreshToken: number;
}

type UiMode = 'simple' | 'advanced';

const SCENARIO_OPTIONS: Array<{
  value: CrisisScenario;
  label: string;
  desc: string;
  group: 'basic' | 'advanced';
  icon: typeof CheckCircle2;
  accent: string;
}> = [
  {
    value: 'normal',
    label: 'Normal Operations',
    desc: 'All roads open, power stable',
    group: 'basic',
    icon: CheckCircle2,
    accent: 'text-emerald-300',
  },
  {
    value: 'closure',
    label: 'Road Closure',
    desc: 'Main road blocked',
    group: 'basic',
    icon: TrafficCone,
    accent: 'text-cyan-300',
  },
  {
    value: 'blackout',
    label: 'Power Failure',
    desc: 'North District outage',
    group: 'basic',
    icon: Zap,
    accent: 'text-amber-300',
  },
  {
    value: 'both',
    label: 'Combined Emergency',
    desc: 'Power outage + road blocked',
    group: 'basic',
    icon: Ambulance,
    accent: 'text-rose-300',
  },
  {
    value: 'traffic_congestion',
    label: 'Heavy Traffic Congestion',
    desc: 'Slow main arteries; signal timing helps',
    group: 'advanced',
    icon: CarFront,
    accent: 'text-amber-300',
  },
  {
    value: 'urban_flooding',
    label: 'Urban Flooding',
    desc: 'Flooded closed & slow roads',
    group: 'advanced',
    icon: Droplets,
    accent: 'text-sky-300',
  },
  {
    value: 'building_fire',
    label: 'Building Fire',
    desc: 'Fire safety perimeter & smoke delays',
    group: 'advanced',
    icon: Flame,
    accent: 'text-orange-400',
  },
  {
    value: 'hospital_overcapacity',
    label: 'Hospital Overcapacity',
    desc: 'Primary hospital full — divert patient',
    group: 'advanced',
    icon: Building2,
    accent: 'text-fuchsia-300',
  },
  {
    value: 'waste_crisis',
    label: 'Waste Collection Crisis',
    desc: 'Multiple truck corridor obstructions',
    group: 'advanced',
    icon: Recycle,
    accent: 'text-emerald-300',
  },
  {
    value: 'citywide_disaster',
    label: 'Citywide Disaster',
    desc: 'Compound multi-hazard crisis',
    group: 'advanced',
    icon: AlertTriangle,
    accent: 'text-rose-400',
  },
];

const EMERGENCY_LOCATION_LABELS: Record<EmergencyDistrict, string> = {
  north: 'North District',
  west: 'West District',
  central: 'Central District',
  east: 'East District',
  south: 'South District',
};

const EMERGENCY_LOCATION_SHORT: Record<EmergencyDistrict, string> = {
  north: 'North',
  west: 'West',
  central: 'Central',
  east: 'East',
  south: 'South',
};

const CITY_PROFILE_OPTIONS: Array<{
  id: CityProfileId;
  label: string;
  shortLabel: string;
  badge: string;
}> = [
  { id: 'classic', label: 'Classic City', shortLabel: 'Classic City', badge: '9J' },
  { id: 'expanded', label: 'Expanded City', shortLabel: 'Expanded City', badge: '25J' },
];

const SIMPLE_AGENT_INFO: Record<
  AgentId,
  {
    name: string;
    idleText: string;
    icon: typeof Ambulance;
    iconBg: string;
    highlightRing: string;
  }
> = {
  emergency: {
    name: 'Emergency Agent',
    idleText: 'Ready for dispatch.',
    icon: Ambulance,
    iconBg: 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/25',
    highlightRing: 'ring-1 ring-rose-400/70 shadow-[0_0_20px_-8px_rgba(251,113,133,0.75)]',
  },
  traffic: {
    name: 'Traffic Agent',
    idleText: 'Monitoring open roads.',
    icon: TrafficCone,
    iconBg: 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/25',
    highlightRing: 'ring-1 ring-cyan-400/70 shadow-[0_0_20px_-8px_rgba(34,211,238,0.75)]',
  },
  electricity: {
    name: 'Electricity Agent',
    idleText: 'Backup unit on standby.',
    icon: Zap,
    iconBg: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/25',
    highlightRing: 'ring-1 ring-amber-400/70 shadow-[0_0_20px_-8px_rgba(251,191,36,0.75)]',
  },
  waste: {
    name: 'Waste Management Agent',
    idleText: 'Trucks on normal schedule.',
    icon: Recycle,
    iconBg: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/25',
    highlightRing: 'ring-1 ring-emerald-400/70 shadow-[0_0_20px_-8px_rgba(52,211,153,0.75)]',
  },
};

const SEVERITY_OPTIONS: Array<{
  value: PatientSeverity;
  label: string;
  hint: string;
}> = [
  { value: 'stable', label: 'Stable', hint: 'General bed' },
  { value: 'urgent', label: 'Urgent', hint: 'General bed' },
  { value: 'critical', label: 'Critical', hint: 'ICU bed' },
];

const AGENT_ORDER: AgentId[] = ['emergency', 'traffic', 'electricity', 'waste'];
const REPLAY_INTERVAL_MS = 1100;
const MAX_HISTORY_ITEMS = 40;

const DEFAULT_CUSTOM_HAZARDS: CustomCrisisHazards = {
  traffic_congestion: false,
  road_closure: false,
  blackout: false,
  urban_flooding: false,
  building_fire: false,
  hospital_overcapacity: false,
  waste_crisis: false,
};

const CUSTOM_HAZARD_OPTIONS: Array<{
  key: keyof CustomCrisisHazards;
  label: string;
}> = [
  { key: 'traffic_congestion', label: 'Traffic congestion' },
  { key: 'road_closure', label: 'Road blockage' },
  { key: 'blackout', label: 'Power outage' },
  { key: 'urban_flooding', label: 'Urban flooding' },
  { key: 'building_fire', label: 'Building fire' },
  { key: 'hospital_overcapacity', label: 'Hospital overcapacity' },
  { key: 'waste_crisis', label: 'Waste obstruction' },
];

function formatCustomLabel(hazards: CustomCrisisHazards): string {
  const active = CUSTOM_HAZARD_OPTIONS.filter((o) => hazards[o.key]).map((o) => o.label);
  return active.length > 0 ? `Custom (${active.join(', ')})` : 'Custom (None)';
}

function getScenarioLabel(
  value: CrisisScenario,
  customHazards?: CustomCrisisHazards,
): string {
  if (value === 'custom') {
    return customHazards ? formatCustomLabel(customHazards) : 'Custom Crisis';
  }
  return SCENARIO_OPTIONS.find((s) => s.value === value)?.label ?? value;
}

function getLocationLabel(value: EmergencyDistrict): string {
  return EMERGENCY_LOCATION_LABELS[value] ?? value;
}

function getProfileShortLabel(profile: CityProfileId): string {
  return profile === 'expanded' ? 'Expanded' : 'Classic';
}

function makeHistoryEntry(
  response: AgentRunResponse,
  idSuffix: string,
  fallbackProfile: CityProfileId,
): RunHistoryEntry {
  const loc = response.emergency?.label ? ` · ${response.emergency.label}` : '';
  const baseLabel =
    response.crisis === 'custom' && response.crisis_meta?.label
      ? response.crisis_meta.label
      : getScenarioLabel(response.crisis);
  return {
    id: `${Date.now()}-${idSuffix}-${Math.random().toString(36).slice(2, 6)}`,
    profileLabel: getProfileShortLabel(response.profile ?? fallbackProfile),
    scenarioLabel: `${baseLabel}${loc}`,
    patientSeverity: response.patient_severity ?? 'urgent',
    coordinated: response.coordinated,
    missionStatus: response.mission_status ?? 'succeeded',
    arrivalMinutes: response.arrival_minutes,
    hospital: response.destination?.hospital ?? 'Unavailable',
    backupTarget: response.backup_target,
    timestamp: new Date().toLocaleTimeString(),
  };
}

export function CrisisSimulatorView({
  onConnectionChange,
  onCityMetaChange,
  refreshToken,
}: CrisisSimulatorViewProps) {
  const [cityProfile, setCityProfile] = useState<CityProfileId>('classic');
  const [cityMap, setCityMap] = useState<AgentMapResponse | null>(null);
  const [mapLoading, setMapLoading] = useState(true);
  const [mapError, setMapError] = useState<string | null>(null);

  const [uiMode, setUiMode] = useState<UiMode>('simple');
  const [scenario, setScenario] = useState<CrisisScenario>('normal');
  const [showAdvancedCrises, setShowAdvancedCrises] = useState(false);
  const [showCustomBuilder, setShowCustomBuilder] = useState(false);
  const [customHazards, setCustomHazards] = useState<CustomCrisisHazards>(
    DEFAULT_CUSTOM_HAZARDS,
  );
  const [patientSeverity, setPatientSeverity] = useState<PatientSeverity>('urgent');
  const [emergencyDistrict, setEmergencyDistrict] = useState<EmergencyDistrict>('central');
  const [teamwork, setTeamwork] = useState(true);

  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [result, setResult] = useState<AgentRunResponse | null>(null);

  // SINGLE ambulance mission ID: incremented ONLY on Start Simulation or explicit Replay
  const [missionId, setMissionId] = useState(0);
  const [missionPhase, setMissionPhase] = useState<MissionPhase>('idle');
  const [firePhase, setFirePhase] = useState<FirePlaybackPhase>('standby');
  const requestSeqRef = useRef(0);
  const mapReqSeqRef = useRef(0);

  // Compare Results state (never modifies missionId or displayed city animation!)
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [comparison, setComparison] = useState<ComparisonPair | null>(null);

  // Session run history (Advanced Mode)
  const [history, setHistory] = useState<RunHistoryEntry[]>([]);

  // Event timeline playback (NEVER triggers ambulance restart!)
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [isPlayingEvents, setIsPlayingEvents] = useState(false);
  const [selectedActor, setSelectedActor] = useState<CityActorId | 'all'>('all');

  const parsedEvents = useMemo(() => parseSimulationEvents(result), [result]);
  const activeEvent =
    parsedEvents.length > 0 ? parsedEvents[Math.min(activeStepIndex, parsedEvents.length - 1)] : null;
  const activeActorSet = useMemo(
    () => new Set<CityActorId>(activeEvent?.actors ?? []),
    [activeEvent],
  );
  const coordinatorSummary = useMemo(() => getCoordinatorSummary(result), [result]);

  const fetchMap = useCallback(
    async (profile: CityProfileId) => {
      const myMapSeq = ++mapReqSeqRef.current;
      setMapLoading(true);
      setMapError(null);
      onConnectionChange('connecting');
      try {
        const data = await agentApi.getMap(profile);
        if (myMapSeq !== mapReqSeqRef.current) return;
        setCityMap(data);
        onCityMetaChange?.(`${data.junctions.length}-junction map`);
        setEmergencyDistrict((prev) => {
          const valid = data.emergency_locations?.some(
            (loc) => loc.district === prev,
          );
          if (valid) return prev;
          return data.default_emergency_district ?? 'central';
        });
        onConnectionChange('connected');
      } catch (err) {
        if (myMapSeq !== mapReqSeqRef.current) return;
        const msg =
          err instanceof ApiError
            ? err.detail
            : 'Could not load the city map from the backend.';
        setMapError(msg);
        onConnectionChange('error');
      } finally {
        if (myMapSeq === mapReqSeqRef.current) {
          setMapLoading(false);
        }
      }
    },
    [onConnectionChange, onCityMetaChange],
  );

  useEffect(() => {
    void fetchMap(cityProfile);
  }, [fetchMap, cityProfile, refreshToken]);

  // Event feed replay timer — decoupled from ambulance animation so it NEVER triggers a 2nd journey!
  useEffect(() => {
    if (!isPlayingEvents || parsedEvents.length === 0) return;
    if (activeStepIndex >= parsedEvents.length - 1) {
      setIsPlayingEvents(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setActiveStepIndex((prev) => Math.min(prev + 1, parsedEvents.length - 1));
    }, REPLAY_INTERVAL_MS);

    return () => window.clearTimeout(timer);
  }, [isPlayingEvents, activeStepIndex, parsedEvents]);

  const appendHistory = (entries: RunHistoryEntry[]) => {
    setHistory((prev) => [...entries, ...prev].slice(0, MAX_HISTORY_ITEMS));
  };

  const handleProfileChange = (nextProfile: CityProfileId) => {
    if (nextProfile === cityProfile || running || comparing) return;
    // Cancel any stale simulation/comparison callbacks and reset active mission cleanly
    requestSeqRef.current += 1;
    setResult(null);
    setComparison(null);
    setRunError(null);
    setCompareError(null);
    setMissionId(0);
    setMissionPhase('idle');
    setFirePhase('standby');
    setActiveStepIndex(0);
    setIsPlayingEvents(false);
    setSelectedActor('all');
    setCityProfile(nextProfile);
  };

  const handleRun = async () => {
    if (running || comparing || !cityMap) return;
    const mySeq = ++requestSeqRef.current;
    const targetProfile = cityProfile;
    setRunning(true);
    setRunError(null);
    setIsPlayingEvents(false);
    try {
      const response = await agentApi.runSimulation({
        profile: targetProfile,
        crisis: scenario,
        coordinated: teamwork,
        emergency_location: emergencyDistrict,
        patient_severity: patientSeverity,
        ...(scenario === 'custom' ? { custom_hazards: customHazards } : {}),
      });
      // Ignore stale response if Reset, profile switch, or a newer mission occurred
      if (mySeq !== requestSeqRef.current) return;

      setResult(response);
      appendHistory([makeHistoryEntry(response, 'single', targetProfile)]);
      setActiveStepIndex(0);
      setSelectedActor('all');
      setIsPlayingEvents(response.events.length > 1);
      // Increment missionId EXACTLY ONCE per Start Simulation click
      setMissionId((n) => n + 1);
      onConnectionChange('connected');
    } catch (err) {
      if (mySeq !== requestSeqRef.current) return;
      const msg =
        err instanceof ApiError
          ? err.detail
          : 'Could not run simulation. Check the backend connection.';
      setRunError(msg);
      onConnectionChange('error');
    } finally {
      if (mySeq === requestSeqRef.current) {
        setRunning(false);
      }
    }
  };

  const handleCompare = async () => {
    if (comparing || running || !cityMap) return;
    const mySeq = ++requestSeqRef.current;
    const targetProfile = cityProfile;
    const targetScenario = scenario;
    const targetLocation = emergencyDistrict;

    setComparing(true);
    setCompareError(null);
    try {
      const customPayload =
        targetScenario === 'custom' ? { custom_hazards: customHazards } : {};
      const [independent, coord] = await Promise.all([
        agentApi.runSimulation({
          profile: targetProfile,
          crisis: targetScenario,
          coordinated: false,
          emergency_location: targetLocation,
          patient_severity: patientSeverity,
          ...customPayload,
        }),
        agentApi.runSimulation({
          profile: targetProfile,
          crisis: targetScenario,
          coordinated: true,
          emergency_location: targetLocation,
          patient_severity: patientSeverity,
          ...customPayload,
        }),
      ]);
      if (mySeq !== requestSeqRef.current) return;
      setComparison({
        profileLabel: getProfileShortLabel(targetProfile),
        scenario: targetScenario,
        scenarioLabel:
          targetScenario === 'custom' && coord.crisis_meta?.label
            ? coord.crisis_meta.label
            : getScenarioLabel(targetScenario, customHazards),
        emergencyLabel: getLocationLabel(targetLocation),
        independent,
        coordinated: coord,
      });
      appendHistory([
        makeHistoryEntry(coord, 'cmp-on', targetProfile),
        makeHistoryEntry(independent, 'cmp-off', targetProfile),
      ]);
      onConnectionChange('connected');
    } catch (err) {
      if (mySeq !== requestSeqRef.current) return;
      const msg =
        err instanceof ApiError
          ? err.detail
          : 'Comparison failed. Existing city state was preserved.';
      setCompareError(msg);
      onConnectionChange('error');
    } finally {
      if (mySeq === requestSeqRef.current) {
        setComparing(false);
      }
    }
  };

  const handleReset = () => {
    requestSeqRef.current += 1;
    setScenario('normal');
    setCustomHazards(DEFAULT_CUSTOM_HAZARDS);
    setShowCustomBuilder(false);
    setEmergencyDistrict('central');
    setTeamwork(true);
    setResult(null);
    setComparison(null);
    setRunError(null);
    setCompareError(null);
    setRunning(false);
    setMissionId(0);
    setMissionPhase('idle');
    setFirePhase('standby');
    setActiveStepIndex(0);
    setIsPlayingEvents(false);
    setSelectedActor('all');
  };

  // Explicit replay: restarts animation & event feed without making any backend request
  const handleReplay = () => {
    if (!result || (!result.mission && !result.fire_response?.active)) return;
    setActiveStepIndex(0);
    setIsPlayingEvents(parsedEvents.length > 1);
    setMissionId((n) => n + 1);
  };

  const handleTogglePlay = () => {
    if (parsedEvents.length === 0) return;
    if (!isPlayingEvents && activeStepIndex >= parsedEvents.length - 1) {
      setActiveStepIndex(0);
      setIsPlayingEvents(true);
      return;
    }
    setIsPlayingEvents((prev) => !prev);
  };

  const handleSelectStep = (idx: number) => {
    setIsPlayingEvents(false);
    setActiveStepIndex(idx);
  };

  // Cancel active mission animation when user changes scenario or location for a fresh preview
  const handleScenarioChange = (next: CrisisScenario) => {
    setScenario(next);
    if (missionPhase !== 'idle' && missionPhase !== 'arrived') {
      setMissionId(0);
      setFirePhase('standby');
      setResult(null);
      setIsPlayingEvents(false);
    }
  };

  const handleLocationChange = (next: EmergencyDistrict) => {
    setEmergencyDistrict(next);
    if (result && result.emergency?.district !== next) {
      setMissionId(0);
      setFirePhase('standby');
      setResult(null);
      setIsPlayingEvents(false);
    }
  };

  const resolveAdvancedCard = (id: AgentId) => {
    if (running) {
      return {
        statusLabel: 'WORKING',
        statusTone: 'working' as const,
        message: 'Evaluating conditions and preparing a proposal…',
        proposal: undefined,
      };
    }
    if (runError && !result) {
      return {
        statusLabel: 'ERROR',
        statusTone: 'error' as const,
        message: 'Unable to load decision from backend.',
        proposal: undefined,
      };
    }
    const found = result?.agents.find((a) => a.id === id);
    if (!found) {
      return {
        statusLabel: 'READY',
        statusTone: 'neutral' as const,
        message: SIMPLE_AGENT_INFO[id].idleText,
        proposal: undefined,
      };
    }
    const statusTone =
      found.status === 'ERROR'
        ? ('error' as const)
        : found.status === 'DECIDING'
          ? ('working' as const)
          : ('done' as const);
    return {
      statusLabel: found.status,
      statusTone,
      message: found.message,
      proposal: found.proposal || undefined,
    };
  };

  const availableLocations = useMemo<
    Array<{ value: EmergencyDistrict; label: string; shortLabel: string }>
  >(() => {
    if (cityMap?.emergency_locations && cityMap.emergency_locations.length > 0) {
      return cityMap.emergency_locations.map((loc) => ({
        value: loc.district,
        label: loc.label,
        shortLabel: EMERGENCY_LOCATION_SHORT[loc.district] ?? loc.label,
      }));
    }
    return [
      { value: 'north', label: 'North District', shortLabel: 'North' },
      { value: 'central', label: 'Central District', shortLabel: 'Central' },
      { value: 'south', label: 'South District', shortLabel: 'South' },
    ];
  }, [cityMap]);

  const busy = running || comparing || mapLoading;

  const breakdownLine =
    result &&
    result.response_minutes !== undefined &&
    result.pickup_minutes !== undefined &&
    result.transport_minutes !== undefined
      ? `${result.response_minutes}m response + ${result.pickup_minutes}m pickup + ${result.transport_minutes}m transport`
      : 'Waiting for run';

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-3"
    >
      {/* Mode Bar + City Profile Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="inline-flex shrink-0 items-center rounded-lg border border-slate-800 bg-[#0a1220] p-0.5"
            role="group"
            aria-label="City profile selector"
          >
            {CITY_PROFILE_OPTIONS.map((prof) => {
              const active = cityProfile === prof.id;
              return (
                <button
                  key={prof.id}
                  type="button"
                  disabled={busy}
                  onClick={() => handleProfileChange(prof.id)}
                  aria-pressed={active}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-60',
                    active
                      ? prof.id === 'expanded'
                        ? 'bg-cyan-500/20 text-cyan-200'
                        : 'bg-emerald-500/20 text-emerald-200'
                      : 'text-slate-400 hover:text-slate-200',
                  )}
                >
                  {prof.shortLabel}
                  <span className="rounded bg-slate-900/70 px-1 py-0.5 font-mono text-[9px] text-slate-400">
                    {prof.badge}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="hidden text-xs text-slate-400 xl:block">
            {uiMode === 'simple'
              ? 'Pick an emergency location and crisis on the right, then start the mission.'
              : 'Technical view: road/junction IDs, negotiation network, event replay, and run history.'}
          </p>
        </div>
        <div
          className="inline-flex shrink-0 items-center rounded-lg border border-slate-800 bg-[#0a1220] p-0.5"
          role="group"
          aria-label="Dashboard mode"
        >
          <button
            type="button"
            onClick={() => setUiMode('simple')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-[11px] font-semibold transition',
              uiMode === 'simple'
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'text-slate-400 hover:text-slate-200',
            )}
          >
            <Sparkles className="h-3 w-3" />
            Simple Mode
          </button>
          <button
            type="button"
            onClick={() => setUiMode('advanced')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-[11px] font-semibold transition',
              uiMode === 'advanced'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:text-slate-200',
            )}
          >
            <Layers className="h-3 w-3" />
            Advanced Mode
          </button>
        </div>
      </div>

      {/* Error Banners */}
      {mapError && (
        <ErrorBanner
          title="Could not load city map"
          message={mapError}
          onRetry={() => void fetchMap(cityProfile)}
        />
      )}
      {runError && (
        <ErrorBanner
          title="Simulation failed"
          message={runError}
          onRetry={() => void handleRun()}
          retryLabel="Try again"
        />
      )}
      {compareError && (
        <ErrorBanner
          title="Comparison failed"
          message={compareError}
          onRetry={() => void handleCompare()}
          retryLabel="Retry"
        />
      )}

      {/* 4 TOP RESULT CARDS */}
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="glass-panel rounded-xl px-4 py-2.5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-slate-400">
              Patient Response Time
            </p>
            <Ambulance className="h-3.5 w-3.5 text-cyan-300" />
          </div>
          <p className="mt-0.5 text-lg font-bold tracking-tight text-white">
            {result?.response_minutes !== undefined ? `${result.response_minutes} min` : '—'}
          </p>
          <p className="truncate text-[11px] text-slate-500">
            {result
              ? `${result.station?.junction ?? cityMap?.ambulance_base ?? 'A1'} → ${result.emergency?.label ?? 'Patient'}`
              : 'Pending run (preview mode)'}
          </p>
        </div>

        <div className="glass-panel rounded-xl px-4 py-2.5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-slate-400">
              Total Mission Time
            </p>
            <Clock className="h-3.5 w-3.5 text-emerald-300" />
          </div>
          <p className="mt-0.5 text-lg font-bold tracking-tight text-white">
            {result?.mission_status === 'failed'
              ? 'Failed'
              : result?.arrival_minutes != null
                ? `${result.arrival_minutes} min`
                : '—'}
          </p>
          <p className="truncate text-[11px] text-slate-500" title="Patient response + pickup + transport (simulated minutes)">
            {breakdownLine}
          </p>
        </div>

        <div className="glass-panel rounded-xl px-4 py-2.5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-slate-400">
              Destination Hospital
            </p>
            <Hospital className="h-3.5 w-3.5 text-sky-300" />
          </div>
          <p className="mt-0.5 truncate text-lg font-bold tracking-tight text-white">
            {result
              ? result.destination?.hospital ?? 'Unavailable'
              : '—'}
          </p>
          <p className="text-[11px] text-slate-500">
            {result
              ? result.mission_status === 'failed'
                ? 'No accepting reachable hospital'
                : uiMode === 'advanced'
                  ? `Junction ${result.destination?.junction ?? '—'}`
                  : 'Powered & reachable'
              : 'Pending evaluation'}
          </p>
        </div>

        <div className="glass-panel rounded-xl px-4 py-2.5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-slate-400">
              Backup Power
            </p>
            <Zap className="h-3.5 w-3.5 text-amber-300" />
          </div>
          <p className="mt-0.5 truncate text-lg font-bold tracking-tight text-white">
            {result ? formatBackupTarget(result.backup_target) : '—'}
          </p>
          <p className="text-[11px] text-slate-500">
            {result
              ? result.backup_target === 'none'
                ? 'Grid stable'
                : result.coordinated
                  ? 'Allocated by coordinator'
                  : 'Allocated independently'
              : 'Pending evaluation'}
          </p>
        </div>
      </section>

      {/* HERO ROW: Independent Left Column (Map + Hospital Panel) & Right Sidebar */}
      <section className="grid grid-cols-1 items-start gap-3.5 xl:grid-cols-12">
        {/* Left Column — Map wraps tightly to content; HospitalResourcesPanel sits directly beneath */}
        <div className="flex min-w-0 flex-col gap-3.5 xl:col-span-9">
          <div className="glass-panel rounded-2xl p-3">
            {mapLoading && !cityMap ? (
              <LoadingState
                label="Loading smart city…"
                sublabel="Preparing roads, hospitals, and buildings"
              />
            ) : cityMap ? (
              <CityViewport
                map={cityMap}
                scenario={scenario}
                emergencyDistrict={emergencyDistrict}
                result={result}
                missionId={missionId}
                onReplayMission={handleReplay}
                onMissionPhaseChange={setMissionPhase}
                onFirePhaseChange={setFirePhase}
                simpleMode={uiMode === 'simple'}
              />
            ) : (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 py-14 text-center">
                <MapPin className="h-7 w-7 text-slate-500" />
                <p className="mt-2 text-sm text-slate-300">City map unavailable</p>
              </div>
            )}
          </div>

          {comparison && (
            <ModeComparison
              comparison={comparison}
              onDismiss={() => setComparison(null)}
            />
          )}

          {result?.health_score && (
            <CityHealthScoreCard health={result.health_score} />
          )}

          {cityMap?.initial_hospitals && cityMap.initial_hospitals.length > 0 && (
            <HospitalResourcesPanel
              initialHospitals={cityMap.initial_hospitals}
              result={result}
              missionPhase={missionPhase}
              advanced={uiMode === 'advanced'}
            />
          )}
        </div>

        {/* Right-Side Crisis Control Panel — independent height (never stretches map!) */}
        <aside className="glass-panel flex min-w-0 flex-col rounded-2xl p-3.5 xl:col-span-3">
          <div className="space-y-3">
            {/* Balanced Emergency Location Selector (3 for Classic, centered 3+2 for Expanded) */}
            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Emergency Location
              </p>
              {availableLocations.length === 5 ? (
                <div className="space-y-1 rounded-xl bg-slate-900/70 p-1">
                  <div className="grid grid-cols-3 gap-1">
                    {availableLocations.slice(0, 3).map((loc) => {
                      const selected = emergencyDistrict === loc.value;
                      return (
                        <button
                          key={loc.value}
                          type="button"
                          disabled={busy}
                          onClick={() => handleLocationChange(loc.value)}
                          className={cn(
                            'rounded-lg px-2 py-1.5 text-[11px] font-semibold transition disabled:opacity-60',
                            selected
                              ? 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/45'
                              : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100',
                          )}
                        >
                          {loc.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mx-auto grid w-[68%] grid-cols-2 gap-1">
                    {availableLocations.slice(3, 5).map((loc) => {
                      const selected = emergencyDistrict === loc.value;
                      return (
                        <button
                          key={loc.value}
                          type="button"
                          disabled={busy}
                          onClick={() => handleLocationChange(loc.value)}
                          className={cn(
                            'rounded-lg px-2 py-1.5 text-[11px] font-semibold transition disabled:opacity-60',
                            selected
                              ? 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/45'
                              : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100',
                          )}
                        >
                          {loc.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-900/70 p-1">
                  {availableLocations.map((loc) => {
                    const selected = emergencyDistrict === loc.value;
                    return (
                      <button
                        key={loc.value}
                        type="button"
                        disabled={busy}
                        onClick={() => handleLocationChange(loc.value)}
                        className={cn(
                          'rounded-lg px-2 py-1.5 text-[11px] font-semibold transition disabled:opacity-60',
                          selected
                            ? 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/45'
                            : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100',
                        )}
                      >
                        {loc.shortLabel}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Compact Patient Severity Selector */}
            <div>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Patient Severity
              </p>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-900/70 p-1">
                {SEVERITY_OPTIONS.map((sev) => {
                  const selected = patientSeverity === sev.value;
                  return (
                    <button
                      key={sev.value}
                      type="button"
                      disabled={busy}
                      title={`Requires: ${sev.hint}`}
                      onClick={() => {
                        setPatientSeverity(sev.value);
                        if (result && result.patient_severity !== sev.value) {
                          setMissionId(0);
                          setResult(null);
                          setIsPlayingEvents(false);
                        }
                      }}
                      className={cn(
                        'rounded-lg px-2 py-1 text-[10.5px] font-semibold transition disabled:opacity-60',
                        selected
                          ? sev.value === 'critical'
                            ? 'bg-rose-500/25 text-rose-100 ring-1 ring-rose-400/55'
                            : 'bg-sky-500/20 text-sky-100 ring-1 ring-sky-400/45'
                          : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100',
                      )}
                    >
                      {sev.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 px-0.5 text-[9.5px] text-slate-500">
                Requires: {patientSeverity === 'critical' ? 'ICU bed (independent pool)' : 'General / emergency bed'}
              </p>
            </div>

            {/* Grouped Crisis Conditions (Basic 4 + Expandable Advanced 6) */}
            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Crisis Conditions
              </p>
              <div className="space-y-1">
                {SCENARIO_OPTIONS.filter((o) => o.group === 'basic').map((opt) => {
                  const Icon = opt.icon;
                  const selected = scenario === opt.value;
                  const meta = cityMap?.available_crises?.find((c) => c.id === opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={busy}
                      onClick={() => handleScenarioChange(opt.value)}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition disabled:opacity-60',
                        selected
                          ? 'bg-emerald-500/15 text-white ring-1 ring-emerald-400/45'
                          : 'bg-slate-900/60 text-slate-300 hover:bg-slate-800/70',
                      )}
                    >
                      <Icon className={cn('h-3.5 w-3.5 shrink-0', opt.accent)} />
                      <div className="min-w-0">
                        <p className="truncate text-[11.5px] font-semibold leading-tight">
                          {opt.label}
                        </p>
                        <p className="truncate text-[9.5px] text-slate-400">
                          {meta?.short_description ?? opt.desc}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setShowAdvancedCrises((prev) => !prev)}
                className="mt-2 flex w-full items-center justify-between gap-2 rounded-lg bg-slate-900/55 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-cyan-300 transition hover:bg-slate-800/65"
              >
                <span className="truncate">
                  Advanced Crises (6)
                  {!showAdvancedCrises &&
                    SCENARIO_OPTIONS.some(
                      (o) => o.group === 'advanced' && o.value === scenario,
                    ) && (
                      <span className="ml-1.5 normal-case font-medium text-white">
                        · {getScenarioLabel(scenario)}
                      </span>
                    )}
                </span>
                {showAdvancedCrises ? (
                  <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                )}
              </button>

              {showAdvancedCrises && (
                <div className="mt-1 grid max-h-[210px] grid-cols-1 gap-1 overflow-y-auto pr-1">
                  {SCENARIO_OPTIONS.filter((o) => o.group === 'advanced').map((opt) => {
                    const Icon = opt.icon;
                    const selected = scenario === opt.value;
                    const meta = cityMap?.available_crises?.find((c) => c.id === opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={busy}
                        onClick={() => handleScenarioChange(opt.value)}
                        className={cn(
                          'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition disabled:opacity-60',
                          selected
                            ? 'bg-cyan-500/15 text-white ring-1 ring-cyan-400/45'
                            : 'bg-slate-900/50 text-slate-300 hover:bg-slate-800/70',
                        )}
                      >
                        <Icon className={cn('h-3.5 w-3.5 shrink-0', opt.accent)} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <p className="truncate text-[11px] font-semibold leading-tight">
                              {opt.label}
                            </p>
                            {meta && meta.severity !== 'none' && (
                              <span
                                className={cn(
                                  'shrink-0 rounded px-1 py-0.2 text-[8px] font-bold uppercase',
                                  meta.severity === 'critical'
                                    ? 'bg-rose-500/25 text-rose-200'
                                    : meta.severity === 'high'
                                      ? 'bg-amber-500/20 text-amber-200'
                                      : 'bg-slate-700/70 text-slate-300',
                                )}
                              >
                                {meta.severity}
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[9.5px] text-slate-400">
                            {meta?.short_description ?? opt.desc}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Compact Collapsible Custom Crisis Builder */}
              {(() => {
                const activeCount = CUSTOM_HAZARD_OPTIONS.filter(
                  (o) => customHazards[o.key],
                ).length;
                return (
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={() => setShowCustomBuilder((prev) => !prev)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider transition',
                        scenario === 'custom'
                          ? 'bg-orange-500/15 text-orange-200 ring-1 ring-orange-400/45'
                          : 'bg-slate-900/55 text-orange-300 hover:bg-slate-800/65',
                      )}
                    >
                      <span className="truncate">
                        Custom Crisis{activeCount > 0 ? ` (${activeCount} selected)` : ''}
                      </span>
                      {showCustomBuilder ? (
                        <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                      )}
                    </button>

                    {showCustomBuilder && (
                      <div className="mt-1 space-y-1 rounded-xl border border-slate-800/80 bg-slate-950/60 p-2">
                        {CUSTOM_HAZARD_OPTIONS.map((opt) => {
                          const checked = customHazards[opt.key];
                          return (
                            <label
                              key={opt.key}
                              className={cn(
                                'flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-[11px] transition',
                                checked
                                  ? 'bg-orange-500/15 text-orange-100'
                                  : 'text-slate-300 hover:bg-slate-800/60',
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={busy}
                                onChange={(e) => {
                                  const next = {
                                    ...customHazards,
                                    [opt.key]: e.target.checked,
                                  };
                                  setCustomHazards(next);
                                  setScenario('custom');
                                  if (missionPhase !== 'idle' && missionPhase !== 'arrived') {
                                    setMissionId(0);
                                    setFirePhase('standby');
                                    setResult(null);
                                    setIsPlayingEvents(false);
                                  }
                                }}
                                className="h-3.5 w-3.5 rounded border-slate-600 accent-orange-500"
                              />
                              <span className="truncate">{opt.label}</span>
                            </label>
                          );
                        })}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setScenario('custom');
                            if (missionPhase !== 'idle' && missionPhase !== 'arrived') {
                              setMissionId(0);
                              setFirePhase('standby');
                              setResult(null);
                              setIsPlayingEvents(false);
                            }
                          }}
                          className="mt-1 w-full rounded-md bg-orange-500/15 px-2 py-1 text-[10px] font-semibold text-orange-200 ring-1 ring-orange-500/30 transition hover:bg-orange-500/25 disabled:opacity-50"
                        >
                          Use Custom Crisis ({activeCount})
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Compact Scenario Summary Panel */}
              {(() => {
                const activeMeta =
                  scenario === 'custom' && result?.crisis === 'custom'
                    ? result.crisis_meta
                    : cityMap?.available_crises?.find((c) => c.id === scenario);
                if (!activeMeta || activeMeta.id === 'normal') return null;
                return (
                  <div className="mt-2 rounded-xl border border-slate-800/80 bg-slate-950/60 px-2.5 py-2 text-[10px] text-slate-300">
                    <div className="flex items-center justify-between font-semibold text-white">
                      <span>Scenario Summary</span>
                      <span className="uppercase text-cyan-300">{activeMeta.severity}</span>
                    </div>
                    {activeMeta.affected_roads.length > 0 && (
                      <p className="mt-0.5 text-slate-400">
                        Roads: <span className="font-mono text-slate-200">{activeMeta.affected_roads.join(', ')}</span>
                      </p>
                    )}
                    {activeMeta.unavailable_hospitals.length > 0 && (
                      <p className="text-fuchsia-300">
                        Full hospitals: {activeMeta.unavailable_hospitals.join(', ')}
                      </p>
                    )}
                    {result?.applied_interventions && result.applied_interventions.length > 0 && (
                      <p className="mt-1 text-emerald-300">
                        Interventions: {result.applied_interventions.length} applied
                      </p>
                    )}
                    {result?.unresolved_hazards && result.unresolved_hazards.length > 0 && (
                      <p className="text-amber-300">
                        Unresolved: {result.unresolved_hazards.length} hazard(s)
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Agent Teamwork ON/OFF */}
            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-900/60 px-3 py-2">
              <span className="text-xs font-semibold text-white">
                Agent Teamwork
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={teamwork}
                disabled={busy}
                onClick={() => setTeamwork((prev) => !prev)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold transition disabled:opacity-60',
                  teamwork
                    ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40'
                    : 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/40',
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    teamwork ? 'bg-emerald-400' : 'bg-amber-400',
                  )}
                />
                {teamwork ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="mt-3 space-y-1.5">
            <button
              type="button"
              onClick={() => void handleRun()}
              disabled={busy || !cityMap}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 shadow-[0_0_22px_-6px_rgba(16,185,129,0.85)] transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {running ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Dispatching…
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  Start Simulation
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleCompare()}
              disabled={busy || !cityMap}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-200 ring-1 ring-cyan-500/35 transition hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {comparing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Comparing…
                </>
              ) : (
                <>
                  <Scale className="h-3.5 w-3.5" />
                  Compare Results
                </>
              )}
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={handleReset}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-400 transition hover:bg-slate-800 hover:text-white disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>
        </aside>
      </section>

      {/* ---------------- SIMPLE MODE: Compact 5 Agent Cards (incl. Hospital) + Timeline ---------------- */}
      {uiMode === 'simple' && (
        <section className="grid grid-cols-1 items-start gap-3.5 xl:grid-cols-12">
          <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:col-span-7">
            {AGENT_ORDER.map((id) => {
              const info = SIMPLE_AGENT_INFO[id];
              const Icon = info.icon;
              const report = result?.agents.find((a) => a.id === id);
              const isHighlighted = activeActorSet.has(id) && (isPlayingEvents || running);

              return (
                <article
                  key={id}
                  className={cn(
                    'glass-panel self-start rounded-xl px-3.5 py-3 transition-all',
                    isHighlighted && info.highlightRing,
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                          info.iconBg,
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <h3 className="text-[13px] font-semibold text-white">
                        {info.name}
                      </h3>
                    </div>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        running
                          ? 'bg-amber-500/15 text-amber-300'
                          : report
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-slate-800 text-slate-400',
                      )}
                    >
                      {running ? 'Working' : report ? report.status : 'Ready'}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-snug text-slate-300">
                    {running
                      ? 'Evaluating the emergency…'
                      : report
                        ? report.message
                        : info.idleText}
                  </p>
                </article>
              );
            })}

            {/* Genuine Hospital Agent card synchronized with shared playback */}
            {(() => {
              const hospStatus = running
                ? 'Evaluating'
                : !result
                  ? 'Standby'
                  : result.mission_status === 'failed'
                    ? 'Rejected'
                    : missionPhase === 'arrived'
                      ? 'Admitted'
                      : missionPhase === 'to_hospital' || missionPhase === 'entering_hospital'
                        ? 'Reserved'
                        : 'Evaluating';
              const hospMsg = running
                ? 'Evaluating bed capacity and power…'
                : !result
                  ? 'Monitoring general and ICU bed pools.'
                  : result.mission_status === 'failed'
                    ? result.hospital_agent?.message ?? result.failure_reason ?? 'No eligible hospital.'
                    : missionPhase === 'arrived'
                      ? result.hospital_agent?.message ?? 'Patient admitted.'
                      : missionPhase === 'to_hospital' || missionPhase === 'entering_hospital'
                        ? `Reserved 1 ${(result.required_resource ?? 'general').toUpperCase()} bed at ${result.destination?.hospital ?? 'hospital'}.`
                        : `Checking ${(result.required_resource ?? 'general').toUpperCase()} bed availability across hospitals.`;

              return (
                <article
                  className={cn(
                    'glass-panel self-start rounded-xl px-3.5 py-3 transition-all',
                    (hospStatus === 'Reserved' || hospStatus === 'Admitted') &&
                      'ring-1 ring-sky-400/50',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/25">
                        <Hospital className="h-3.5 w-3.5" />
                      </span>
                      <h3 className="text-[13px] font-semibold text-white">
                        Hospital Agent
                      </h3>
                    </div>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        hospStatus === 'Admitted'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : hospStatus === 'Reserved'
                            ? 'bg-cyan-500/15 text-cyan-300'
                            : hospStatus === 'Rejected'
                              ? 'bg-rose-500/15 text-rose-300'
                              : hospStatus === 'Evaluating'
                                ? 'bg-amber-500/15 text-amber-300'
                                : 'bg-slate-800 text-slate-400',
                      )}
                    >
                      {hospStatus}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-snug text-slate-300">
                    {hospMsg}
                  </p>
                </article>
              );
            })()}

            {/* Fire & Rescue, Weather, and Infrastructure Agent cards */}
            {[
              (() => {
                const fr = result?.fire_response;
                const liveFirePhase: FirePlaybackPhase = !fr?.active
                  ? 'standby'
                  : fr.status === 'unavailable' || fr.status === 'failed'
                    ? fr.status
                    : firePhase;
                const statusLabel = running
                  ? 'Evaluating'
                  : !fr?.active
                    ? 'Standby'
                    : FIRE_PHASE_LABEL[liveFirePhase];
                const tone =
                  liveFirePhase === 'contained'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : liveFirePhase === 'failed' || liveFirePhase === 'unavailable'
                      ? 'bg-rose-500/15 text-rose-300'
                      : liveFirePhase === 'dispatched' ||
                          liveFirePhase === 'responding' ||
                          liveFirePhase === 'on_scene' ||
                          liveFirePhase === 'suppression'
                        ? 'bg-orange-500/20 text-orange-200'
                        : 'bg-slate-800 text-slate-400';
                let msg =
                  fr?.message ?? 'Monitoring city profile for fire incidents.';
                if (running) {
                  msg = 'Checking fire station routes…';
                } else if (fr?.active && fr.response_minutes !== null) {
                  const st = fr.station_name ?? fr.station_junction ?? 'Fire Station';
                  if (liveFirePhase === 'contained') {
                    msg = `${st}: contained (${fr.response_minutes}m response + ${fr.suppression_minutes}m suppression).`;
                  } else if (liveFirePhase === 'suppression') {
                    msg = `${st} suppressing fire (${fr.suppression_minutes}m suppression duration).`;
                  } else if (liveFirePhase === 'on_scene') {
                    msg = `${st} arrived on scene at ${fr.incident_junction ?? 'incident'}.`;
                  } else if (
                    liveFirePhase === 'responding' ||
                    liveFirePhase === 'dispatched'
                  ) {
                    msg = `${st} responding (${fr.response_minutes}m route, ${fr.suppression_minutes}m suppression).`;
                  }
                }
                return {
                  key: 'fire',
                  name: 'Fire & Rescue Agent',
                  icon: Flame,
                  iconBg: 'bg-orange-500/15 text-orange-300 ring-1 ring-orange-500/25',
                  status: statusLabel,
                  msg,
                  tone,
                  highlight:
                    liveFirePhase === 'dispatched' ||
                    liveFirePhase === 'responding' ||
                    liveFirePhase === 'on_scene' ||
                    liveFirePhase === 'suppression',
                };
              })(),
              {
                key: 'weather',
                name: 'Weather Agent',
                icon: CloudRain,
                iconBg: 'bg-blue-500/15 text-blue-300 ring-1 ring-blue-500/25',
                status: running
                  ? 'Assessing'
                  : !result?.weather_assessment
                    ? 'Clear'
                    : result.weather_assessment.active
                      ? result.weather_assessment.severity.toUpperCase()
                      : 'Clear',
                msg: running
                  ? 'Checking flood advisories…'
                  : result?.weather_assessment?.message ??
                    'No active flood hazards.',
                tone:
                  result?.weather_assessment?.severity === 'severe'
                    ? 'bg-rose-500/15 text-rose-300'
                    : result?.weather_assessment?.severity === 'moderate'
                      ? 'bg-amber-500/15 text-amber-300'
                      : 'bg-slate-800 text-slate-400',
                highlight: false,
              },
              {
                key: 'infrastructure',
                name: 'Infrastructure Agent',
                icon: Wrench,
                iconBg: 'bg-purple-500/15 text-purple-300 ring-1 ring-purple-500/25',
                status: running
                  ? 'Checking'
                  : !result?.infrastructure_assessment
                    ? 'Ready'
                    : result.infrastructure_assessment.status === 'nominal'
                      ? 'Nominal'
                      : result.infrastructure_assessment.status === 'stabilized'
                        ? 'Stabilized'
                        : 'Degraded',
                msg: running
                  ? 'Evaluating road access & recovery…'
                  : result?.infrastructure_assessment?.message ??
                    'Monitoring road accessibility and facilities.',
                tone:
                  result?.infrastructure_assessment?.status === 'degraded'
                    ? 'bg-amber-500/15 text-amber-300'
                    : result?.infrastructure_assessment?.status === 'stabilized'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-slate-800 text-slate-400',
                highlight: false,
              },
            ].map((ag) => {
              const Icon = ag.icon;
              return (
                <article
                  key={ag.key}
                  className={cn(
                    'glass-panel self-start rounded-xl px-3.5 py-3 transition-all',
                    ag.highlight && 'ring-1 ring-orange-400/60 shadow-[0_0_20px_-8px_rgba(251,146,60,0.7)]',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                          ag.iconBg,
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <h3 className="text-[13px] font-semibold text-white">
                        {ag.name}
                      </h3>
                    </div>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        ag.tone,
                      )}
                    >
                      {ag.status}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-snug text-slate-300">
                    {ag.msg}
                  </p>
                </article>
              );
            })}
          </div>

          <div className="xl:col-span-5">
            <SimpleTimeline
              events={parsedEvents}
              summary={result?.summary}
              result={result}
              missionPhase={missionPhase}
              compact
            />
          </div>
        </section>
      )}

      {/* ---------------- ADVANCED MODE: All Technical Features Preserved ---------------- */}
      {uiMode === 'advanced' && (
        <div className="space-y-4">
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="xl:col-span-6">
              <AgentNegotiationFlow
                result={result}
                activeEvent={activeEvent}
                selectedActor={selectedActor}
                onSelectActor={setSelectedActor}
              />
            </div>
            <div className="xl:col-span-6">
              <AgentCommFeed
                result={result}
                events={parsedEvents}
                activeIndex={activeStepIndex}
                isPlaying={isPlayingEvents}
                onTogglePlay={handleTogglePlay}
                onReplay={handleReplay}
                onSelectStep={handleSelectStep}
                selectedActor={selectedActor}
                onSelectActor={setSelectedActor}
              />
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">
                Coordinator &amp; Detailed Agent Decisions
              </h2>
              {result && (
                <span className="font-mono text-[11px] text-slate-400">
                  stage1: {result.mission?.stage1.roads.join(' → ') ?? '—'} · stage2: {result.mission?.stage2.roads.join(' → ') ?? '—'} · pickup: {result.pickup_minutes ?? 0}m · backup: {formatBackupTarget(result.backup_target)}
                </span>
              )}
            </div>

            <AgentCard
              id="coordinator"
              statusLabel={coordinatorSummary.modeLabel}
              statusTone={
                coordinatorSummary.modeLabel === 'COORDINATED'
                  ? 'coordinator'
                  : coordinatorSummary.modeLabel === 'BYPASSED'
                    ? 'bypassed'
                    : 'neutral'
              }
              message={coordinatorSummary.message}
              proposal={coordinatorSummary.detail}
              proposalHeading="Outcome Derived From Simulation"
              highlighted={activeActorSet.has('coordinator')}
              onClick={() =>
                setSelectedActor((prev) =>
                  prev === 'coordinator' ? 'all' : 'coordinator',
                )
              }
            />

            <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-4">
              {AGENT_ORDER.map((id) => {
                const card = resolveAdvancedCard(id);
                return (
                  <AgentCard
                    key={id}
                    id={id}
                    statusLabel={card.statusLabel}
                    statusTone={card.statusTone}
                    message={card.message}
                    proposal={card.proposal}
                    highlighted={activeActorSet.has(id)}
                    onClick={() =>
                      setSelectedActor((prev) => (prev === id ? 'all' : id))
                    }
                  />
                );
              })}
              <AgentCard
                id="hospital"
                statusLabel={
                  running
                    ? 'EVALUATING'
                    : !result
                      ? 'STANDBY'
                      : result.mission_status === 'failed'
                        ? 'REJECTED'
                        : missionPhase === 'arrived'
                          ? 'ADMITTED'
                          : missionPhase === 'to_hospital' || missionPhase === 'entering_hospital'
                            ? 'RESERVED'
                            : 'EVALUATING'
                }
                statusTone={
                  running
                    ? 'working'
                    : !result
                      ? 'neutral'
                      : result.mission_status === 'failed'
                        ? 'error'
                        : missionPhase === 'arrived'
                          ? 'done'
                          : 'working'
                }
                message={
                  running
                    ? 'Evaluating bed capacity and power…'
                    : !result
                      ? 'Monitoring independent general & ICU bed pools.'
                      : result.mission_status === 'failed'
                        ? result.hospital_agent?.message ?? result.failure_reason ?? 'No eligible hospital.'
                        : missionPhase === 'arrived'
                          ? result.hospital_agent?.message ?? 'Patient admitted.'
                          : `1 ${(result.required_resource ?? 'general').toUpperCase()} bed reserved at ${result.destination?.hospital ?? 'destination'}.`
                }
                proposal={result?.hospital_agent?.proposal || undefined}
                highlighted={activeActorSet.has('hospital')}
                onClick={() =>
                  setSelectedActor((prev) => (prev === 'hospital' ? 'all' : 'hospital'))
                }
              />
              {(() => {
                const fr = result?.fire_response;
                const liveFirePhase: FirePlaybackPhase = !fr?.active
                  ? 'standby'
                  : fr.status === 'unavailable' || fr.status === 'failed'
                    ? fr.status
                    : firePhase;
                return (
                  <AgentCard
                    id="fire"
                    statusLabel={
                      running
                        ? 'EVALUATING'
                        : !fr?.active
                          ? 'STANDBY'
                          : FIRE_PHASE_LABEL[liveFirePhase].toUpperCase()
                    }
                    statusTone={
                      running
                        ? 'working'
                        : liveFirePhase === 'contained'
                          ? 'done'
                          : liveFirePhase === 'failed' || liveFirePhase === 'unavailable'
                            ? 'error'
                            : liveFirePhase === 'dispatched' ||
                                liveFirePhase === 'responding' ||
                                liveFirePhase === 'on_scene' ||
                                liveFirePhase === 'suppression'
                              ? 'working'
                              : 'neutral'
                    }
                    message={
                      fr?.active && fr.response_minutes !== null && liveFirePhase !== 'contained'
                        ? `${fr.station_name ?? fr.station_junction ?? 'Fire Station'} — ${FIRE_PHASE_LABEL[liveFirePhase]} (${fr.response_minutes}m response · ${fr.suppression_minutes}m suppression).`
                        : fr?.message ??
                          'Monitoring city profile for active fire incidents.'
                    }
                    proposal={
                      fr?.route_roads?.length
                        ? `Route: ${fr.route_roads.join(' → ')} (${fr.response_minutes}m + ${fr.suppression_minutes}m supp.)`
                        : undefined
                    }
                    highlighted={
                      activeActorSet.has('fire') ||
                      liveFirePhase === 'responding' ||
                      liveFirePhase === 'suppression'
                    }
                    onClick={() =>
                      setSelectedActor((prev) => (prev === 'fire' ? 'all' : 'fire'))
                    }
                  />
                );
              })()}
              <AgentCard
                id="weather"
                statusLabel={
                  result?.weather_assessment?.active
                    ? result.weather_assessment.severity.toUpperCase()
                    : 'CLEAR'
                }
                statusTone={
                  result?.weather_assessment?.severity === 'severe'
                    ? 'error'
                    : result?.weather_assessment?.severity === 'moderate'
                      ? 'working'
                      : 'neutral'
                }
                message={
                  result?.weather_assessment?.message ??
                  'No active flood hazards.'
                }
                proposal={result?.weather_agent?.proposal || undefined}
                highlighted={activeActorSet.has('weather')}
                onClick={() =>
                  setSelectedActor((prev) => (prev === 'weather' ? 'all' : 'weather'))
                }
              />
              <AgentCard
                id="infrastructure"
                statusLabel={
                  result?.infrastructure_assessment?.status.toUpperCase() ?? 'READY'
                }
                statusTone={
                  result?.infrastructure_assessment?.status === 'degraded'
                    ? 'working'
                    : result?.infrastructure_assessment?.status === 'stabilized'
                      ? 'done'
                      : 'neutral'
                }
                message={
                  result?.infrastructure_assessment?.message ??
                  'Monitoring road accessibility and recovery status.'
                }
                proposal={
                  result?.infrastructure_assessment?.pending_recovery?.length
                    ? `Pending: ${result.infrastructure_assessment.pending_recovery.join(' · ')}`
                    : undefined
                }
                highlighted={activeActorSet.has('infrastructure')}
                onClick={() =>
                  setSelectedActor((prev) =>
                    prev === 'infrastructure' ? 'all' : 'infrastructure',
                  )
                }
              />
            </div>
          </section>

          <AgentDecisionExplanations decisions={result?.snapshot?.decisions ?? []} />
          <SimpleTimeline events={parsedEvents} summary={result?.summary} />
          <RunHistoryTable entries={history} onClear={() => setHistory([])} />
        </div>
      )}
    </motion.div>
  );
}
