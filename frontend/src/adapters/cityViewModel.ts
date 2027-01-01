/**
 * Renderer-independent City View Model Adapter.
 *
 * Normalizes modern multi-agent simulation backend responses
 * (GET /agents/map + POST /agents/run) across both city profiles:
 *   - "classic"  (9 junctions, 12 roads)
 *   - "expanded" (25 junctions, 40 roads)
 * And all 10 centralized crisis presets.
 *
 * Strictly independent of SVG, Three.js, React, and browser animation APIs.
 */

import type {
  AgentDecisionRecordContract,
  AgentMapResponse,
  AgentRunResponse,
  CityProfileId,
  CrisisDefinition,
  CrisisRecordContract,
  CrisisScenario,
  EmergencyDistrict,
  EmergencyMissionContract,
  SimDistrict,
  SimulationMetricsContract,
  SimulationSourceModel,
} from '../types/city';

export interface CityJunctionVM {
  id: string;
  x: number;
  y: number;
  isAmbulanceBase: boolean;
  isHospital: boolean;
  isFireStation: boolean;
  isSubstation: boolean;
  isWasteFacility: boolean;
  isPatientLocation: boolean;
  isFireLocation: boolean;
  onStage1Route: boolean;
  onStage2Route: boolean;
  hasOutage: boolean;
  hasSignal: boolean;
}

export interface CityRoadVM {
  id: string;
  start: string;
  end: string;
  minutes: number;
  classification: string | null;
  district: string | null;
  isClosed: boolean;
  isFloodClosed: boolean;
  congestionDelay: number;
  floodDelay: number;
  isStage1Route: boolean;
  isStage2Route: boolean;
  isActiveRoute: boolean;
  wasteState: 'none' | 'cleared' | 'blocked';
}

export interface CityHospitalVM {
  id: string;
  name: string;
  junction: string;
  district?: string;
  isDestination: boolean;
  isOutage: boolean;
  isUnavailable: boolean;
  hasBackupPower: boolean;
  statusBadge: 'available' | 'limited' | 'full' | 'offline';
}

export interface CityAmbulanceStationVM {
  id: string;
  name: string;
  junction: string;
  district?: string;
  isSelectedDispatch: boolean;
}

export interface CityFireStationVM {
  id: string;
  name: string;
  junction: string;
  district?: string;
  dispatchImplemented: boolean;
}

export interface CitySubstationVM {
  id: string;
  name: string;
  junction: string;
  district?: string;
  isOutage: boolean;
}

export interface CityWasteFacilityVM {
  id: string;
  name: string;
  junction: string;
  district?: string;
  roads: string[];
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
  conflictRoadIds: string[];
  message: string;
}

export interface CityCrisisVM {
  isBlackout: boolean;
  closedRoads: string[];
  floodClosedRoads: string[];
  congestionDelays: Record<string, number>;
  floodDelays: Record<string, number>;
  unavailableHospitals: string[];
  fireIncident: { junction: string; label: string } | null;
  backupTarget: string;
  blackoutAffectedHospitals: string[];
  northHospitalBackedUp: boolean;
  northHospitalOutage: boolean;
  trafficMitigationActive: boolean;
  appliedInterventions: string[];
  unresolvedHazards: string[];
}

export interface DecorativeLayerHints {
  ambientTrafficRoadIds: string[];
  districtNames: string[];
}

export interface CityFireResponseVM {
  active: boolean;
  status:
    | 'standby'
    | 'dispatched'
    | 'responding'
    | 'on_scene'
    | 'contained'
    | 'failed'
    | 'unavailable';
  incidentJunction: string | null;
  incidentLabel: string | null;
  stationId: string | null;
  stationName: string | null;
  stationJunction: string | null;
  routeNodes: string[];
  routeRoads: string[];
  responseMinutes: number | null;
  suppressionMinutes: number;
  totalMinutes: number | null;
  message: string;
  hasValidRoute: boolean;
}

