from dataclasses import asdict

from agents.base import CityContext
from agents.contracts import (
    AgentDecisionRecord,
    CityGraph,
    CitySnapshot,
    CrisisRecord,
    DistrictInfo,
    EmergencyMission,
    EvaluatedAlternative,
    FacilityNode,
    JunctionNode,
    MissionLeg,
    RoadEdge,
    SCHEMA_VERSION,
    SimulationMetrics,
)
from agents.coordinator import CityCoordinator
from agents.crises import (
    TRAFFIC_MITIGATION_MINUTES,
    compose_custom_crisis,
    effective_road_congestion,
    get_crisis_definition,
)
from agents.electricity import ElectricityAgent
from agents.emergency import EmergencyAgent
from agents.fire import FireRescueAgent
from agents.health import compute_city_health_score
from agents.hospital import (
    DEFAULT_PATIENT_SEVERITY,
    HospitalAgent,
    Reservation,
    resolve_required_pool,
)
from agents.infrastructure import InfrastructureAgent
from agents.map_data import (
    CLASSIC_PROFILE,
    DEFAULT_CITY_PROFILE,
    get_city_map,
    get_city_profile,
)
from agents.traffic import TrafficAgent
from agents.waste import WasteAgent
from agents.weather import WeatherAgent


CRISIS_CONFIGS = CLASSIC_PROFILE.to_crisis_configs()


def get_simulation_map(profile_id: str = DEFAULT_CITY_PROFILE) -> dict:
    return get_city_map(profile_id)


def _build_facilities(
    profile,
    context: CityContext,
    emergency: EmergencyAgent,
    backup_target: str,
) -> list[FacilityNode]:
    facilities: list[FacilityNode] = []
    for st in profile.ambulance_stations:
        facilities.append(
            FacilityNode(
                id=st["id"],
                kind="ambulance_station",
                name=st["name"],
                junction=st["junction"],
                district=st.get("district"),
                powered=True,
                backup_assigned=False,
                operational_status="operational",
                dispatch_implemented=True,
            )
        )
    for hosp in profile.hospitals:
        hj = hosp["junction"]
        powered = emergency.is_hospital_powered(hosp, context, backup_target)
        accepting = emergency.is_hospital_accepting(hosp, context)
        backup_assigned = hosp["name"] == backup_target
        op_status = "operational" if (powered and accepting) else "offline"
        facilities.append(
            FacilityNode(
                id=hosp.get("id", f"hospital-{hj.lower()}"),
                kind="hospital",
                name=hosp["name"],
                junction=hj,
                district=hosp.get("district"),
                powered=powered,
                backup_assigned=backup_assigned,
                operational_status=op_status,
                dispatch_implemented=True,
            )
        )
    for fs in profile.fire_stations:
        facilities.append(
            FacilityNode(
                id=fs["id"],
                kind="fire_station",
                name=fs["name"],
                junction=fs["junction"],
                district=fs.get("district"),
                powered=True,
                backup_assigned=False,
                operational_status="standby_future_agent",
                dispatch_implemented=False,
            )
        )
    for sub in profile.power_substations:
        sub_offline = context.blackout and sub["id"] == profile.blackout_affected_substation
        if profile.id != "classic":
            facilities.append(
                FacilityNode(
                    id=sub["id"],
                    kind="power_substation",
                    name=sub["name"],
                    junction=sub["junction"],
                    district=sub.get("district"),
                    powered=not sub_offline,
                    backup_assigned=False,
                    operational_status="offline" if sub_offline else "operational",
                    dispatch_implemented=False,
                )
            )
    for wf in profile.waste_facilities:
        facilities.append(
            FacilityNode(
                id=wf["id"],
                kind="waste_facility",
                name=wf["name"],
                junction=wf["junction"],
                district=wf.get("district"),
                powered=True,
                backup_assigned=False,
                operational_status="operational",
                dispatch_implemented=False,
            )
        )
    return facilities


def _build_city_graph(
    profile,
    context: CityContext,
    facilities: list[FacilityNode],
    traffic: TrafficAgent,
    backup_target: str,
) -> CityGraph:
    if profile.id == "classic":
        districts_nodes = [
            DistrictInfo(id=dist, label=meta["label"], junction=meta["junction"])
            for dist, meta in profile.emergency_locations.items()
        ]
        power_infra = ["north-district-grid"] if context.blackout else []
    else:
        districts_nodes = []
        for d in profile.districts:
            jset = set(d["junctions"])
            districts_nodes.append(
                DistrictInfo(
                    id=d["id"],
                    label=d["label"],
                    junction=d["junction"],
                    junctions=list(d["junctions"]),
                    roads=[
                        r["id"]
                        for r in profile.roads
                        if r["start"] in jset or r["end"] in jset
                    ],
                    facilities=[f.id for f in facilities if f.district == d["id"]],
                )
            )
        power_infra = [profile.blackout_affected_substation] if context.blackout else []

    roads_payload: list[RoadEdge] = []
    for r in profile.roads:
        rid = r["id"]
        closed = rid in context.closed_roads
        reason: str | None = None
        if rid in context.flood_closed_roads:
            reason = "flood_closed"
        elif closed:
            reason = "closed"
        elif rid in context.flood_delays:
            reason = "partial_flood"
        elif rid in context.congestion_delays:
            reason = "congestion"

        eff_min = None if closed else traffic.road_effective_cost(r, context, backup_target)
        roads_payload.append(
            RoadEdge(
                id=rid,
                start=r["start"],
                end=r["end"],
                minutes=r["minutes"],
                status="closed" if closed else "open",
                classification=r.get("classification"),
                district=r.get("district"),
                has_signal=r.get("has_signal"),
                effective_minutes=eff_min,
                restriction_reason=reason,
            )
        )

    return CityGraph(
        model_id=profile.source_model,
        profile=profile.id,
        junctions=[JunctionNode(id=jid, **coords) for jid, coords in profile.junctions.items()],
        roads=roads_payload,
        districts=districts_nodes,
        facilities=facilities,
        ambulance_base=profile.ambulance_base,
        power_infrastructure=power_infra,
        signal_junctions=[] if profile.id == "classic" else list(profile.signal_junctions),
    )


