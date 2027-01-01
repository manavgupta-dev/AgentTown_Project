/**
 * STRICTLY SEPARATED DOMAIN TYPES
 *
 * AgentTown's FastAPI backend exposes two distinct city models:
 *  1. Modern Agent Simulation Models (/agents/map, /agents/run):
 *     - "classic":  9 junctions, 12 roads ("9-junction-agent-simulator")
 *     - "expanded": 25 junctions, 40 roads ("25-junction-expanded-simulator")
 *  2. Legacy Live City Model (4 junctions, 4 roads): /city, /route, /close, /open,
 *     /traffic, /power, /reset, /decision, /ws
 *
 * Never import or combine types from the legacy model into modern simulator UI state.
 */

/* -------------------------------------------------------------------------- */
/*  A. AI Crisis Simulator Types (Classic & Expanded Profiles — /agents/*)    */
/* -------------------------------------------------------------------------- */

export type CityProfileId = 'classic' | 'expanded';

export type CrisisScenario =
  | 'normal'
  | 'blackout'
  | 'closure'
  | 'both'
  | 'traffic_congestion'
  | 'urban_flooding'
  | 'building_fire'
  | 'hospital_overcapacity'
  | 'waste_crisis'
  | 'citywide_disaster'
  | 'custom';

export interface CustomCrisisHazards {
  traffic_congestion: boolean;
  road_closure: boolean;
  blackout: boolean;
  urban_flooding: boolean;
  building_fire: boolean;
  hospital_overcapacity: boolean;
  waste_crisis: boolean;
}

export interface CityHealthScoreComponent {
  id: string;
  label: string;
  weight: number;
  score: number;
  max_score: number;
  detail: string;
}

export interface CityHealthScore {
  score: number;
  max_score: number;
  grade: 'Healthy' | 'Strained' | 'Degraded' | 'Critical' | string;
  label: string;
  formula_version: string;
  missing_metrics: string[];
  components: CityHealthScoreComponent[];
}

export type HazardType =
  | 'road_closure'
  | 'blackout'
  | 'traffic_congestion'
  | 'urban_flooding'
  | 'building_fire'
  | 'hospital_overcapacity'
  | 'waste_crisis';

export type CrisisSeverity = 'none' | 'low' | 'medium' | 'high' | 'critical';

export interface CrisisDefinition {
  id: CrisisScenario;
  label: string;
  short_description: string;
  group: 'basic' | 'advanced';
  severity: CrisisSeverity;
  hazard_types: HazardType[];
  affected_districts: string[];
  blackout: boolean;
  closed_roads: string[];
  flood_closed_roads: string[];
  congestion_delays: Record<string, number>;
  flood_delays: Record<string, number>;
  unavailable_hospitals: string[];
  waste_conflict_roads: string[];
  waste_delay_minutes: number;
  fire_junction: string | null;
  fire_label: string | null;
  traffic_mitigation_enabled: boolean;
  affected_roads: string[];
}

export type EmergencyDistrict = 'north' | 'central' | 'south' | 'west' | 'east';

export type AgentId = 'emergency' | 'electricity' | 'traffic' | 'waste';

export type PatientSeverity = 'stable' | 'urgent' | 'critical';

export type RequiredBedPool = 'general' | 'icu';

export interface HospitalBedPoolState {
  total: number;
  occupied: number;
  reserved: number;
  available: number;
  utilization_pct: number;
}

export interface HospitalResourceState {
  id: string;
  name: string;
  junction: string;
  district?: string | null;
  powered: boolean;
  backup_assigned: boolean;
  backup_capable: boolean;
  power_dependent: boolean;
  admission_suspended: boolean;
  status_badge: 'available' | 'limited' | 'full' | 'offline';
  general: HospitalBedPoolState;
  icu: HospitalBedPoolState;
  total_available: number;
  total_reserved: number;
  active_reservations: string[];
  completed_admissions: string[];
}

export interface HospitalEvaluation {
  hospital_id: string;
  hospital_name: string;
  junction: string;
  eligible: boolean;
  selected: boolean;
  reason_code: string | null;
  reason_text: string | null;
  travel_minutes: number | null;
  required_pool: RequiredBedPool;
  available_required_beds: number;
  status_badge: 'available' | 'limited' | 'full' | 'offline';
}

