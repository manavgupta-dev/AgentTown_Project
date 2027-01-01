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
    SOURCE_MODEL,
    SimulationMetrics,
)
from agents.coordinator import CityCoordinator
from agents.electricity import ElectricityAgent
from agents.emergency import EmergencyAgent
from agents.map_data import (
    AMBULANCE_BASE,
    DEFAULT_EMERGENCY_DISTRICT,
    EMERGENCY_LOCATIONS,
    HOSPITALS,
    JUNCTIONS,
    PICKUP_MINUTES,
    ROADS,
    WASTE_BLOCKED_ROADS,
    get_city_map,
)
from agents.traffic import TrafficAgent
from agents.waste import WasteAgent


CRISIS_CONFIGS = {
    "normal": (False, frozenset()),
    "blackout": (True, frozenset()),
    "closure": (False, frozenset({"R1"})),
    "both": (True, frozenset({"R1"})),
}


def get_simulation_map() -> dict:
    return get_city_map()


def run_agent_simulation(
    crisis_name: str,
    coordinated: bool,
    emergency_location: str = DEFAULT_EMERGENCY_DISTRICT,
) -> dict:
    if crisis_name not in CRISIS_CONFIGS:
        raise ValueError(f"Unknown crisis scenario: {crisis_name}")
    if emergency_location not in EMERGENCY_LOCATIONS:
        raise ValueError(f"Unknown emergency location: {emergency_location}")

    blackout, closed_roads = CRISIS_CONFIGS[crisis_name]
    loc_meta = EMERGENCY_LOCATIONS[emergency_location]
    patient_junction = loc_meta["junction"]
    patient_label = loc_meta["label"]

    context = CityContext(
        crisis_name=crisis_name,
        blackout=blackout,
        closed_roads=closed_roads,
        emergency_junction=patient_junction,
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

    # Stage 1: Ambulance station -> Patient location
    stage1 = traffic.find_route(
        patient_junction, context, backup_target, start=AMBULANCE_BASE
    )
    if stage1 is None:
        raise ValueError(
            f"No open route from ambulance station ({AMBULANCE_BASE}) to {patient_label} ({patient_junction})."
        )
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
    waste_report, waste_delay = waste.act(coordinated, corridor_roads)
    reports["waste"] = waste_report

    waste_delay_stage = "none"
    stage1_waste_delay = 0
    stage2_waste_delay = 0
    if waste_delay > 0:
        if WASTE_BLOCKED_ROADS.intersection(stage1_roads):
            waste_delay_stage = "stage1"
            stage1_waste_delay = waste_delay
        elif WASTE_BLOCKED_ROADS.intersection(stage2_roads):
            waste_delay_stage = "stage2"
            stage2_waste_delay = waste_delay

    response_minutes = stage1_raw_minutes + stage1_waste_delay
    pickup_minutes = PICKUP_MINUTES
    transport_minutes = stage2_raw_minutes + stage2_waste_delay
    arrival_minutes = response_minutes + pickup_minutes + transport_minutes

    # Combined path preserved for backward compatibility with older consumers
    combined_nodes = stage1_nodes + stage2_nodes[1:]
    combined_roads = stage1_roads + stage2_roads

    # Update agent status messages so completed runs never show stale "Preparing..." text
    if blackout and coordinated:
        if backup_target == "North Hospital":
            reports["electricity"].message = (
                "Backup unit assigned to North Hospital to minimize total mission time."
            )
            reports["traffic"].message = (
                "Signals remain dark during blackout; routed both legs around closed roads."
            )
        else:
            reports["electricity"].message = (
                "Backup unit assigned to traffic signals; South Hospital stayed powered on the grid."
            )
            reports["traffic"].message = (
                "Traffic signals restored; calculated fastest routes to patient and South Hospital."
            )
    elif blackout:
        reports["electricity"].message = (
            "Acting independently, assigned backup power to traffic signals."
        )
        reports["traffic"].message = (
            "Signals restored; routed to patient and South Hospital."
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
    events = [
        {
            "time": 0,
            "message": f"Medical emergency reported in {patient_label} ({patient_junction}).",
        },
        {
            "time": 1,
            "message": f"Ambulance dispatched from station ({AMBULANCE_BASE}).",
        },
    ]

    if blackout and coordinated:
        events.append(
            {
                "time": 2,
                "message": "Emergency and Traffic request the single mobile backup unit.",
            }
        )
        if backup_target == "North Hospital":
            events.append(
                {
                    "time": 3,
                    "message": "Coordinator allocates backup power to North Hospital based on total mission time.",
                }
            )
        else:
            events.append(
                {
                    "time": 3,
                    "message": "Coordinator allocates backup power to traffic signals; South Hospital is already powered.",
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
        conflict_roads = ", ".join(sorted(WASTE_BLOCKED_ROADS.intersection(corridor_roads)))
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
    facilities: list[FacilityNode] = [
        FacilityNode(
            id=f"station-{AMBULANCE_BASE.lower()}",
            kind="ambulance_station",
            name="Ambulance Station",
            junction=AMBULANCE_BASE,
            powered=True,
            backup_assigned=False,
        )
    ]
    for hosp in HOSPITALS:
        hj = hosp["junction"]
        powered = emergency.is_hospital_powered(hosp, context, backup_target)
        backup_assigned = hosp["name"] == backup_target
        facilities.append(
            FacilityNode(
                id=f"hospital-{hj.lower()}",
                kind="hospital",
                name=hosp["name"],
                junction=hj,
                powered=powered,
                backup_assigned=backup_assigned,
            )
        )

    city_graph = CityGraph(
        junctions=[JunctionNode(id=jid, **coords) for jid, coords in JUNCTIONS.items()],
        roads=[
            RoadEdge(
                id=r["id"],
                start=r["start"],
                end=r["end"],
                minutes=r["minutes"],
                status="closed" if r["id"] in closed_roads else "open",
            )
            for r in ROADS
        ],
        districts=[
            DistrictInfo(id=dist, label=meta["label"], junction=meta["junction"])
            for dist, meta in EMERGENCY_LOCATIONS.items()
        ],
        facilities=facilities,
        ambulance_base=AMBULANCE_BASE,
        power_infrastructure=["north-district-grid"] if blackout else [],
    )

    crises: list[CrisisRecord] = []
    if blackout:
        crises.append(
            CrisisRecord(
                id="crisis-blackout-north",
                type="blackout",
                severity="high",
                affected_roads=[],
                affected_junctions=["A3"],
                description="North District transformer failure; one mobile backup unit available.",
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
        for option in ("North Hospital", "traffic signals"):
            s1 = traffic.find_route(patient_junction, context, option, start=AMBULANCE_BASE)
            hc = emergency.choose_hospital(context, option, traffic)
            if s1 is not None and hc is not None:
                opt_total = s1[2] + PICKUP_MINUTES + hc[2][2]
                backup_alternatives.append(
                    EvaluatedAlternative(
                        label="Power North Hospital" if option == "North Hospital" else "Power Traffic Signals",
                        option=option,
                        total_minutes=opt_total,
                        reachable=True,
                        selected=(option == backup_target),
                        reason=(
                            f"Keeps North Hospital powered (signals +2m/road); total {opt_total}m via {hc[1]}."
                            if option == "North Hospital"
                            else f"Restores signals (0m delay); routes via powered {hc[1]} ({opt_total}m)."
                        ),
                    )
                )
            else:
                backup_alternatives.append(
                    EvaluatedAlternative(
                        label="Power North Hospital" if option == "North Hospital" else "Power Traffic Signals",
                        option=option,
                        total_minutes=None,
                        reachable=False,
                        selected=(option == backup_target),
                        reason="No reachable powered hospital under this allocation.",
                    )
                )

    # Evaluate real Stage 2 hospital alternatives from the patient's junction
    hospital_alternatives: list[EvaluatedAlternative] = []
    for hosp in HOSPITALS:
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

    add_decision(
        source_agent="emergency",
        target_agent=None,
        decision_type="emergency_dispatch",
        summary=f"Dispatched ambulance from {AMBULANCE_BASE} for patient in {patient_label} ({patient_junction}).",
        input_facts={
            "crisis": crisis_name,
            "emergency_district": emergency_location,
            "patient_junction": patient_junction,
            "ambulance_base": AMBULANCE_BASE,
        },
        selected_action="dispatch_ambulance",
        reason="Active medical emergency requires two-stage response and hospital transport.",
        affected_facilities=[f"station-{AMBULANCE_BASE.lower()}"],
        outcome=f"Mission dispatched toward {patient_junction}.",
    )

    if blackout:
        if coordinated:
            add_decision(
                source_agent="emergency",
                target_agent="coordinator",
                decision_type="backup_request",
                summary="Requested backup power to keep a hospital operational.",
                input_facts={"blackout": True, "patient_junction": patient_junction},
                selected_action="request_hospital_backup",
                reason="North Hospital loses grid power during blackout without backup allocation.",
                affected_facilities=["hospital-a3"],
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
                    "Selected option minimizes total two-stage mission time "
                    "(tie-breaker favors North Hospital to keep both hospitals operational)."
                ),
                affected_facilities=["hospital-a3"] if backup_target == "North Hospital" else [],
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
                outcome="Signals restored; North Hospital left unpowered.",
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
            "start_junction": AMBULANCE_BASE,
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
            "waste_conflict_roads": sorted(WASTE_BLOCKED_ROADS),
        },
        selected_action="clear_corridor" if coordinated else "no_coordination_instruction",
        reason=(
            "Coordinated mode directs trucks to clear the emergency corridor."
            if coordinated
            else "No shared emergency instruction received in independent mode."
        ),
        affected_roads=sorted(WASTE_BLOCKED_ROADS.intersection(corridor_roads)),
        outcome=f"Waste delay: {waste_delay} min (stage: {waste_delay_stage}).",
    )

    if blackout and coordinated:
        if backup_target == "North Hospital":
            summary = f"Agents powered North Hospital, picked up the patient in {patient_label}, and arrived in {arrival_minutes} min."
        else:
            summary = f"Coordinator powered traffic signals and routed the {patient_label} patient to powered South Hospital in {arrival_minutes} min."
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
        patient_district=emergency_location,
        patient_label=patient_label,
        patient_junction=patient_junction,
        start_junction=AMBULANCE_BASE,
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
        graph=city_graph,
        crises=crises,
        missions=[mission_record],
        decisions=decisions,
        metrics=SimulationMetrics(
            active_crises_count=len(crises),
            closed_roads_count=len(closed_roads),
            powered_hospitals_count=powered_count,
            total_hospitals_count=len(HOSPITALS),
            waste_delay_minutes=waste_delay,
            response_minutes=response_minutes,
            pickup_minutes=pickup_minutes,
            transport_minutes=transport_minutes,
            total_mission_minutes=arrival_minutes,
        ),
    )

    return {
        "schema_version": SCHEMA_VERSION,
        "source_model": SOURCE_MODEL,
        "crisis": crisis_name,
        "coordinated": coordinated,
        "closed_roads": sorted(closed_roads),
        "backup_target": backup_target,
        "emergency": {
            "district": emergency_location,
            "junction": patient_junction,
            "label": patient_label,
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
