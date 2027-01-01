from agents.base import Agent, AgentReport, CityContext
from agents.traffic import TrafficAgent


def _district_label(context: CityContext) -> str:
    for details in context.profile.emergency_locations.values():
        if details["junction"] == context.emergency_junction:
            return details["label"]
    return f"Junction {context.emergency_junction}"


class EmergencyAgent(Agent):
    id = "emergency"

    def propose(self, context: CityContext) -> AgentReport:
        label = _district_label(context)
        if context.blackout:
            return AgentReport(
                self.id,
                "DONE",
                f"Medical emergency reported in {label} ({context.emergency_junction}).",
                "Request: ensure a powered hospital is available for patient care.",
            )
        return AgentReport(
            self.id,
            "DONE",
            f"Medical emergency reported in {label} ({context.emergency_junction}). Dispatching ambulance.",
        )

    def choose_station(
        self,
        context: CityContext,
        backup_target: str,
        traffic: TrafficAgent | None = None,
    ) -> tuple[dict, tuple[list[str], list[str], int]] | None:
        """
        Deterministic ambulance station selection policy:
        Evaluate every ambulance station in the active city profile using real
        Stage 1 Dijkstra travel time (including active signal delays and closed roads).
        Select the reachable station with the lowest Stage 1 travel time.
        Tie-breaker: preserves profile.ambulance_stations list order.
        """
        router = traffic or TrafficAgent()
        best: tuple[int, int, dict, tuple[list[str], list[str], int]] | None = None

        for order, station in enumerate(context.profile.ambulance_stations):
            route = router.find_route(
                context.emergency_junction,
                context,
                backup_target,
                start=station["junction"],
            )
            if route is None:
                continue
            candidate = (route[2], order, station, route)
            if best is None or candidate[:2] < best[:2]:
                best = candidate

        if best is None:
            return None
        _, _, station, route = best
        return station, route

    def is_hospital_powered(
        self,
        hospital: dict,
        context: CityContext,
        backup_target: str,
    ) -> bool:
        """Hospitals in profile.blackout_affected_hospitals lose power unless backed up."""
        if (
            hospital["junction"] in context.profile.blackout_affected_hospitals
            and context.blackout
        ):
            return backup_target == hospital["name"]
        return True

    def choose_hospital(
        self,
        context: CityContext,
        backup_target: str,
        traffic: TrafficAgent | None = None,
    ) -> tuple[str, str, tuple[list[str], list[str], int]] | None:
        """
        Evaluate reachable, powered hospitals from the patient's junction using real
        Stage 2 travel times (including signal delays and road closures).

        Deterministic tie-breaker: preserves profile.hospitals list order
        when two powered hospitals have identical travel time.
        Returns None if no powered hospital is reachable.
        """
        router = traffic or TrafficAgent()
        best: tuple[int, int, str, str, tuple[list[str], list[str], int]] | None = None

        for order, hospital in enumerate(context.profile.hospitals):
            if not self.is_hospital_powered(hospital, context, backup_target):
                continue
            route = router.find_route(
                hospital["junction"],
                context,
                backup_target,
                start=context.emergency_junction,
            )
            if route is None:
                continue
            candidate = (route[2], order, hospital["junction"], hospital["name"], route)
            if best is None or candidate[:2] < best[:2]:
                best = candidate

        if best is None:
            return None
        _, _, junction, name, route = best
        return junction, name, route