export interface ReservationRecord {
  mission_id: string;
  hospital_id: string;
  hospital_name: string;
  hospital_junction: string;
  required_resource: RequiredBedPool;
  status: 'requested' | 'reserved' | 'admitted' | 'released' | 'rejected';
  reason: string;
}

export type AgentStatus = 'READY' | 'DECIDING' | 'DONE' | 'ERROR';

export type SimulationActorId =
  | AgentId
  | 'hospital'
  | 'fire'
  | 'weather'
  | 'infrastructure'
  | 'coordinator';

export type SimulationSourceModel =
  | '9-junction-agent-simulator'
  | '25-junction-expanded-simulator';

export interface CityProfileSummary {
  id: CityProfileId;
  label: string;
  description: string;
  junction_count: number;
  road_count: number;
  hospital_count: number;
  ambulance_station_count: number;
  fire_station_count: number;
  substation_count: number;
  waste_facility_count: number;
  signal_count: number;
}

export interface SimEmergencyLocation {
  district: EmergencyDistrict;
  label: string;
  junction: string;
}

export interface MissionStage {
  nodes: string[];
  roads: string[];
  minutes: number;
}

export interface SimJunction {
  id: string;
  x: number;
  y: number;
}

export interface SimRoad {
  id: string;
  start: string;
  end: string;
  minutes: number;
  classification?: string | null;
  district?: string | null;
  has_signal?: boolean | null;
}

export interface SimHospital {
  id?: string;
  name: string;
  junction: string;
  district?: string;
}

export interface SimAmbulanceStation {
  id: string;
  name: string;
  junction: string;
  district?: string;
}

export interface SimFireStation {
  id: string;
  name: string;
  junction: string;
  district?: string;
  operational_status?: 'standby_future_agent';
  dispatch_implemented?: boolean;
}

export interface SimSubstation {
  id: string;
  name: string;
  junction: string;
  district?: string;
}

export interface SimWasteFacility {
  id: string;
  name: string;
  junction: string;
  district?: string;
  roads?: string[];
}

export interface SimDistrict {
  id: EmergencyDistrict;
  label: string;
  junction: string;
  junctions?: string[];
  roads?: string[];
  facilities?: string[];
}

export interface ContractRoadEdge extends SimRoad {
  status: 'open' | 'closed';
}

export interface ContractFacilityNode {
  id: string;
  kind:
    | 'ambulance_station'
    | 'hospital'
    | 'fire_station'
    | 'power_substation'
    | 'waste_facility';
  name: string;
  junction: string;
  powered: boolean;
  backup_assigned: boolean;
  district?: string | null;
  operational_status?: 'operational' | 'offline' | 'standby_future_agent';
  dispatch_implemented?: boolean;
}

export interface CityGraphContract {
  model_id: SimulationSourceModel;
  profile?: CityProfileId;
  junctions: SimJunction[];
  roads: ContractRoadEdge[];
  districts: SimDistrict[];
  facilities: ContractFacilityNode[];
  ambulance_base: string;
  power_infrastructure: string[];
  signal_junctions?: string[];
}

export interface CrisisRecordContract {
  id: string;
  type: HazardType;
  severity: 'low' | 'medium' | 'high' | 'critical';
  affected_roads: string[];
  affected_junctions: string[];
  description: string;
}

export interface EmergencyMissionContract {
  id: string;
  vehicle_id: string;
  vehicle_type: 'ambulance';
  patient_district: EmergencyDistrict;
  patient_label: string;
  patient_junction: string;
  start_junction: string;
  destination_hospital_id: string;
  destination_hospital_name: string;
  destination_junction: string;
  response_route: MissionStage;
  transport_route: MissionStage;
  response_minutes: number;
  pickup_minutes: number;
  transport_minutes: number;
  waste_delay_minutes: number;
  waste_delay_stage: 'stage1' | 'stage2' | 'none';
  total_minutes: number;
  outcome: 'planned';
}

export interface EvaluatedAlternativeContract {
  label: string;
  option: string;
  total_minutes: number | null;
  reachable: boolean;
  selected: boolean;
  reason: string;
}

