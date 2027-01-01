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

/** Response from GET /agents/map */
export interface AgentMapResponse {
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
