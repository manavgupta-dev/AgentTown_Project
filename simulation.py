from dataclasses import asdict

from agents.base import CityContext
from agents.coordinator import CityCoordinator
from agents.electricity import ElectricityAgent
from agents.emergency import EmergencyAgent
from agents.map_data import (
    AMBULANCE_BASE,
    DEFAULT_EMERGENCY_DISTRICT,
    EMERGENCY_LOCATIONS,
    PICKUP_MINUTES,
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

    return {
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
    }