def _build_crisis_records(profile, cdef) -> list[CrisisRecord]:
    crises: list[CrisisRecord] = []
    if cdef.blackout:
        crises.append(
            CrisisRecord(
                id=f"crisis-blackout-{profile.blackout_district}",
                type="blackout",
                severity="high",
                affected_roads=[],
                affected_junctions=sorted(profile.blackout_affected_hospitals),
                description=profile.blackout_description,
            )
        )
    if cdef.closed_roads:
        sorted_closed = sorted(cdef.closed_roads)
        crises.append(
            CrisisRecord(
                id="crisis-road-closure",
                type="road_closure",
                severity="medium",
                affected_roads=sorted_closed,
                affected_junctions=[],
                description=f"Road(s) closed and excluded from routing: {', '.join(sorted_closed)}.",
            )
        )
    if cdef.flood_closed_roads or cdef.flood_delays:
        flood_roads = sorted(set(cdef.flood_closed_roads) | set(cdef.flood_delays.keys()))
        crises.append(
            CrisisRecord(
                id="crisis-urban-flooding",
                type="urban_flooding",
                severity="high",
                affected_roads=flood_roads,
                affected_junctions=[],
                description=(
                    f"Flooded closed road(s): {', '.join(sorted(cdef.flood_closed_roads)) or 'none'}; "
                    f"slow partial flood: {', '.join(sorted(cdef.flood_delays)) or 'none'}."
                ),
            )
        )
    if cdef.congestion_delays:
        crises.append(
            CrisisRecord(
                id="crisis-traffic-congestion",
                type="traffic_congestion",
                severity="medium",
                affected_roads=sorted(cdef.congestion_delays),
                affected_junctions=[],
                description=f"Congestion delays on: {', '.join(sorted(cdef.congestion_delays))}.",
            )
        )
    if cdef.fire_junction:
        crises.append(
            CrisisRecord(
                id="crisis-building-fire",
                type="building_fire",
                severity="high",
                affected_roads=sorted(cdef.closed_roads),
                affected_junctions=[cdef.fire_junction],
                description=(
                    f"{cdef.fire_label or 'Building fire'} at {cdef.fire_junction}. "
                    "Fire suppression agent is not yet implemented."
                ),
            )
        )
    if cdef.unavailable_hospitals:
        crises.append(
            CrisisRecord(
                id="crisis-hospital-overcapacity",
                type="hospital_overcapacity",
                severity="medium",
                affected_roads=[],
                affected_junctions=sorted(cdef.unavailable_hospitals),
                description=(
                    f"Hospital admission diversion active at: {', '.join(sorted(cdef.unavailable_hospitals))}."
                ),
            )
        )
    if cdef.id == "waste_crisis" or (
        (cdef.id == "citywide_disaster" or "waste_crisis" in cdef.hazard_types)
        and cdef.waste_conflict_roads
    ):
        crises.append(
            CrisisRecord(
                id="crisis-waste-crisis",
                type="waste_crisis",
                severity="medium",
                affected_roads=sorted(cdef.waste_conflict_roads),
                affected_junctions=[],
                description=(
                    f"Waste truck obstructions reported on: {', '.join(sorted(cdef.waste_conflict_roads))}."
                ),
            )
        )
    return crises


