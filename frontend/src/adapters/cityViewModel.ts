/**
 * Renderer-independent City View Model Adapter.
 *
 * Normalizes the existing 9-junction simulation backend responses
 * (GET /agents/map + POST /agents/run) into a clean domain structure shared by
 * the current 2.5D SVG isometric renderer and the future Three.js 3D renderer.
 *
 * Strictly independent of SVG, Three.js, React, and browser animation APIs.
 * Never fabricates unsupported backend simulation state.
 */

import type {
  AgentDecisionRecordContract,
  AgentMapResponse,
  AgentRunResponse,
  CrisisRecordContract,
  CrisisScenario,
  EmergencyDistrict,
  EmergencyMissionContract,
  SimulationMetricsContract,
} from '../types/city';

export interface CityJunctionVM {
  id: string;
  /** Raw backend coordinate X (renderer transforms to SVG / 3D world space). */
  x: number;
  /** Raw backend coordinate Y (renderer transforms to SVG / 3D world space). */
  y: number;
  isAmbulanceBase: boolean;
  isHospital: boolean;
  isPatientLocation: boolean;
  onStage1Route: boolean;
  onStage2Route: boolean;
  hasOutage: boolean;
}

export interface CityRoadVM {
  id: string;
  start: string;
  end: string;
  minutes: number;
  isClosed: boolean;
  isStage1Route: boolean;
  isStage2Route: boolean;
  /** True when the road is used on at least one active emergency leg. */
  isActiveRoute: boolean;
  /** Waste truck state derived strictly from WasteAgent report (R10 only). */
  wasteState: 'none' | 'cleared' | 'blocked';
}

export interface CityHospitalVM {
  name: string;
  junction: string;
  isDestination: boolean;
  isOutage: boolean;
  hasBackupPower: boolean;
}

export interface CityMissionRouteVM {
  nodes: string[];
  roads: string[];
  minutes: number | null;
}

export interface CityWasteVM {
  visible: boolean;
  cleared: boolean;
  roadId: string;
  message: string;
}

export interface CityCrisisVM {
  isBlackout: boolean;
  closedRoads: string[];
  backupTarget: string;
  northHospitalBackedUp: boolean;
  northHospitalOutage: boolean;
}

/** Decorative non-simulation infrastructure hints (kept separate from real state). */
export interface DecorativeLayerHints {
  ambientTrafficRoadIds: string[];
  districtNames: string[];
}

export interface CityViewModel {
  schemaVersion: string;
  sourceModel: '9-junction-agent-simulator';
  missionId: number;
  junctions: CityJunctionVM[];
  roads: CityRoadVM[];
  hospitals: CityHospitalVM[];
  ambulanceBaseJunction: string;
  emergency: {
    district: EmergencyDistrict;
    junction: string;
    label: string;
  };
  mission: {
    hasResult: boolean;
    stage1: CityMissionRouteVM;
    stage2: CityMissionRouteVM;
    combinedNodes: string[];
    combinedRoads: string[];
  };
  /** Multi-mission collection populated from snapshot.missions when available. */
  missions: EmergencyMissionContract[];
  /** Active structured crises populated from snapshot.crises when available. */
  crises: CrisisRecordContract[];
  /** Structured rule-based agent decisions populated from snapshot.decisions. */
  decisions: AgentDecisionRecordContract[];
  /** Optional snapshot metrics summary. */
  metrics: SimulationMetricsContract | null;
  crisis: CityCrisisVM;
  waste: CityWasteVM;
  decorative: DecorativeLayerHints;
}

const DISTRICT_FALLBACK_JUNCTION: Record<EmergencyDistrict, string> = {
  north: 'A2',
  central: 'B2',
  south: 'C2',
};

const DISTRICT_FALLBACK_LABEL: Record<EmergencyDistrict, string> = {
  north: 'North District',
  central: 'Central District',
  south: 'South District',
};

/** Road R10 is the backend's configured waste conflict road (agents/map_data.py). */
const WASTE_ROAD_ID = 'R10';

