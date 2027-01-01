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
from agents.electricity import ElectricityAgent
from agents.emergency import EmergencyAgent
from agents.map_data import (
    CLASSIC_PROFILE,
    DEFAULT_CITY_PROFILE,
    get_city_map,
    get_city_profile,
)
from agents.traffic import TrafficAgent
from agents.waste import WasteAgent


CRISIS_CONFIGS = CLASSIC_PROFILE.to_crisis_configs()


def get_simulation_map(profile_id: str = DEFAULT_CITY_PROFILE) -> dict:
    return get_city_map(profile_id)


def run_agent_simulation(
    crisis_name: str,
    coordinated: bool,
    emergency_location: str | None = None,
    profile_id: str = DEFAULT_CITY_PROFILE,
) -> dict:
    profile = get_city_profile(profile_id)
    crisis_configs = profile.to_crisis_configs()

    if crisis_name not in crisis_configs:
        raise ValueError(f"Unknown crisis scenario: {crisis_name}")

    location_key = emergency_location or profile.default_emergency_district
    if location_key not in profile.emergency_locations:
        valid = ", ".join(profile.emergency_locations)
        raise ValueError(
            f"Unknown emergency location '{location_key}' for profile '{profile.id}'. Valid options: {valid}."
        )

    blackout, closed_roads = crisis_configs[crisis_name]
    loc_meta = profile.emergency_locations[location_key]
    patient_junction = loc_meta["junction"]
    patient_label = loc_meta["label"]
    primary_blackout_hospital = profile.blackout_primary_hospital_name

    context = CityContext(
        crisis_name=crisis_name,
        blackout=blackout,
        closed_roads=closed_roads,
        emergency_junction=patient_junction,
        profile=profile,
    )

    emergency = EmergencyAgent()
    electricity = ElectricityAgent()
    traffic = TrafficAgent()
    waste = WasteAgent()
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

    # Stage 1: Best reachable ambulance station -> Patient location
    station_choice = emergency.choose_station(context, backup_target, traffic)
    if station_choice is None:
        raise ValueError(
            f"No ambulance station can reach {patient_label} ({patient_junction})."
        )
    selected_station, stage1 = station_choice
    station_id = selected_station["id"]
    station_name = selected_station["name"]
    station_junction = selected_station["junction"]
    stage1_nodes, stage1_roads, stage1_raw_minutes = stage1

    # Stage 2: Patient location -> Best reachable powered hospital
    hospital_choice = emergency.choose_hospital(context, backup_target, traffic)
    if hospital_choice is None:
        raise ValueError(
            f"No powered hospital is reachable from {patient_label} ({patient_junction})."
        )
    destination, hospital_name, stage2 = hospital_choice
    stage2_nodes, stage2_roads, stage2_raw_minutes = stage2

    # Waste delay evaluated ONCE across the combined mission corridor
    corridor_roads = list(dict.fromkeys(stage1_roads + stage2_roads))
    waste_report, waste_delay = waste.act(
        coordinated, corridor_roads, blocked_roads=profile.waste_blocked_roads
    )
    reports["waste"] = waste_report

    waste_delay_stage = "none"
    stage1_waste_delay = 0
    stage2_waste_delay = 0
    if waste_delay > 0:
        if profile.waste_blocked_roads.intersection(stage1_roads):
            waste_delay_stage = "stage1"
            stage1_waste_delay = waste_delay
        elif profile.waste_blocked_roads.intersection(stage2_roads):
            waste_delay_stage = "stage2"
            stage2_waste_delay = waste_delay

    response_minutes = stage1_raw_minutes + stage1_waste_delay
    pickup_minutes = profile.pickup_minutes
    transport_minutes = stage2_raw_minutes + stage2_waste_delay
    arrival_minutes = response_minutes + pickup_minutes + transport_minutes

    # Combined path preserved for backward compatibility with older consumers
    combined_nodes = stage1_nodes + stage2_nodes[1:]
    combined_roads = stage1_roads + stage2_roads

    # Update agent status messages so completed runs never show stale "Preparing..." text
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

    # Chronological simulation events reflecting the actual two-stage mission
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

    if closed_roads:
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
            sorted(profile.waste_blocked_roads.intersection(corridor_roads))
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

    # ------------------------------------------------------------------
    # Build additive versioned CitySnapshot (schema_version = "2.0")
    # Strictly derived from real computed state — no fabricated values.
    # ------------------------------------------------------------------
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
        backup_assigned = hosp["name"] == backup_target
        facilities.append(
            FacilityNode(
                id=hosp.get("id", f"hospital-{hj.lower()}"),
                kind="hospital",
                name=hosp["name"],
                junction=hj,
                district=hosp.get("district"),
                powered=powered,
                backup_assigned=backup_assigned,
                operational_status="operational" if powered else "offline",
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
        sub_offline = blackout and sub["id"] == profile.blackout_affected_substation
        # Classic snapshot omits non-hospital/station facilities only if we want exact list;
        # Wait: let's keep Classic facilities matching V2.0 Phase 3 baseline cleanly!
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

    if profile.id == "classic":
        districts_nodes = [
            DistrictInfo(id=dist, label=meta["label"], junction=meta["junction"])
            for dist, meta in profile.emergency_locations.items()
        ]
        power_infra = ["north-district-grid"] if blackout else []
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
                    facilities=[
                        f.id for f in facilities if f.district == d["id"]
                    ],
                )
            )
        power_infra = (
            [profile.blackout_affected_substation] if blackout else []
        )

    city_graph = CityGraph(
        model_id=profile.source_model,
        profile=profile.id,
        junctions=[JunctionNode(id=jid, **coords) for jid, coords in profile.junctions.items()],
        roads=[
            RoadEdge(
                id=r["id"],
                start=r["start"],
                end=r["end"],
                minutes=r["minutes"],
                status="closed" if r["id"] in closed_roads else "open",
                classification=r.get("classification"),
                district=r.get("district"),
                has_signal=r.get("has_signal"),
            )
            for r in profile.roads
        ],
        districts=districts_nodes,
        facilities=facilities,
        ambulance_base=station_junction,
        power_infrastructure=power_infra,
        signal_junctions=[] if profile.id == "classic" else list(profile.signal_junctions),
    )

    crises: list[CrisisRecord] = []
    if blackout:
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
    if closed_roads:
        sorted_closed = sorted(closed_roads)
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

    # Evaluate real backup alternatives for transparent structured decisions during blackout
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
                        reason="No reachable powered hospital under this allocation.",
                    )
                )

    # Evaluate real Stage 1 ambulance station alternatives (Expanded City only or multi-station)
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

    # Evaluate real Stage 2 hospital alternatives from the patient's junction
    hospital_alternatives: list[EvaluatedAlternative] = []
    for hosp in profile.hospitals:
        hj = hosp["junction"]
        powered = emergency.is_hospital_powered(hosp, context, backup_target)
        if not powered:
            hospital_alternatives.append(
                EvaluatedAlternative(
                    label=hosp["name"],
                    option=hj,
                    total_minutes=None,
                    reachable=False,
                    selected=False,
                    reason="Unavailable: hospital lacks grid or backup power.",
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
        reason="Shortest accessible path weighted by road travel minutes plus active signal delay.",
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
            "Fastest reachable powered hospital from patient location "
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
            "waste_conflict_roads": sorted(profile.waste_blocked_roads),
        },
        selected_action="clear_corridor" if coordinated else "no_coordination_instruction",
        reason=(
            "Coordinated mode directs trucks to clear the emergency corridor."
            if coordinated
            else "No shared emergency instruction received in independent mode."
        ),
        affected_roads=sorted(profile.waste_blocked_roads.intersection(corridor_roads)),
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

    powered_count = sum(
        1 for f in facilities if f.kind == "hospital" and f.powered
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
        ),
    )

    return {
        "schema_version": SCHEMA_VERSION,
        "profile": profile.id,
        "source_model": profile.source_model,
        "crisis": crisis_name,
        "coordinated": coordinated,
        "closed_roads": sorted(closed_roads),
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
