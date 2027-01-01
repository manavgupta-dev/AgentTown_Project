/**
 * STRICTLY SEPARATED DOMAIN TYPES
 *
 * AgentTown's FastAPI backend exposes two distinct city models:
 *  1. Agent Simulation Model (9 junctions, 12 roads): /agents/map, /agents/run
 *  2. Legacy Live City Model (4 junctions, 4 roads): /city, /route, /close, /open,
 *     /traffic, /power, /reset, /decision, /ws
 *
 * Never import or combine types from one model into the other's UI state.
 */

/* -------------------------------------------------------------------------- */
/*  A. AI Crisis Simulator Types (9-Junction Model — /agents/*)               */
/* -------------------------------------------------------------------------- */

export type CrisisScenario = 'normal' | 'blackout' | 'closure' | 'both';

export type EmergencyDistrict = 'north' | 'central' | 'south';

export type AgentId = 'emergency' | 'electricity' | 'traffic' | 'waste';

export type AgentStatus = 'READY' | 'DECIDING' | 'DONE' | 'ERROR';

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
}

export interface SimHospital {
  name: string;
  junction: string;
}

export type SimulationActorId = AgentId | 'coordinator';

export type SimulationSourceModel = '9-junction-agent-simulator';

export interface ContractRoadEdge extends SimRoad {
  status: 'open' | 'closed';
}

export interface ContractFacilityNode {
  id: string;
  kind: 'ambulance_station' | 'hospital';
  name: string;
  junction: string;
  powered: boolean;
  backup_assigned: boolean;
}

export interface CityGraphContract {
  model_id: SimulationSourceModel;
  junctions: SimJunction[];
  roads: ContractRoadEdge[];
  districts: Array<{
    id: EmergencyDistrict;
    label: string;
    junction: string;
  }>;
  facilities: ContractFacilityNode[];
  ambulance_base: string;
  power_infrastructure: string[];
}

export interface CrisisRecordContract {
  id: string;
  type: 'blackout' | 'road_closure';
  severity: 'low' | 'medium' | 'high';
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
    | 'backup_request'
    | 'backup_allocation'
    | 'road_closure_check'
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
  response_minutes: number;
  pickup_minutes: number;
  transport_minutes: number;
  total_mission_minutes: number;
}

export interface CitySnapshotContract {
  schema_version: '2.0';
  source_model: SimulationSourceModel;
  graph: CityGraphContract;
  crises: CrisisRecordContract[];
  missions: EmergencyMissionContract[];
  decisions: AgentDecisionRecordContract[];
  metrics: SimulationMetricsContract;
}

/** Response from GET /agents/map */
export interface AgentMapResponse {
  schema_version?: string;
  source_model?: SimulationSourceModel;
  junctions: SimJunction[];
  roads: SimRoad[];
  hospitals: SimHospital[];
  ambulance_base: string;
  emergency_locations?: SimEmergencyLocation[];
  default_emergency_district?: EmergencyDistrict;
  pickup_minutes?: number;
}

/** Request body for POST /agents/run */
export interface AgentRunRequest {
  crisis: CrisisScenario;
  coordinated: boolean;
  emergency_location?: EmergencyDistrict;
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
  source_model?: SimulationSourceModel;
  crisis: CrisisScenario;
  coordinated: boolean;
  closed_roads: string[];
  backup_target: string;
  emergency?: {
    district: EmergencyDistrict;
    junction: string;
    label: string;
  };
  destination: {
    junction: string;
    hospital: string;
  };
  route: {
    nodes: string[];
    roads: string[];
  };
  mission?: {
    stage1: MissionStage;
    stage2: MissionStage;
  };
  response_minutes?: number;
  pickup_minutes?: number;
  transport_minutes?: number;
  waste_delay_minutes?: number;
  waste_delay_stage?: 'stage1' | 'stage2' | 'none';
  arrival_minutes: number;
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
