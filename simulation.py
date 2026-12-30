from dataclasses import asdict

from agents.base import CityContext
from agents.coordinator import CityCoordinator
from agents.electricity import ElectricityAgent
from agents.emergency import EmergencyAgent
from agents.map_data import HOSPITALS, get_city_map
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


def run_agent_simulation(crisis_name: str, coordinated: bool) -> dict:
    if crisis_name not in CRISIS_CONFIGS:
        raise ValueError(f"Unknown crisis scenario: {crisis_name}")

    blackout, closed_roads = CRISIS_CONFIGS[crisis_name]
    context = CityContext(crisis_name, blackout, closed_roads)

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
        backup_target = coordinator.resolve_backup(context, proposals)
    else:
        backup_target = electricity.allocate_independently(proposals)

    events = [
        {"time": 0, "message": f"Four agents observe the {crisis_name} scenario."}
    ]
    if blackout and coordinated:
        events.extend(
            [
                {
                    "time": 2,
                    "message": "Emergency and Traffic request the same backup unit for different needs.",
                },
                {
                    "time": 4,
                    "message": "Coordinator prioritizes hospital life safety; Electricity powers North Hospital.",
                },
            ]
        )
        reports["electricity"].message = (
            "Backup unit allocated to North Hospital after the coordinator's life-safety review."
        )
        reports["emergency"].message = (
            "Hospital backup confirmed. Dispatching the ambulance to North Hospital."
        )
        reports["traffic"].message = (
            "Signals remain dark; I will find the fastest open route."
        )
    elif blackout:
        events.append(
            {
                "time": 2,
                "message": "Without coordination, Electricity assigns backup power to traffic signals.",
            }
        )
        reports["electricity"].message = (
            "Acting independently, I assigned backup power to traffic signals."
        )
        reports["emergency"].message = (
            "North Hospital has no backup power. Diverting the patient to South Hospital."
        )
        reports["traffic"].message = (
            "Backup power restored the traffic signals; I will route around closed roads."
        )

    if closed_roads:
        closed_names = ", ".join(sorted(closed_roads))
        events.append(
            {
                "time": 3,
                "message": f"Traffic detects {closed_names} closed and calculates a detour.",
            }
        )
        reports["traffic"].message = (
            f"{closed_names} is closed. The route avoids it."
        )

    destination, hospital_name, transfer_delay = emergency.choose_hospital(
        context, backup_target
    )
    route = traffic.find_route(destination, context, backup_target)
    if route is None:
        alternate = next(
            hospital["junction"]
            for hospital in HOSPITALS
            if hospital["junction"] != destination
        )
        route = traffic.find_route(alternate, context, backup_target)
        if route is None:
            raise ValueError("No open route is available to either hospital.")
        destination = alternate
        hospital_name = next(
            hospital["name"]
            for hospital in HOSPITALS
            if hospital["junction"] == alternate
        )
        transfer_delay = 0

    route_nodes, route_roads, route_minutes = route
    waste_report, waste_delay = waste.act(coordinated, route_roads)
    reports["waste"] = waste_report

    if coordinated:
        events.append(
            {
                "time": 6,
                "message": "Waste clears the ambulance corridor; Traffic confirms the route.",
            }
        )
    elif waste_delay:
        events.append(
            {
                "time": 6,
                "message": "A waste truck remains on the ambulance route and adds a delay.",
            }
        )

    arrival_minutes = route_minutes + transfer_delay + waste_delay
    events.append(
        {
            "time": 8,
            "message": (
                f"Ambulance routed via {', '.join(route_roads)} to {hospital_name}; "
                f"estimated arrival is {arrival_minutes} minutes."
            ),
        }
    )

    if blackout and coordinated:
        summary = "Agents coordinated backup power for the hospital and cleared the ambulance route."
    elif blackout:
        summary = "Independent decisions diverted the ambulance and left a waste truck in its way."
    elif closed_roads:
        summary = "Traffic rerouted the ambulance around the closed road."
    else:
        summary = "Agents confirmed normal operations and selected the fastest open route."

    return {
        "crisis": crisis_name,
        "coordinated": coordinated,
        "closed_roads": sorted(closed_roads),
        "backup_target": backup_target,
        "destination": {"junction": destination, "hospital": hospital_name},
        "route": {"nodes": route_nodes, "roads": route_roads},
        "arrival_minutes": arrival_minutes,
        "agents": [asdict(reports[name]) for name in ("emergency", "electricity", "traffic", "waste")],
        "events": events,
        "summary": summary,
    }