export interface AgentDecisionRecordContract {
  id: string;
  sequence: number;
  source_agent: SimulationActorId;
  target_agent: SimulationActorId | null;
  decision_type:
    | 'emergency_dispatch'
    | 'station_selection'
    | 'backup_request'
    | 'backup_allocation'
    | 'road_closure_check'
    | 'congestion_mitigation'
    | 'flood_check'
    | 'fire_hazard_check'
    | 'hospital_capacity_check'
    | 'bed_reservation'
    | 'patient_admission'
    | 'fire_response'
    | 'weather_assessment'
    | 'infrastructure_assessment'
    | 'route_calculation'
    | 'hospital_selection'
    | 'waste_corridor'
    | 'mission_summary';
  summary: string;
  input_facts: Record<string, string | number | boolean | string[]>;
  selected_action: string;
  reason: string;
  affected_roads: string[];
  affected_facilities: string[];
  alternatives: EvaluatedAlternativeContract[];
  outcome: string | null;
}

export interface SimulationMetricsContract {
  active_crises_count: number;
  closed_roads_count: number;
  powered_hospitals_count: number;
  total_hospitals_count: number;
  waste_delay_minutes: number;
  response_minutes: number | null;
  pickup_minutes: number | null;
  transport_minutes: number | null;
  total_mission_minutes: number | null;
  mission_status?: 'succeeded' | 'failed';
  health_score?: number | null;
}

export interface CitySnapshotContract {
  schema_version: '2.0';
  source_model: SimulationSourceModel;
  profile?: CityProfileId;
  graph: CityGraphContract;
  crises: CrisisRecordContract[];
  missions: EmergencyMissionContract[];
  decisions: AgentDecisionRecordContract[];
  metrics: SimulationMetricsContract;
}

/** Response from GET /agents/map */
export interface AgentMapResponse {
  schema_version?: string;
  profile?: CityProfileId;
  profile_label?: string;
  source_model?: SimulationSourceModel;
  available_profiles?: CityProfileSummary[];
  junctions: SimJunction[];
  roads: SimRoad[];
  hospitals: SimHospital[];
  ambulance_base: string;
  ambulance_stations?: SimAmbulanceStation[];
  fire_stations?: SimFireStation[];
  power_substations?: SimSubstation[];
  waste_facilities?: SimWasteFacility[];
  signal_junctions?: string[];
  districts?: SimDistrict[];
  emergency_locations?: SimEmergencyLocation[];
  default_emergency_district?: EmergencyDistrict;
  blackout_affected_hospitals?: string[];
  waste_blocked_roads?: string[];
  pickup_minutes?: number;
  available_crises?: CrisisDefinition[];
  initial_hospitals?: HospitalResourceState[];
}

/** Request body for POST /agents/run */
export interface AgentRunRequest {
  profile?: CityProfileId;
  crisis: CrisisScenario;
  coordinated: boolean;
  emergency_location?: EmergencyDistrict;
  patient_severity?: PatientSeverity;
  custom_hazards?: CustomCrisisHazards;
}

/** Individual report in POST /agents/run -> agents[] */
export interface AgentReport {
  id: AgentId;
  status: string;
  message: string;
  proposal: string;
}

/** Timeline entry in POST /agents/run -> events[] */
export interface SimulationEvent {
  time: number;
  message: string;
}