export function buildCityViewModel(params: {
  map: AgentMapResponse;
  scenario: CrisisScenario;
  emergencyDistrict: EmergencyDistrict;
  result: AgentRunResponse | null;
  missionId: number;
}): CityViewModel {
  const { map, scenario, emergencyDistrict, result, missionId } = params;

  const isBlackout = result
    ? result.crisis === 'blackout' || result.crisis === 'both'
    : scenario === 'blackout' || scenario === 'both';

  const closedRoads = result
    ? result.closed_roads
    : scenario === 'closure' || scenario === 'both'
      ? ['R1']
      : [];
  const closedSet = new Set(closedRoads);

  const backupTarget = result?.backup_target ?? 'none';
  const northHospitalBackedUp = Boolean(
    result && isBlackout && backupTarget === 'North Hospital',
  );
  const northHospitalOutage = Boolean(
    isBlackout && (!result || backupTarget !== 'North Hospital'),
  );

  // Resolve emergency location from actual backend result or current UI preview
  const matchedLoc = map.emergency_locations?.find(
    (loc) => loc.district === emergencyDistrict,
  );
  const patientJunction =
    result?.emergency?.junction ??
    matchedLoc?.junction ??
    DISTRICT_FALLBACK_JUNCTION[emergencyDistrict];
  const patientLabel =
    result?.emergency?.label ??
    matchedLoc?.label ??
    DISTRICT_FALLBACK_LABEL[emergencyDistrict];

  const primaryMission = result?.snapshot?.missions[0];
  const stage1Nodes =
    primaryMission?.response_route.nodes ?? result?.mission?.stage1.nodes ?? [];
  const stage1Roads =
    primaryMission?.response_route.roads ?? result?.mission?.stage1.roads ?? [];
  const stage2Nodes =
    primaryMission?.transport_route.nodes ?? result?.mission?.stage2.nodes ?? [];
  const stage2Roads =
    primaryMission?.transport_route.roads ?? result?.mission?.stage2.roads ?? [];

  const stage1NodeSet = new Set(stage1Nodes);
  const stage2NodeSet = new Set(stage2Nodes);
  const stage1RoadSet = new Set(stage1Roads);
  const stage2RoadSet = new Set(stage2Roads);
  const combinedRoadSet = new Set(result?.route.roads ?? []);

  // Derive waste truck status strictly from backend WasteAgent report
  const wasteReport = result?.agents.find((a) => a.id === 'waste');
  let waste: CityWasteVM = {
    visible: false,
    cleared: false,
    roadId: WASTE_ROAD_ID,
    message: '',
  };
  if (result && wasteReport) {
    const msg = wasteReport.message.toLowerCase();
    if (msg.includes('obstruct') || msg.includes('remained on')) {
      waste = { visible: true, cleared: false, roadId: WASTE_ROAD_ID, message: wasteReport.message };
    } else if (msg.includes('pulled aside') || msg.includes('clear')) {
      waste = { visible: true, cleared: true, roadId: WASTE_ROAD_ID, message: wasteReport.message };
    }
  }

  const hospitalJunctions = new Set(map.hospitals.map((h) => h.junction));

  const junctions: CityJunctionVM[] = map.junctions.map((j) => ({
    id: j.id,
    x: j.x,
    y: j.y,
    isAmbulanceBase: j.id === map.ambulance_base,
    isHospital: hospitalJunctions.has(j.id),
    isPatientLocation: j.id === patientJunction,
    onStage1Route: stage1NodeSet.has(j.id),
    onStage2Route: stage2NodeSet.has(j.id),
    hasOutage: northHospitalOutage && j.id === 'A3',
  }));

  const roads: CityRoadVM[] = map.roads.map((r) => {
    const isStage1 = stage1RoadSet.has(r.id);
    const isStage2 = stage2RoadSet.has(r.id);
    const isClosed = closedSet.has(r.id);
    const wasteState: CityRoadVM['wasteState'] =
      waste.visible && r.id === waste.roadId
        ? waste.cleared
          ? 'cleared'
          : 'blocked'
        : 'none';

    return {
      id: r.id,
      start: r.start,
      end: r.end,
      minutes: r.minutes,
      isClosed,
      isStage1Route: isStage1,
      isStage2Route: isStage2,
      isActiveRoute: isStage1 || isStage2 || combinedRoadSet.has(r.id),
      wasteState,
    };
  });

  const hospitals: CityHospitalVM[] = map.hospitals.map((h) => ({
    name: h.name,
    junction: h.junction,
    isDestination: result?.destination.junction === h.junction,
    isOutage: h.junction === 'A3' && northHospitalOutage,
    hasBackupPower: h.junction === 'A3' && northHospitalBackedUp,
  }));

  return {
    schemaVersion: result?.snapshot?.schema_version ?? map.schema_version ?? '1.0',
    sourceModel: '9-junction-agent-simulator',
    missionId,
    junctions,
    roads,
    hospitals,
    ambulanceBaseJunction: map.ambulance_base,
    emergency: {
      district: result?.emergency?.district ?? emergencyDistrict,
      junction: patientJunction,
      label: patientLabel,
    },
    mission: {
      hasResult: Boolean(primaryMission || result?.mission),
      stage1: {
        nodes: stage1Nodes,
        roads: stage1Roads,
        minutes:
          primaryMission?.response_route.minutes ??
          result?.mission?.stage1.minutes ??
          null,
      },
      stage2: {
        nodes: stage2Nodes,
        roads: stage2Roads,
        minutes:
          primaryMission?.transport_route.minutes ??
          result?.mission?.stage2.minutes ??
          null,
      },
      combinedNodes: result?.route.nodes ?? [],
      combinedRoads: result?.route.roads ?? [],
    },
    missions: result?.snapshot?.missions ?? [],
    crises: result?.snapshot?.crises ?? [],
    decisions: result?.snapshot?.decisions ?? [],
    metrics: result?.snapshot?.metrics ?? null,
    crisis: {
      isBlackout,
      closedRoads,
      backupTarget,
      northHospitalBackedUp,
      northHospitalOutage,
    },
    waste,
    decorative: {
      // Visual-only ambient cars exclude closed roads and waste-conflict R10
      ambientTrafficRoadIds: roads
        .filter((r) => !r.isClosed && r.id !== WASTE_ROAD_ID)
        .map((r) => r.id),
      districtNames: ['NORTH DISTRICT', 'SOUTH DISTRICT'],
    },
  };
}