def run_agent_simulation(
    crisis_name: str,
    coordinated: bool,
    emergency_location: str | None = None,
    profile_id: str = DEFAULT_CITY_PROFILE,
    patient_severity: str = DEFAULT_PATIENT_SEVERITY,
    *,
    custom_hazards: dict[str, bool] | None = None,
    _override_closed_roads: frozenset[str] | None = None,
    _override_unavailable_hospitals: frozenset[str] | None = None,
    _override_exhausted_icu: frozenset[str] | None = None,
    _override_exhausted_general: frozenset[str] | None = None,
) -> dict:
    profile = get_city_profile(profile_id)
    if crisis_name == "custom":
        if custom_hazards is None:
            raise ValueError("custom_hazards is required when crisis is 'custom'.")
        cdef = compose_custom_crisis(profile, custom_hazards)
    else:
        if custom_hazards is not None:
            raise ValueError("custom_hazards may only be provided when crisis is 'custom'.")
        cdef = get_crisis_definition(profile, crisis_name)
    required_pool = resolve_required_pool(patient_severity)

    location_key = emergency_location or profile.default_emergency_district
    if location_key not in profile.emergency_locations:
        valid = ", ".join(profile.emergency_locations)
        raise ValueError(
            f"Unknown emergency location '{location_key}' for profile '{profile.id}'. Valid options: {valid}."
        )

    blackout = cdef.blackout
    closed_roads = (
        _override_closed_roads
        if _override_closed_roads is not None
        else cdef.all_closed_roads
    )
    unavailable_hospitals = (
        _override_unavailable_hospitals
        if _override_unavailable_hospitals is not None
        else cdef.unavailable_hospitals
    )
    traffic_mitigation_active = bool(coordinated and cdef.traffic_mitigation_enabled)

    loc_meta = profile.emergency_locations[location_key]
    patient_junction = loc_meta["junction"]
    patient_label = loc_meta["label"]
    primary_blackout_hospital = profile.blackout_primary_hospital_name

    # Fresh immutable context per simulation run (zero shared state mutation)
    context = CityContext(
        crisis_name=crisis_name,
        blackout=blackout,
        closed_roads=closed_roads,
        emergency_junction=patient_junction,
        profile=profile,
        congestion_delays=dict(cdef.congestion_delays),
        flood_delays=dict(cdef.flood_delays),
        flood_closed_roads=cdef.flood_closed_roads,
        unavailable_hospitals=unavailable_hospitals,
        fire_junction=cdef.fire_junction,
        traffic_mitigation_active=traffic_mitigation_active,
        patient_severity=patient_severity,
        exhausted_icu_hospitals=_override_exhausted_icu or frozenset(),
        exhausted_general_hospitals=_override_exhausted_general or frozenset(),
    )

    emergency = EmergencyAgent()
    electricity = ElectricityAgent()
    traffic = TrafficAgent()
    waste = WasteAgent()
    hospital_agent = HospitalAgent()
    fire_agent = FireRescueAgent()
    weather_agent = WeatherAgent()
    infra_agent = InfrastructureAgent()
    coordinator = CityCoordinator()

    reports = {
        "emergency": emergency.propose(context),
        "electricity": electricity.propose(context),
        "traffic": traffic.propose(context),
        "waste": waste.propose(context),
    }
    proposals = list(reports.values())

    if coordinated:
        backup_target = coordinator.resolve_backup(
            context, proposals, emergency=emergency, traffic=traffic
        )
    else:
        backup_target = electricity.allocate_independently(proposals)

    # Fresh per-simulation hospital resource states (never mutates shared profiles)
    hosp_states = hospital_agent.init_states(context, backup_target=backup_target)
    hospital_states_initial = [
        hosp_states[h["junction"]].to_dict() for h in profile.hospitals
    ]
    hospital_report = hospital_agent.propose(context)
    reservations: dict[str, Reservation] = {}
    mission_id = "mission-1"

    # Specialized Batch 1 agents (additive, zero duplicated routing penalties)
    fire_response = fire_agent.respond(
        context, backup_target, traffic, fire_label=cdef.fire_label
    )
    fire_report = fire_agent.propose(context)
    fire_report.message = fire_response["message"]

    weather_assessment = weather_agent.assess(context)
    weather_report = weather_agent.propose(context)

    infra_assessment = infra_agent.assess(
        context, backup_target, fire_response=fire_response
    )
    infra_report = infra_agent.propose(context)
    infra_report.message = infra_assessment["message"]

    # Track actual applied interventions & unresolved hazards honestly
    applied_interventions: list[str] = []
    unresolved_hazards: list[str] = []
    if cdef.fire_junction:
        unresolved_hazards.append(
            f"{cdef.fire_label or 'Building fire'} at {cdef.fire_junction} (no Fire & Rescue Agent yet)"
        )
    if unavailable_hospitals:
        unresolved_hazards.append(
            f"Hospital admission diversion active: {', '.join(sorted(unavailable_hospitals))}"
        )
    if cdef.flood_closed_roads:
        unresolved_hazards.append(
            f"Flooded impassable road(s): {', '.join(sorted(cdef.flood_closed_roads))}"
        )
    if traffic_mitigation_active and cdef.congestion_delays:
        applied_interventions.append(
            f"Traffic signal timing reduced congestion by {TRAFFIC_MITIGATION_MINUTES} min/road"
        )
    if blackout and backup_target != "none":
        applied_interventions.append(
            f"Backup power allocated to {backup_target}"
        )

    # Stage 1: Best reachable ambulance station -> Patient location
    station_choice = emergency.choose_station(context, backup_target, traffic)
    hospital_choice = (
        emergency.choose_hospital(context, backup_target, traffic)
        if station_choice is not None
        else None
    )

    # ------------------------------------------------------------------
    # HONEST MISSION FAILURE HANDLING (unreachable patient or hospital)
    # ------------------------------------------------------------------
    if station_choice is None or hospital_choice is None:
        failure_reason = (
            f"No open route from any ambulance station to {patient_label} ({patient_junction})."
            if station_choice is None
            else f"No reachable, powered, accepting hospital with available {required_pool.upper()} beds from {patient_label} ({patient_junction})."
        )
        hospital_evaluations_fail = []
        for hosp in profile.hospitals:
            st_h = hosp_states[hosp["junction"]]
            elig, rcode, rtext = hospital_agent.evaluate_eligibility(st_h, required_pool)
            hr = (
                traffic.find_route(hosp["junction"], context, backup_target, start=patient_junction)
                if elig and station_choice is not None
                else None
            )
            if elig and hr is None:
                elig = False
                rcode = "no_route"
                rtext = f"Unavailable: no open route from {patient_junction} to {st_h.name}."
            hospital_evaluations_fail.append(
                {
                    "hospital_id": st_h.id,
                    "hospital_name": st_h.name,
                    "junction": st_h.junction,
                    "eligible": elig,
                    "selected": False,
                    "reason_code": rcode,
                    "reason_text": rtext,
                    "travel_minutes": hr[2] if hr is not None else None,
                    "required_pool": required_pool,
                    "available_required_beds": st_h.pool(required_pool).available,
                    "status_badge": st_h.status_badge,
                }
            )
        hospital_report.status = "DONE"
        hospital_report.message = f"No eligible hospital could accept a {patient_severity.upper()} ({required_pool.upper()}) patient."
        failed_reservation = Reservation(
            mission_id=mission_id,
            hospital_id="",
            hospital_name="",
            hospital_junction="",
            required_resource=required_pool,
            status="rejected",
            reason=failure_reason,
        )
        unresolved_hazards.append(failure_reason)
        reports["emergency"].status = "ERROR"
        reports["emergency"].message = f"Mission failed: {failure_reason}"
        reports["traffic"].message = (
            "No valid safe route available under current closures and restrictions."
        )
        facilities = _build_facilities(profile, context, emergency, backup_target)
        city_graph = _build_city_graph(profile, context, facilities, traffic, backup_target)
        city_graph.ambulance_base = profile.ambulance_base
        crises = _build_crisis_records(profile, cdef)
        events = [
            {"time": 0, "message": f"Medical emergency reported in {patient_label} ({patient_junction})."},
            {"time": 1, "message": f"Mission failed: {failure_reason}"},
        ]
        fail_dec = AgentDecisionRecord(
            id="dec-1",
            sequence=1,
            source_agent="emergency",
            target_agent=None,
            decision_type="mission_summary",
            summary=f"Mission failed: {failure_reason}",
            input_facts={
                "crisis": crisis_name,
                "patient_junction": patient_junction,
                "patient_severity": patient_severity,
                "required_resource": required_pool,
                "closed_roads": sorted(closed_roads),
                "unavailable_hospitals": sorted(unavailable_hospitals),
            },
            selected_action="abort_unreachable_mission",
            reason=failure_reason,
            affected_roads=sorted(closed_roads),
            outcome="failed",
        )
        powered_count = sum(1 for f in facilities if f.kind == "hospital" and f.powered)
        final_states_fail = [
            hosp_states[h["junction"]].to_dict() for h in profile.hospitals
        ]
        health_score_fail = compute_city_health_score(
            total_roads=len(profile.roads),
            closed_roads_count=len(closed_roads),
            total_hospitals=len(profile.hospitals),
            powered_hospitals_count=powered_count,
            blackout=blackout,
            backup_target=backup_target,
            hospital_states_final=final_states_fail,
            required_resource=required_pool,
            mission_status="failed",
            total_mission_minutes=None,
            unresolved_hazards=unresolved_hazards,
            fire_status=fire_response["status"],
        )
        snapshot = CitySnapshot(
            schema_version=SCHEMA_VERSION,
            source_model=profile.source_model,
            profile=profile.id,
            graph=city_graph,
            crises=crises,
            missions=[],
            decisions=[fail_dec],
            metrics=SimulationMetrics(
                active_crises_count=len(crises),
                closed_roads_count=len(closed_roads),
                powered_hospitals_count=powered_count,
                total_hospitals_count=len(profile.hospitals),
                waste_delay_minutes=0,
                response_minutes=None,
                pickup_minutes=None,
                transport_minutes=None,
                total_mission_minutes=None,
                mission_status="failed",
                health_score=health_score_fail["score"],
            ),
        )
        return {
            "schema_version": SCHEMA_VERSION,
            "profile": profile.id,
            "source_model": profile.source_model,
            "crisis": crisis_name,
            "crisis_meta": cdef.to_public_dict(),
            "patient_severity": patient_severity,
            "required_resource": required_pool,
            "hospital_agent": asdict(hospital_report),
            "hospital_states_initial": hospital_states_initial,
            "hospital_states_final": final_states_fail,
            "hospital_evaluations": hospital_evaluations_fail,
            "reservation": failed_reservation.to_dict(),
            "fire_agent": asdict(fire_report),
            "fire_response": fire_response,
            "weather_agent": asdict(weather_report),
            "weather_assessment": weather_assessment,
            "infrastructure_agent": asdict(infra_report),
            "infrastructure_assessment": infra_assessment,
            "health_score": health_score_fail,
            "mission_status": "failed",
            "failure_reason": failure_reason,
            "coordinated": coordinated,
            "closed_roads": sorted(closed_roads),
            "flood_closed_roads": sorted(cdef.flood_closed_roads),
            "congestion_delays": dict(sorted(cdef.congestion_delays.items())),
            "flood_delays": dict(sorted(cdef.flood_delays.items())),
            "unavailable_hospitals": sorted(unavailable_hospitals),
            "fire_incident": (
                {"junction": cdef.fire_junction, "label": cdef.fire_label or "Building Fire"}
                if cdef.fire_junction
                else None
            ),
            "traffic_mitigation_active": traffic_mitigation_active,
            "applied_interventions": applied_interventions,
            "unresolved_hazards": unresolved_hazards,
            "backup_target": backup_target,
            "emergency": {
                "district": location_key,
                "junction": patient_junction,
                "label": patient_label,
            },
            "station": None,
            "destination": None,
            "route": {"nodes": [], "roads": []},
            "mission": None,
            "response_minutes": None,
            "pickup_minutes": None,
            "transport_minutes": None,
            "waste_delay_minutes": 0,
            "waste_delay_stage": "none",
            "arrival_minutes": None,
            "agents": [asdict(reports[name]) for name in ("emergency", "electricity", "traffic", "waste")],
            "events": events,
            "summary": f"Mission failed: {failure_reason}",
            "snapshot": snapshot.model_dump(),
        }

    # ------------------------------------------------------------------
    # SUCCESSFUL TWO-STAGE MISSION
    # ------------------------------------------------------------------
    selected_station, stage1 = station_choice
    station_id = selected_station["id"]
    station_name = selected_station["name"]
    station_junction = selected_station["junction"]
    stage1_nodes, stage1_roads, stage1_raw_minutes = stage1

    destination, hospital_name, stage2 = hospital_choice
    stage2_nodes, stage2_roads, stage2_raw_minutes = stage2

    # Hospital Agent reservation -> admission lifecycle (duplicate & overflow safe)
    dest_state = hosp_states[destination]
    reservation = hospital_agent.reserve(
        dest_state, mission_id, required_pool, reservations
    )
    if reservation.status != "reserved":
        raise ValueError(f"Hospital reservation failed: {reservation.reason}")
    hospital_agent.admit(dest_state, reservation)

    hospital_evaluations = []
    for hosp in profile.hospitals:
        st_h = hosp_states[hosp["junction"]]
        # Evaluate eligibility against pre-admission initial capacity
        init_h = next(
            (x for x in hospital_states_initial if x["junction"] == hosp["junction"]),
            st_h.to_dict(),
        )
        elig, rcode, rtext = hospital_agent.evaluate_eligibility(
            hospital_agent.init_states(context, backup_target=backup_target)[hosp["junction"]],
            required_pool,
        )
        hr = (
            traffic.find_route(hosp["junction"], context, backup_target, start=patient_junction)
            if elig
            else None
        )
        if elig and hr is None:
            elig = False
            rcode = "no_route"
            rtext = f"Unavailable: no open route from {patient_junction} to {st_h.name}."
        hospital_evaluations.append(
            {
                "hospital_id": st_h.id,
                "hospital_name": st_h.name,
                "junction": st_h.junction,
                "eligible": elig,
                "selected": hosp["junction"] == destination,
                "reason_code": rcode,
                "reason_text": rtext,
                "travel_minutes": hr[2] if hr is not None else None,
                "required_pool": required_pool,
                "available_required_beds": init_h[required_pool]["available"],
                "status_badge": st_h.status_badge,
            }
        )

    hospital_report.status = "DONE"
    hospital_report.message = (
        f"Reserved and admitted 1 {required_pool.upper()} patient ({patient_severity}) "
        f"at {hospital_name} ({dest_state.pool(required_pool).occupied}/{dest_state.pool(required_pool).total} occupied)."
    )
    hospital_report.proposal = (
        f"Allocated {required_pool.upper()} bed at {hospital_name}; "
        f"{dest_state.pool(required_pool).available} remaining."
    )
    hospital_states_final = [
        hosp_states[h["junction"]].to_dict() for h in profile.hospitals
    ]

    # Waste delay evaluated ONCE across the combined mission corridor
    corridor_roads = list(dict.fromkeys(stage1_roads + stage2_roads))
    waste_report, waste_delay = waste.act(
        coordinated,
        corridor_roads,
        blocked_roads=cdef.waste_conflict_roads,
        delay_minutes=cdef.waste_delay_minutes,
    )
    reports["waste"] = waste_report

    if coordinated and cdef.waste_conflict_roads.intersection(corridor_roads):
        applied_interventions.append("Waste Agent cleared emergency corridor")
    elif waste_delay > 0:
        conflict_list = sorted(cdef.waste_conflict_roads.intersection(corridor_roads))
        unresolved_hazards.append(
            f"Waste truck obstruction on {', '.join(conflict_list)} (+{waste_delay} min)"
        )

    waste_delay_stage = "none"
    stage1_waste_delay = 0
    stage2_waste_delay = 0
    if waste_delay > 0:
        if cdef.waste_conflict_roads.intersection(stage1_roads):
            waste_delay_stage = "stage1"
            stage1_waste_delay = waste_delay
        elif cdef.waste_conflict_roads.intersection(stage2_roads):
            waste_delay_stage = "stage2"
            stage2_waste_delay = waste_delay

    response_minutes = stage1_raw_minutes + stage1_waste_delay
    pickup_minutes = profile.pickup_minutes
    transport_minutes = stage2_raw_minutes + stage2_waste_delay
    arrival_minutes = response_minutes + pickup_minutes + transport_minutes

    combined_nodes = stage1_nodes + stage2_nodes[1:]
    combined_roads = stage1_roads + stage2_roads

    # Exact Classic/Expanded wording preserved for the 4 original presets
    if blackout and coordinated:
        if backup_target == primary_blackout_hospital:
            reports["electricity"].message = (
                f"Backup unit assigned to {primary_blackout_hospital} to minimize total mission time."
            )
            reports["traffic"].message = (
                "Signals remain dark during blackout; routed both legs around closed roads."
            )
        else:
            reports["electricity"].message = (
                f"Backup unit assigned to traffic signals; {hospital_name} stayed powered on the grid."
            )
            reports["traffic"].message = (
                f"Traffic signals restored; calculated fastest routes to patient and {hospital_name}."
            )
    elif blackout:
        reports["electricity"].message = (
            "Acting independently, assigned backup power to traffic signals."
        )
        reports["traffic"].message = (
            f"Signals restored; routed to patient and {hospital_name}."
        )
    elif cdef.congestion_delays and traffic_mitigation_active:
        reports["traffic"].message = (
            f"Signal timing reduced congestion (-{TRAFFIC_MITIGATION_MINUTES}m/road); calculated fastest routes."
        )
    elif cdef.congestion_delays:
        reports["traffic"].message = (
            f"Congestion increased travel time on {', '.join(sorted(cdef.congestion_delays))}; routed via best open path."
        )
    elif cdef.flood_closed_roads:
        reports["traffic"].message = (
            f"Avoided flooded closed road(s) {', '.join(sorted(cdef.flood_closed_roads))}; calculated safe detours."
        )
    elif closed_roads:
        closed_names = ", ".join(sorted(closed_roads))
        reports["traffic"].message = (
            f"{closed_names} is closed. Calculated detours for both mission stages."
        )
    else:
        reports["traffic"].message = (
            "Calculated fastest open routes for patient pickup and hospital transport."
        )

    reports["emergency"].message = (
        f"Patient in {patient_label} picked up and transported to {hospital_name} "
        f"({arrival_minutes} min total)."
    )

    dispatch_label = (
        f"Ambulance dispatched from station ({station_junction})."
        if profile.id == "classic"
        else f"Ambulance dispatched from {station_name} ({station_junction})."
    )
    events = [
        {
            "time": 0,
            "message": f"Medical emergency reported in {patient_label} ({patient_junction}).",
        },
        {
            "time": 1,
            "message": dispatch_label,
        },
    ]

    if cdef.fire_junction:
        events.append(
            {
                "time": 2,
                "message": f"{cdef.fire_label or 'Building fire'} reported at {cdef.fire_junction}; safety restrictions applied.",
            }
        )
    if unavailable_hospitals:
        events.append(
            {
                "time": 2,
                "message": f"Hospital admission diversion active at {', '.join(sorted(unavailable_hospitals))}.",
            }
        )
    if blackout and coordinated:
        events.append(
            {
                "time": 2,
                "message": "Emergency and Traffic request the single mobile backup unit.",
            }
        )
        if backup_target == primary_blackout_hospital:
            events.append(
                {
                    "time": 3,
                    "message": f"Coordinator allocates backup power to {primary_blackout_hospital} based on total mission time.",
                }
            )
        else:
            events.append(
                {
                    "time": 3,
                    "message": f"Coordinator allocates backup power to traffic signals; {hospital_name} is already powered.",
                }
            )
    elif blackout:
        events.append(
            {
                "time": 2,
                "message": "Without coordination, Electricity assigns backup power to traffic signals.",
            }
        )

    if traffic_mitigation_active and cdef.congestion_delays:
        events.append(
            {
                "time": 3,
                "message": f"Traffic coordinates signal timing to reduce congestion by {TRAFFIC_MITIGATION_MINUTES}m/road.",
            }
        )
    elif closed_roads:
        closed_names = ", ".join(sorted(closed_roads))
        events.append(
            {
                "time": 3,
                "message": f"Traffic detects {closed_names} closed and calculates safe detours.",
            }
        )

    stage1_route_text = ", ".join(stage1_roads) if stage1_roads else "direct"
    stage2_route_text = ", ".join(stage2_roads) if stage2_roads else "direct"

    events.append(
        {
            "time": 4,
            "message": f"Safe route calculated: {stage1_route_text} to patient, then {stage2_route_text} to {hospital_name}.",
        }
    )

    if coordinated:
        events.append(
            {
                "time": 5,
                "message": "Waste clears the ambulance corridor; Traffic confirms both stages.",
            }
        )
    elif waste_delay > 0:
        conflict_roads = ", ".join(
            sorted(cdef.waste_conflict_roads.intersection(corridor_roads))
        )
        events.append(
            {
                "time": 5,
                "message": f"Waste truck remained on {conflict_roads} and added a {waste_delay} min delay.",
            }
        )

    events.extend(
        [
            {
                "time": 6,
                "message": f"Patient reached at {patient_label} ({response_minutes} min response).",
            },
            {
                "time": 7,
                "message": f"Patient picked up ({pickup_minutes} min loading). Transporting to {hospital_name}.",
            },
            {
                "time": 8,
                "message": f"Patient arrived at {hospital_name}. Total mission time: {arrival_minutes} min.",
            },
        ]
    )

    events.sort(key=lambda item: item["time"])

    facilities = _build_facilities(profile, context, emergency, backup_target)
    city_graph = _build_city_graph(profile, context, facilities, traffic, backup_target)
    city_graph.ambulance_base = station_junction
    crises = _build_crisis_records(profile, cdef)

    # Alternatives for structured decision inspector
    backup_alternatives: list[EvaluatedAlternative] = []
    if blackout:
        for option in (primary_blackout_hospital, "traffic signals"):
            sc = emergency.choose_station(context, option, traffic)
            hc = emergency.choose_hospital(context, option, traffic)
            if sc is not None and hc is not None:
                opt_total = sc[1][2] + pickup_minutes + hc[2][2]
                backup_alternatives.append(
                    EvaluatedAlternative(
                        label=f"Power {primary_blackout_hospital}" if option == primary_blackout_hospital else "Power Traffic Signals",
                        option=option,
                        total_minutes=opt_total,
                        reachable=True,
                        selected=(option == backup_target),
                        reason=(
                            f"Keeps {primary_blackout_hospital} powered (signals +2m/road); total {opt_total}m via {hc[1]}."
                            if option == primary_blackout_hospital
                            else f"Restores signals (0m delay); routes via powered {hc[1]} ({opt_total}m)."
                        ),
                    )
                )
            else:
                backup_alternatives.append(
                    EvaluatedAlternative(
                        label=f"Power {primary_blackout_hospital}" if option == primary_blackout_hospital else "Power Traffic Signals",
                        option=option,
                        total_minutes=None,
                        reachable=False,
                        selected=(option == backup_target),
                        reason="No reachable powered accepting hospital under this allocation.",
                    )
                )

    station_alternatives: list[EvaluatedAlternative] = []
    if len(profile.ambulance_stations) > 1:
        for st in profile.ambulance_stations:
            sr = traffic.find_route(
                patient_junction, context, backup_target, start=st["junction"]
            )
            if sr is None:
                station_alternatives.append(
                    EvaluatedAlternative(
                        label=st["name"],
                        option=st["junction"],
                        total_minutes=None,
                        reachable=False,
                        selected=False,
                        reason="No open route to patient location.",
                    )
                )
            else:
                station_alternatives.append(
                    EvaluatedAlternative(
                        label=st["name"],
                        option=st["junction"],
                        total_minutes=sr[2],
                        reachable=True,
                        selected=(st["junction"] == station_junction),
                        reason=f"Reachable in {sr[2]} min via {', '.join(sr[1])}.",
                    )
                )

    hospital_alternatives: list[EvaluatedAlternative] = []
    for hosp in profile.hospitals:
        hj = hosp["junction"]
        ineligible = emergency.hospital_ineligibility_reason(hosp, context, backup_target)
        if ineligible is not None:
            hospital_alternatives.append(
                EvaluatedAlternative(
                    label=hosp["name"],
                    option=hj,
                    total_minutes=None,
                    reachable=False,
                    selected=False,
                    reason=ineligible,
                )
            )
            continue
        hr = traffic.find_route(hj, context, backup_target, start=patient_junction)
        if hr is None:
            hospital_alternatives.append(
                EvaluatedAlternative(
                    label=hosp["name"],
                    option=hj,
                    total_minutes=None,
                    reachable=False,
                    selected=False,
                    reason="Unavailable: no open road route from patient location.",
                )
            )
        else:
            hospital_alternatives.append(
                EvaluatedAlternative(
                    label=hosp["name"],
                    option=hj,
                    total_minutes=hr[2],
                    reachable=True,
                    selected=(hj == destination),
                    reason=f"Reachable in {hr[2]} min via {', '.join(hr[1])}.",
                )
            )

    decisions: list[AgentDecisionRecord] = []
    seq = 1

    def add_decision(**kwargs) -> None:
        nonlocal seq
        decisions.append(AgentDecisionRecord(id=f"dec-{seq}", sequence=seq, **kwargs))
        seq += 1

    if len(profile.ambulance_stations) > 1:
        add_decision(
            source_agent="emergency",
            target_agent=None,
            decision_type="station_selection",
            summary=f"Selected {station_name} ({station_junction}) as fastest reachable EMS base.",
            input_facts={
                "profile": profile.id,
                "patient_junction": patient_junction,
                "candidate_stations": [s["junction"] for s in profile.ambulance_stations],
            },
            selected_action=f"select_station:{station_junction}",
            reason="Lowest Stage 1 Dijkstra travel time (tie-breaker preserves station list order).",
            affected_roads=stage1_roads,
            affected_facilities=[station_id],
            alternatives=station_alternatives,
            outcome=f"Dispatch station set to {station_name}.",
        )

    add_decision(
        source_agent="emergency",
        target_agent=None,
        decision_type="emergency_dispatch",
        summary=f"Dispatched ambulance from {station_junction} for patient in {patient_label} ({patient_junction}).",
        input_facts={
            "crisis": crisis_name,
            "emergency_district": location_key,
            "patient_junction": patient_junction,
            "ambulance_base": station_junction,
        },
        selected_action="dispatch_ambulance",
        reason="Active medical emergency requires two-stage response and hospital transport.",
        affected_facilities=[station_id],
        outcome=f"Mission dispatched toward {patient_junction}.",
    )

    if blackout:
        affected_hosp_ids = [
            h.get("id", f"hospital-{h['junction'].lower()}")
            for h in profile.hospitals
            if h["junction"] in profile.blackout_affected_hospitals
        ]
        if coordinated:
            add_decision(
                source_agent="emergency",
                target_agent="coordinator",
                decision_type="backup_request",
                summary="Requested backup power to keep a hospital operational.",
                input_facts={"blackout": True, "patient_junction": patient_junction},
                selected_action="request_hospital_backup",
                reason=f"{primary_blackout_hospital} loses grid power during blackout without backup allocation.",
                affected_facilities=affected_hosp_ids,
            )
            add_decision(
                source_agent="traffic",
                target_agent="coordinator",
                decision_type="backup_request",
                summary="Requested backup power to restore traffic signals.",
                input_facts={"blackout": True, "signal_delay_per_road": 2},
                selected_action="request_signal_backup",
                reason="Dark signals add +2 min per road segment during blackout.",
            )
            add_decision(
                source_agent="coordinator",
                target_agent="electricity",
                decision_type="backup_allocation",
                summary=f"Allocated mobile backup unit to {backup_target}.",
                input_facts={
                    "coordinated": True,
                    "blackout": True,
                    "patient_junction": patient_junction,
                    "closed_roads": sorted(closed_roads),
                },
                selected_action=f"allocate_backup:{backup_target}",
                reason=(
                    f"Selected option minimizes total two-stage mission time "
                    f"(tie-breaker favors {primary_blackout_hospital} to keep both hospitals operational)."
                    if profile.id == "classic"
                    else f"Selected option minimizes total two-stage mission time "
                    f"(tie-breaker favors {primary_blackout_hospital} to keep all hospitals operational)."
                ),
                affected_facilities=(
                    affected_hosp_ids if backup_target == primary_blackout_hospital else []
                ),
                alternatives=backup_alternatives,
                outcome=f"Backup assigned to {backup_target}.",
            )
        else:
            add_decision(
                source_agent="electricity",
                target_agent="traffic",
                decision_type="backup_allocation",
                summary="Independently assigned mobile backup unit to traffic signals.",
                input_facts={"coordinated": False, "blackout": True},
                selected_action="allocate_backup:traffic signals",
                reason="Without coordination, Electricity satisfied Traffic's signal backup request.",
                alternatives=backup_alternatives,
                outcome=f"Signals restored; {primary_blackout_hospital} left unpowered.",
            )

    if cdef.congestion_delays:
        add_decision(
            source_agent="traffic",
            target_agent="coordinator" if coordinated else None,
            decision_type="congestion_mitigation",
            summary=(
                f"Mitigated congestion on {', '.join(sorted(cdef.congestion_delays))} (-{TRAFFIC_MITIGATION_MINUTES}m/road)."
                if traffic_mitigation_active
                else f"No congestion mitigation active; applied full delays on {', '.join(sorted(cdef.congestion_delays))}."
            ),
            input_facts={
                "congested_roads": sorted(cdef.congestion_delays),
                "mitigation_minutes": TRAFFIC_MITIGATION_MINUTES if traffic_mitigation_active else 0,
            },
            selected_action="signal_timing_mitigation" if traffic_mitigation_active else "no_mitigation",
            reason=(
                "Coordinated signal timing reduces active congestion delays (floor 0 min)."
                if traffic_mitigation_active
                else "Independent mode applies unmodified congestion travel penalties."
            ),
            affected_roads=sorted(cdef.congestion_delays),
        )

    if cdef.flood_closed_roads or cdef.flood_delays:
        add_decision(
            source_agent="traffic",
            target_agent="emergency",
            decision_type="flood_check",
            summary="Applied flood road closures and partial flooding travel delays.",
            input_facts={
                "flood_closed_roads": sorted(cdef.flood_closed_roads),
                "partial_flood_roads": sorted(cdef.flood_delays),
            },
            selected_action="avoid_flood_hazards",
            reason="Severely flooded roads are impassable; partially flooded roads carry additive delay penalties.",
            affected_roads=sorted(set(cdef.flood_closed_roads) | set(cdef.flood_delays)),
        )

    if cdef.fire_junction:
        add_decision(
            source_agent="traffic",
            target_agent="emergency",
            decision_type="fire_hazard_check",
            summary=f"Applied safety perimeter restrictions for {cdef.fire_label or 'building fire'} at {cdef.fire_junction}.",
            input_facts={
                "fire_junction": cdef.fire_junction,
                "closed_roads": sorted(cdef.closed_roads),
            },
            selected_action="apply_fire_perimeter",
            reason="Fire stations are infrastructure only; no fire suppression agent is implemented yet.",
            affected_roads=sorted(cdef.closed_roads),
        )

    if closed_roads:
        sorted_closed = sorted(closed_roads)
        add_decision(
            source_agent="traffic",
            target_agent="coordinator" if coordinated else None,
            decision_type="road_closure_check",
            summary=f"Excluded closed road(s) {', '.join(sorted_closed)} from routing.",
            input_facts={"closed_roads": sorted_closed},
            selected_action="exclude_closed_roads",
            reason="Blocked roads are impassable and omitted from Dijkstra graph traversal.",
            affected_roads=sorted_closed,
        )

    add_decision(
        source_agent="traffic",
        target_agent="emergency",
        decision_type="route_calculation",
        summary=f"Calculated Stage 1 ({stage1_route_text}) and Stage 2 ({stage2_route_text}).",
        input_facts={
            "start_junction": station_junction,
            "patient_junction": patient_junction,
            "destination_junction": destination,
            "signal_delay_active": blackout and backup_target != "traffic signals",
        },
        selected_action="dijkstra_two_stage_route",
        reason="Shortest accessible path weighted by base minutes + signal + congestion + flood delays.",
        affected_roads=corridor_roads,
        outcome=f"Base route minutes: stage1={stage1_raw_minutes}m, stage2={stage2_raw_minutes}m.",
    )

    add_decision(
        source_agent="emergency",
        target_agent=None,
        decision_type="hospital_selection",
        summary=f"Selected {hospital_name} ({destination}) for patient transport.",
        input_facts={
            "patient_junction": patient_junction,
            "backup_target": backup_target,
            "blackout": blackout,
        },
        selected_action=f"select_hospital:{destination}",
        reason=(
            "Fastest reachable powered accepting hospital from patient location "
            "(deterministic tie-breaker preserves hospital list order)."
        ),
        affected_roads=stage2_roads,
        affected_facilities=[f"hospital-{destination.lower()}"],
        alternatives=hospital_alternatives,
        outcome=f"Destination set to {hospital_name}.",
    )

    add_decision(
        source_agent="waste",
        target_agent="coordinator" if coordinated else None,
        decision_type="waste_corridor",
        summary=waste_report.message,
        input_facts={
            "coordinated": coordinated,
            "corridor_roads": corridor_roads,
            "waste_conflict_roads": sorted(cdef.waste_conflict_roads),
        },
        selected_action="clear_corridor" if coordinated else "no_coordination_instruction",
        reason=(
            "Coordinated mode directs trucks to clear the emergency corridor."
            if coordinated
            else "No shared emergency instruction received in independent mode."
        ),
        affected_roads=sorted(cdef.waste_conflict_roads.intersection(corridor_roads)),
        outcome=f"Waste delay: {waste_delay} min (stage: {waste_delay_stage}).",
    )

    if blackout and coordinated:
        if backup_target == primary_blackout_hospital:
            summary = f"Agents powered {primary_blackout_hospital}, picked up the patient in {patient_label}, and arrived in {arrival_minutes} min."
        else:
            summary = f"Coordinator powered traffic signals and routed the {patient_label} patient to powered {hospital_name} in {arrival_minutes} min."
    elif blackout:
        delay_note = " with a waste delay" if waste_delay > 0 else ""
        summary = f"Without coordination, signals got backup power and the patient was routed to {hospital_name}{delay_note} ({arrival_minutes} min)."
    elif closed_roads:
        delay_note = " (with waste delay)" if waste_delay > 0 else ""
        summary = f"Traffic detoured around closed roads for the {patient_label} mission{delay_note} ({arrival_minutes} min)."
    else:
        delay_note = " (with waste delay)" if waste_delay > 0 else ""
        summary = f"Patient in {patient_label} picked up and transported to {hospital_name}{delay_note} ({arrival_minutes} min)."

    add_decision(
        source_agent="emergency",
        target_agent=None,
        decision_type="mission_summary",
        summary=summary,
        input_facts={
            "response_minutes": response_minutes,
            "pickup_minutes": pickup_minutes,
            "transport_minutes": transport_minutes,
            "waste_delay_minutes": waste_delay,
            "total_mission_minutes": arrival_minutes,
        },
        selected_action="complete_mission_plan",
        reason="Planned mission totals equal response + pickup + transport (waste delay counted once).",
        affected_roads=combined_roads,
        affected_facilities=[f"hospital-{destination.lower()}"],
        outcome=f"Planned total mission time: {arrival_minutes} min.",
    )

    add_decision(
        source_agent="hospital",
        target_agent="emergency",
        decision_type="bed_reservation",
        summary=f"Reserved 1 {required_pool.upper()} bed at {hospital_name} ({destination}) for {patient_severity} patient.",
        input_facts={
            "mission_id": mission_id,
            "patient_severity": patient_severity,
            "required_resource": required_pool,
            "hospital_id": dest_state.id,
        },
        selected_action=f"reserve_bed:{required_pool}:{destination}",
        reason=f"Selected eligible hospital satisfies power, admission, and {required_pool.upper()} capacity constraints.",
        affected_facilities=[dest_state.id],
        outcome="reserved",
    )

    add_decision(
        source_agent="hospital",
        target_agent="emergency",
        decision_type="patient_admission",
        summary=f"Admitted {patient_severity} patient into {required_pool.upper()} bed at {hospital_name}.",
        input_facts={
            "mission_id": mission_id,
            "hospital_id": dest_state.id,
            "required_resource": required_pool,
            "occupied_after": dest_state.pool(required_pool).occupied,
            "total_capacity": dest_state.pool(required_pool).total,
        },
        selected_action=f"admit_patient:{required_pool}:{destination}",
        reason="Converted mission reservation to occupied bed upon completed simulated transport.",
        affected_facilities=[dest_state.id],
        outcome="admitted",
    )

    if fire_response["active"]:
        add_decision(
            source_agent="fire",
            target_agent="traffic" if coordinated else None,
            decision_type="fire_response",
            summary=fire_response["message"],
            input_facts={
                "incident_junction": fire_response["incident_junction"] or "",
                "station_junction": fire_response["station_junction"] or "none",
                "status": fire_response["status"],
            },
            selected_action=(
                f"dispatch_fire:{fire_response['station_junction']}"
                if fire_response["station_junction"]
                else f"fire_response:{fire_response['status']}"
            ),
            reason="Evaluated nearest reachable fire station via shared Dijkstra graph router.",
            affected_roads=fire_response["route_roads"],
            affected_facilities=[fire_response["station_id"]] if fire_response["station_id"] else [],
            outcome=fire_response["status"],
        )

    if weather_assessment["active"]:
        add_decision(
            source_agent="weather",
            target_agent="infrastructure" if coordinated else "traffic",
            decision_type="weather_assessment",
            summary=weather_assessment["message"],
            input_facts={
                "severity": weather_assessment["severity"],
                "affected_districts": weather_assessment["affected_districts"],
                "flood_closed_roads": weather_assessment["flood_closed_roads"],
            },
            selected_action="publish_flood_advisory",
            reason="Weather assessment reuses existing flood road states with zero duplicated penalties.",
            affected_roads=weather_assessment["flood_closed_roads"] + weather_assessment["partial_flood_roads"],
            outcome=weather_assessment["severity"],
        )

    add_decision(
        source_agent="infrastructure",
        target_agent="traffic" if coordinated else None,
        decision_type="infrastructure_assessment",
        summary=infra_assessment["message"],
        input_facts={
            "status": infra_assessment["status"],
            "open_roads": infra_assessment["open_roads_count"],
            "closed_roads": infra_assessment["closed_roads_count"],
            "pending_recovery": infra_assessment["pending_recovery"],
        },
        selected_action="assess_accessibility_and_recovery",
        reason="Tracks accessible roads, affected facilities, and honest pending vs. resolved interventions.",
        affected_roads=infra_assessment["closed_roads"],
        affected_facilities=infra_assessment["affected_facilities"],
        outcome=infra_assessment["status"],
    )

    mission_record = EmergencyMission(
        id="mission-1",
        vehicle_id="ambulance-1",
        patient_district=location_key,
        patient_label=patient_label,
        patient_junction=patient_junction,
        start_junction=station_junction,
        destination_hospital_id=f"hospital-{destination.lower()}",
        destination_hospital_name=hospital_name,
        destination_junction=destination,
        response_route=MissionLeg(
            nodes=stage1_nodes,
            roads=stage1_roads,
            minutes=response_minutes,
        ),
        transport_route=MissionLeg(
            nodes=stage2_nodes,
            roads=stage2_roads,
            minutes=transport_minutes,
        ),
        response_minutes=response_minutes,
        pickup_minutes=pickup_minutes,
        transport_minutes=transport_minutes,
        waste_delay_minutes=waste_delay,
        waste_delay_stage=waste_delay_stage,
        total_minutes=arrival_minutes,
        outcome="planned",
    )

    powered_count = sum(1 for f in facilities if f.kind == "hospital" and f.powered)
    health_score = compute_city_health_score(
        total_roads=len(profile.roads),
        closed_roads_count=len(closed_roads),
        total_hospitals=len(profile.hospitals),
        powered_hospitals_count=powered_count,
        blackout=blackout,
        backup_target=backup_target,
        hospital_states_final=hospital_states_final,
        required_resource=required_pool,
        mission_status="succeeded",
        total_mission_minutes=arrival_minutes,
        unresolved_hazards=unresolved_hazards,
        fire_status=fire_response["status"],
    )
    snapshot = CitySnapshot(
        schema_version=SCHEMA_VERSION,
        source_model=profile.source_model,
        profile=profile.id,
        graph=city_graph,
        crises=crises,
        missions=[mission_record],
        decisions=decisions,
        metrics=SimulationMetrics(
            active_crises_count=len(crises),
            closed_roads_count=len(closed_roads),
            powered_hospitals_count=powered_count,
            total_hospitals_count=len(profile.hospitals),
            waste_delay_minutes=waste_delay,
            response_minutes=response_minutes,
            pickup_minutes=pickup_minutes,
            transport_minutes=transport_minutes,
            total_mission_minutes=arrival_minutes,
            mission_status="succeeded",
            health_score=health_score["score"],
        ),
    )

    # Effective congestion after optional mitigation for transparent UI display
    effective_congestion = {
        rid: effective_road_congestion(rid, cdef.congestion_delays, traffic_mitigation_active)
        for rid in sorted(cdef.congestion_delays)
    }

    return {
        "schema_version": SCHEMA_VERSION,
        "profile": profile.id,
        "source_model": profile.source_model,
        "crisis": crisis_name,
        "crisis_meta": cdef.to_public_dict(),
        "patient_severity": patient_severity,
        "required_resource": required_pool,
        "hospital_agent": asdict(hospital_report),
        "hospital_states_initial": hospital_states_initial,
        "hospital_states_final": hospital_states_final,
        "hospital_evaluations": hospital_evaluations,
        "reservation": reservation.to_dict(),
        "fire_agent": asdict(fire_report),
        "fire_response": fire_response,
        "weather_agent": asdict(weather_report),
        "weather_assessment": weather_assessment,
        "infrastructure_agent": asdict(infra_report),
        "infrastructure_assessment": infra_assessment,
        "health_score": health_score,
        "mission_status": "succeeded",
        "failure_reason": None,
        "coordinated": coordinated,
        "closed_roads": sorted(closed_roads),
        "flood_closed_roads": sorted(cdef.flood_closed_roads),
        "congestion_delays": effective_congestion,
        "flood_delays": dict(sorted(cdef.flood_delays.items())),
        "unavailable_hospitals": sorted(unavailable_hospitals),
        "fire_incident": (
            {"junction": cdef.fire_junction, "label": cdef.fire_label or "Building Fire"}
            if cdef.fire_junction
            else None
        ),
        "traffic_mitigation_active": traffic_mitigation_active,
        "applied_interventions": applied_interventions,
        "unresolved_hazards": unresolved_hazards,
        "backup_target": backup_target,
        "emergency": {
            "district": location_key,
            "junction": patient_junction,
            "label": patient_label,
        },
        "station": {
            "id": station_id,
            "name": station_name,
            "junction": station_junction,
        },
        "destination": {"junction": destination, "hospital": hospital_name},
        "route": {"nodes": combined_nodes, "roads": combined_roads},
        "mission": {
            "stage1": {
                "nodes": stage1_nodes,
                "roads": stage1_roads,
                "minutes": response_minutes,
            },
            "stage2": {
                "nodes": stage2_nodes,
                "roads": stage2_roads,
                "minutes": transport_minutes,
            },
        },
        "response_minutes": response_minutes,
        "pickup_minutes": pickup_minutes,
        "transport_minutes": transport_minutes,
        "waste_delay_minutes": waste_delay,
        "waste_delay_stage": waste_delay_stage,
        "arrival_minutes": arrival_minutes,
        "agents": [asdict(reports[name]) for name in ("emergency", "electricity", "traffic", "waste")],
        "events": events,
        "summary": summary,
        "snapshot": snapshot.model_dump(),
    }