/** Response from POST /agents/run */
export interface AgentRunResponse {
  schema_version?: string;
  profile?: CityProfileId;
  source_model?: SimulationSourceModel;
  crisis: CrisisScenario;
  crisis_meta?: CrisisDefinition;
  patient_severity?: PatientSeverity;
  required_resource?: RequiredBedPool;
  health_score?: CityHealthScore;
  hospital_agent?: { id: string; status: string; message: string; proposal: string };
  hospital_states_initial?: HospitalResourceState[];
  hospital_states_final?: HospitalResourceState[];
  hospital_evaluations?: HospitalEvaluation[];
  reservation?: ReservationRecord;
  fire_agent?: { id: string; status: string; message: string; proposal: string };
  fire_response?: {
    active: boolean;
    status: 'standby' | 'dispatched' | 'responding' | 'on_scene' | 'contained' | 'failed' | 'unavailable';
    incident_junction: string | null;
    incident_label: string | null;
    station_id: string | null;
    station_name: string | null;
    station_junction: string | null;
    route_nodes: string[];
    route_roads: string[];
    response_minutes: number | null;
    suppression_minutes: number;
    total_minutes: number | null;
    message: string;
  };
  weather_agent?: { id: string; status: string; message: string; proposal: string };
  weather_assessment?: {
    active: boolean;
    severity: 'none' | 'moderate' | 'severe';
    affected_districts: string[];
    flood_closed_roads: string[];
    partial_flood_roads: string[];
    message: string;
  };
  infrastructure_agent?: { id: string; status: string; message: string; proposal: string };
  infrastructure_assessment?: {
    status: 'nominal' | 'stabilized' | 'degraded';
    open_roads_count: number;
    closed_roads_count: number;
    closed_roads: string[];
    affected_facilities: string[];
    resolved_interventions: string[];
    pending_recovery: string[];
    message: string;
  };
  mission_status?: 'succeeded' | 'failed';
  failure_reason?: string | null;
  coordinated: boolean;
  closed_roads: string[];
  flood_closed_roads?: string[];
  congestion_delays?: Record<string, number>;
  flood_delays?: Record<string, number>;
  unavailable_hospitals?: string[];
  fire_incident?: { junction: string; label: string } | null;
  traffic_mitigation_active?: boolean;
  applied_interventions?: string[];
  unresolved_hazards?: string[];
  backup_target: string;
  emergency?: {
    district: EmergencyDistrict;
    junction: string;
    label: string;
  };
  station?: {
    id: string;
    name: string;
    junction: string;
  } | null;
  destination: {
    junction: string;
    hospital: string;
  } | null;
  route: {
    nodes: string[];
    roads: string[];
  };
  mission?: {
    stage1: MissionStage;
    stage2: MissionStage;
  } | null;
  response_minutes?: number | null;
  pickup_minutes?: number | null;
  transport_minutes?: number | null;
  waste_delay_minutes?: number;
  waste_delay_stage?: 'stage1' | 'stage2' | 'none';
  arrival_minutes: number | null;
  agents: AgentReport[];
  events: SimulationEvent[];
  summary: string;
  /** Additive versioned snapshot for modern 2D/3D renderers & future Decision Inspector. */
  snapshot?: CitySnapshotContract;
}

/* -------------------------------------------------------------------------- */
/*  B. Live City Monitor Types (4-Junction Legacy Model — /city, /ws, etc.)   */
/* -------------------------------------------------------------------------- */

/** Map of road ID (e.g. "R1") to endpoint junction pair [start, end] */
export type LegacyRoadsMap = Record<string, [string, string]>;

/** Response from GET /city (legacy 4-junction model) */
export interface LegacyCityResponse {
  junctions?: string[];
  roads: LegacyRoadsMap;
  closed_roads: string[];
  hospitals: Record<string, string>;
  fire_stations?: Record<string, string>;
  electricity: Record<string, number>;
  traffic?: Record<string, number>;
}

/** Response from GET /route */
export interface LegacyRouteResponse {
  route: string[] | null;
  message?: string;
}

/** Response from GET /close/{road} and GET /open/{road} */
export interface LegacyClosedRoadsResponse {
  closed_roads?: string[];
  error?: string;
}

/** Response from GET /traffic/{road}/{cars} */
export interface LegacyTrafficResponse {
  traffic?: Record<string, number>;
  error?: string;
}

/** Response from GET /power/{junction}/{level} */
export interface LegacyPowerResponse {
  electricity?: Record<string, number>;
  shortages?: string[];
  error?: string;
}

/** Response from GET /reset */
export interface LegacyResetResponse {
  message: string;
}

/** Request body for POST /decision (matches backend Decision Pydantic model) */
export interface LegacyDecisionRequest {
  agent: string;
  route: string[];
  reason?: string;
}

/** Response from POST /decision */
export interface LegacyDecisionResponse {
  status: 'accepted' | 'rejected';
  why?: string;
}

/** Message pushed every 2s by WS /ws */
export interface LegacyWebSocketPayload extends LegacyCityResponse {
  traffic: Record<string, number>;
  route: string[] | null;
  decisions: LegacyDecisionRequest[];
}

/* -------------------------------------------------------------------------- */
/*  Shared UI Connection Types                                                */
/* -------------------------------------------------------------------------- */

export type ViewId = 'crisis-simulator' | 'live-monitor';

export type ConnectionState = 'connecting' | 'connected' | 'disconnected' | 'error';