export interface CityViewModel {
  schemaVersion: string;
  profile: CityProfileId;
  sourceModel: SimulationSourceModel;
  missionId: number;
  missionStatus: 'idle' | 'succeeded' | 'failed';
  failureReason: string | null;
  crisisMeta: CrisisDefinition | null;
  junctions: CityJunctionVM[];
  roads: CityRoadVM[];
  hospitals: CityHospitalVM[];
  ambulanceStations: CityAmbulanceStationVM[];
  fireStations: CityFireStationVM[];
  substations: CitySubstationVM[];
  wasteFacilities: CityWasteFacilityVM[];
  signalJunctions: string[];
  districts: SimDistrict[];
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
  missions: EmergencyMissionContract[];
  crises: CrisisRecordContract[];
  decisions: AgentDecisionRecordContract[];
  metrics: SimulationMetricsContract | null;
  crisis: CityCrisisVM;
  waste: CityWasteVM;
  fireResponse: CityFireResponseVM;
  decorative: DecorativeLayerHints;
}

const DISTRICT_FALLBACK_LABEL: Record<EmergencyDistrict, string> = {
  north: 'North District',
  central: 'Central District',
  south: 'South District',
  west: 'West District',
  east: 'East District',
};

export function buildCityViewModel(params: {
  map: AgentMapResponse;
  scenario: CrisisScenario;
  emergencyDistrict: EmergencyDistrict;
  result: AgentRunResponse | null;
  missionId: number;
}): CityViewModel {
  const { map, scenario, emergencyDistrict, missionId } = params;
  const profile: CityProfileId = map.profile ?? 'classic';
  const sourceModel: SimulationSourceModel =
    map.source_model ??
    (profile === 'expanded'
      ? '25-junction-expanded-simulator'
      : '9-junction-agent-simulator');

  // Guard: never overlay a result produced for a different city profile or crisis
  const result =
    params.result &&
    (params.result.profile ?? 'classic') === profile &&
    params.result.crisis === scenario
      ? params.result
      : null;

  const crisisMeta =
    result?.crisis_meta ??
    map.available_crises?.find((c) => c.id === scenario) ??
    null;

  const isBlackout = result
    ? Boolean(crisisMeta?.blackout || result.crisis === 'blackout' || result.crisis === 'both' || result.crisis === 'citywide_disaster')
    : Boolean(crisisMeta?.blackout);

  const closedRoads = result
    ? result.closed_roads
    : crisisMeta?.closed_roads ?? [];
  const floodClosedRoads = result
    ? result.flood_closed_roads ?? []
    : crisisMeta?.flood_closed_roads ?? [];
  const congestionDelays = result
    ? result.congestion_delays ?? {}
    : crisisMeta?.congestion_delays ?? {};
  const floodDelays = result
    ? result.flood_delays ?? {}
    : crisisMeta?.flood_delays ?? {};
  const unavailableHospitals = result
    ? result.unavailable_hospitals ?? []
    : crisisMeta?.unavailable_hospitals ?? [];
  const fireIncident = result
    ? result.fire_incident ?? null
    : crisisMeta?.fire_junction
      ? { junction: crisisMeta.fire_junction, label: crisisMeta.fire_label ?? 'Building Fire' }
      : null;

  const closedSet = new Set(closedRoads);
  const floodClosedSet = new Set(floodClosedRoads);
  const unavailableSet = new Set(unavailableHospitals);

  const affectedHospitalJunctions = new Set(
    map.blackout_affected_hospitals ?? (profile === 'expanded' ? ['A5'] : ['A3']),
  );
  const wasteBlockedRoads =
    crisisMeta?.waste_conflict_roads ??
    map.waste_blocked_roads ??
    (profile === 'expanded' ? ['R15', 'R26'] : ['R10']);
  const wasteBlockedSet = new Set(wasteBlockedRoads);

  const primaryBlackoutHospital = map.hospitals.find((h) =>
    affectedHospitalJunctions.has(h.junction),
  );
  const backupTarget = result?.backup_target ?? 'none';
  const primaryBlackoutBackedUp = Boolean(
    result &&
      isBlackout &&
      primaryBlackoutHospital &&
      backupTarget === primaryBlackoutHospital.name,
  );
  const primaryBlackoutOutage = Boolean(
    isBlackout &&
      primaryBlackoutHospital &&
      (!result || backupTarget !== primaryBlackoutHospital.name),
  );

  const matchedLoc = map.emergency_locations?.find(
    (loc) => loc.district === emergencyDistrict,
  );
  const fallbackLoc = map.emergency_locations?.[0] ?? {
    district: 'central' as EmergencyDistrict,
    label: 'Central District',
    junction: profile === 'expanded' ? 'C3' : 'B2',
  };
  const activeDistrict =
    result?.emergency?.district ?? matchedLoc?.district ?? fallbackLoc.district;
  const patientJunction =
    result?.emergency?.junction ?? matchedLoc?.junction ?? fallbackLoc.junction;
  const patientLabel =
    result?.emergency?.label ??
    matchedLoc?.label ??
    DISTRICT_FALLBACK_LABEL[activeDistrict];

  const missionStatus: CityViewModel['missionStatus'] = !result
    ? 'idle'
    : result.mission_status === 'failed'
      ? 'failed'
      : 'succeeded';

  const primaryMission = result?.snapshot?.missions[0];
  const stage1Nodes =
    missionStatus === 'succeeded'
      ? primaryMission?.response_route.nodes ?? result?.mission?.stage1.nodes ?? []
      : [];
  const stage1Roads =
    missionStatus === 'succeeded'
      ? primaryMission?.response_route.roads ?? result?.mission?.stage1.roads ?? []
      : [];
  const stage2Nodes =
    missionStatus === 'succeeded'
      ? primaryMission?.transport_route.nodes ?? result?.mission?.stage2.nodes ?? []
      : [];
  const stage2Roads =
    missionStatus === 'succeeded'
      ? primaryMission?.transport_route.roads ?? result?.mission?.stage2.roads ?? []
      : [];

  const stage1NodeSet = new Set(stage1Nodes);
  const stage2NodeSet = new Set(stage2Nodes);
  const stage1RoadSet = new Set(stage1Roads);
  const stage2RoadSet = new Set(stage2Roads);
  const combinedRoadSet = new Set(
    missionStatus === 'succeeded' ? result?.route.roads ?? [] : [],
  );

  // Derive waste truck status strictly from backend WasteAgent report
  const wasteReport = result?.agents.find((a) => a.id === 'waste');
  const activeConflictRoads = (result?.route.roads ?? []).filter((rid) =>
    wasteBlockedSet.has(rid),
  );
  let waste: CityWasteVM = {
    visible: false,
    cleared: false,
    roadId: wasteBlockedRoads[0] ?? 'R10',
    conflictRoadIds: [],
    message: '',
  };
  if (result && wasteReport) {
    const msg = wasteReport.message.toLowerCase();
    if (msg.includes('obstruct') || msg.includes('remained on')) {
      waste = {
        visible: true,
        cleared: false,
        roadId: activeConflictRoads[0] ?? wasteBlockedRoads[0] ?? 'R10',
        conflictRoadIds:
          activeConflictRoads.length > 0
            ? activeConflictRoads
            : [...wasteBlockedRoads],
        message: wasteReport.message,
      };
    } else if (msg.includes('pulled aside') || msg.includes('clear')) {
      waste = {
        visible: true,
        cleared: true,
        roadId: activeConflictRoads[0] ?? wasteBlockedRoads[0] ?? 'R10',
        conflictRoadIds:
          activeConflictRoads.length > 0
            ? activeConflictRoads
            : [wasteBlockedRoads[0] ?? 'R10'],
        message: wasteReport.message,
      };
    }
  } else if (!result && crisisMeta?.id === 'waste_crisis') {
    // Preview configured waste crisis obstruction roads honestly before run
    waste = {
      visible: true,
      cleared: false,
      roadId: wasteBlockedRoads[0] ?? 'R10',
      conflictRoadIds: [...wasteBlockedRoads],
      message: 'Preview: waste truck conflicts configured on this corridor.',
    };
  }

  const dispatchJunction = result?.station?.junction ?? map.ambulance_base;
  const stationList =
    map.ambulance_stations && map.ambulance_stations.length > 0
      ? map.ambulance_stations
      : [
          {
            id: `station-${map.ambulance_base.toLowerCase()}`,
            name: 'Ambulance Station',
            junction: map.ambulance_base,
          },
        ];
  const ambulanceStations: CityAmbulanceStationVM[] = stationList.map((st) => ({
    id: st.id,
    name: st.name,
    junction: st.junction,
    district: st.district,
    isSelectedDispatch:
      missionStatus === 'succeeded'
        ? st.junction === dispatchJunction
        : st.junction === map.ambulance_base,
  }));

  const fireStations: CityFireStationVM[] = (map.fire_stations ?? []).map((fs) => ({
    id: fs.id,
    name: fs.name,
    junction: fs.junction,
    district: fs.district,
    dispatchImplemented: Boolean(fs.dispatch_implemented),
  }));

  const substations: CitySubstationVM[] = (map.power_substations ?? []).map(
    (sub, idx) => ({
      id: sub.id,
      name: sub.name,
      junction: sub.junction,
      district: sub.district,
      isOutage: isBlackout && idx === 0 && !primaryBlackoutBackedUp,
    }),
  );

  const wasteFacilities: CityWasteFacilityVM[] = (map.waste_facilities ?? []).map(
    (wf) => ({
      id: wf.id,
      name: wf.name,
      junction: wf.junction,
      district: wf.district,
      roads: wf.roads ?? [],
    }),
  );

  const signalJunctions = map.signal_junctions ?? ['A2', 'B1', 'B2', 'B3', 'C2'];
  const signalSet = new Set(signalJunctions);
  const hospitalJunctions = new Set(map.hospitals.map((h) => h.junction));
  const stationJunctions = new Set(ambulanceStations.map((s) => s.junction));
  const fireJunctions = new Set(fireStations.map((f) => f.junction));
  const subJunctions = new Set(substations.map((s) => s.junction));
  const wasteFacJunctions = new Set(wasteFacilities.map((w) => w.junction));

  const junctions: CityJunctionVM[] = map.junctions.map((j) => ({
    id: j.id,
    x: j.x,
    y: j.y,
    isAmbulanceBase: stationJunctions.has(j.id),
    isHospital: hospitalJunctions.has(j.id),
    isFireStation: fireJunctions.has(j.id),
    isSubstation: subJunctions.has(j.id),
    isWasteFacility: wasteFacJunctions.has(j.id),
    isPatientLocation: j.id === patientJunction,
    isFireLocation: fireIncident?.junction === j.id,
    onStage1Route: stage1NodeSet.has(j.id),
    onStage2Route: stage2NodeSet.has(j.id),
    hasOutage: primaryBlackoutOutage && affectedHospitalJunctions.has(j.id),
    hasSignal: signalSet.has(j.id),
  }));

  const roads: CityRoadVM[] = map.roads.map((r) => {
    const isStage1 = stage1RoadSet.has(r.id);
    const isStage2 = stage2RoadSet.has(r.id);
    const isClosed = closedSet.has(r.id);
    const isWasteRoad = waste.visible && waste.conflictRoadIds.includes(r.id);
    const wasteState: CityRoadVM['wasteState'] = isWasteRoad
      ? waste.cleared
        ? 'cleared'
        : 'blocked'
      : 'none';

    return {
      id: r.id,
      start: r.start,
      end: r.end,
      minutes: r.minutes,
      classification: r.classification ?? null,
      district: r.district ?? null,
      isClosed,
      isFloodClosed: floodClosedSet.has(r.id),
      congestionDelay: congestionDelays[r.id] ?? 0,
      floodDelay: floodDelays[r.id] ?? 0,
      isStage1Route: isStage1,
      isStage2Route: isStage2,
      isActiveRoute: isStage1 || isStage2 || combinedRoadSet.has(r.id),
      wasteState,
    };
  });

  const hospitals: CityHospitalVM[] = map.hospitals.map((h) => {
    const affected = affectedHospitalJunctions.has(h.junction);
    const backedUp = isBlackout && affected && backupTarget === h.name;
    const outage = isBlackout && affected && (!result || backupTarget !== h.name);
    const isUnavailable = unavailableSet.has(h.junction);
    const stateMatch =
      result?.hospital_states_final?.find((s) => s.junction === h.junction) ??
      map.initial_hospitals?.find((s) => s.junction === h.junction);
    const statusBadge: CityHospitalVM['statusBadge'] = outage
      ? 'offline'
      : isUnavailable
        ? 'full'
        : stateMatch?.status_badge ?? 'available';
    return {
      id: h.id ?? `hospital-${h.junction.toLowerCase()}`,
      name: h.name,
      junction: h.junction,
      district: h.district,
      isDestination:
        missionStatus === 'succeeded' && result?.destination?.junction === h.junction,
      isOutage: outage,
      isUnavailable,
      hasBackupPower: backedUp,
      statusBadge,
    };
  });

  const fireRespRaw = result?.fire_response;
  const fireCanRoute = Boolean(
    fireRespRaw &&
      fireRespRaw.active &&
      fireRespRaw.status !== 'failed' &&
      fireRespRaw.status !== 'unavailable' &&
      fireRespRaw.route_nodes.length >= 2 &&
      fireRespRaw.response_minutes !== null,
  );
  const fireResponse: CityFireResponseVM = fireRespRaw
    ? {
        active: fireRespRaw.active,
        status: fireRespRaw.status,
        incidentJunction: fireRespRaw.incident_junction,
        incidentLabel: fireRespRaw.incident_label,
        stationId: fireRespRaw.station_id,
        stationName: fireRespRaw.station_name,
        stationJunction: fireRespRaw.station_junction,
        routeNodes: fireCanRoute ? fireRespRaw.route_nodes : [],
        routeRoads: fireCanRoute ? fireRespRaw.route_roads : [],
        responseMinutes: fireCanRoute ? fireRespRaw.response_minutes : null,
        suppressionMinutes: fireRespRaw.suppression_minutes ?? 0,
        totalMinutes: fireCanRoute ? fireRespRaw.total_minutes : null,
        message: fireRespRaw.message,
        hasValidRoute: fireCanRoute,
      }
    : {
        active: Boolean(fireIncident),
        status: 'standby',
        incidentJunction: fireIncident?.junction ?? null,
        incidentLabel: fireIncident?.label ?? null,
        stationId: null,
        stationName: null,
        stationJunction: null,
        routeNodes: [],
        routeRoads: [],
        responseMinutes: null,
        suppressionMinutes: 0,
        totalMinutes: null,
        message: fireIncident
          ? 'Fire hazard active — run simulation to dispatch Fire & Rescue.'
          : 'No active fire incident.',
        hasValidRoute: false,
      };

  return {
    schemaVersion: result?.snapshot?.schema_version ?? map.schema_version ?? '2.0',
    profile,
    sourceModel,
    missionId,
    missionStatus,
    failureReason: result?.failure_reason ?? null,
    crisisMeta,
    junctions,
    roads,
    hospitals,
    ambulanceStations,
    fireStations,
    substations,
    wasteFacilities,
    signalJunctions,
    districts: map.districts ?? [],
    ambulanceBaseJunction: dispatchJunction,
    emergency: {
      district: activeDistrict,
      junction: patientJunction,
      label: patientLabel,
    },
    mission: {
      hasResult: missionStatus === 'succeeded' && Boolean(primaryMission || result?.mission),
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
      combinedNodes: missionStatus === 'succeeded' ? result?.route.nodes ?? [] : [],
      combinedRoads: missionStatus === 'succeeded' ? result?.route.roads ?? [] : [],
    },
    missions: result?.snapshot?.missions ?? [],
    crises: result?.snapshot?.crises ?? [],
    decisions: result?.snapshot?.decisions ?? [],
    metrics: result?.snapshot?.metrics ?? null,
    crisis: {
      isBlackout,
      closedRoads,
      floodClosedRoads,
      congestionDelays,
      floodDelays,
      unavailableHospitals,
      fireIncident,
      backupTarget,
      blackoutAffectedHospitals: Array.from(affectedHospitalJunctions),
      northHospitalBackedUp: primaryBlackoutBackedUp,
      northHospitalOutage: primaryBlackoutOutage,
      trafficMitigationActive: Boolean(result?.traffic_mitigation_active),
      appliedInterventions: result?.applied_interventions ?? [],
      unresolvedHazards: result?.unresolved_hazards ?? [],
    },
    waste,
    fireResponse,
    decorative: {
      ambientTrafficRoadIds: roads
        .filter((r) => !r.isClosed && !wasteBlockedSet.has(r.id))
        .map((r) => r.id),
      districtNames:
        map.districts?.map((d) => d.label.toUpperCase()) ?? [
          'NORTH DISTRICT',
          'SOUTH DISTRICT',
        ],
    },
  };
}
