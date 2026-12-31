from agents.base import Agent, AgentReport, CityContext
from agents.map_data import EMERGENCY_LOCATIONS, HOSPITALS
from agents.traffic import TrafficAgent


def _district_label(junction: str) -> str:
    for details in EMERGENCY_LOCATIONS.values():
        if details["junction"] == junction:
            return details["label"]
    return f"Junction {junction}"


class EmergencyAgent(Agent):
    id = "emergency"

    def propose(self, context: CityContext) -> AgentReport:
        label = _district_label(context.emergency_junction)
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

    def is_hospital_powered(self, hospital: dict, context: CityContext, backup_target: str) -> bool:
        """North Hospital (A3) loses grid power during blackout unless assigned backup power."""
        if hospital["junction"] == "A3" and context.blackout:
            return backup_target == "North Hospital"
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

        Deterministic tie-breaker: preserves HOSPITALS list order (North Hospital
        before South Hospital) when two powered hospitals have identical travel time.
        Returns None if no powered hospital is reachable.
        """
        router = traffic or TrafficAgent()
        best: tuple[int, int, str, str, tuple[list[str], list[str], int]] | None = None

        for order, hospital in enumerate(HOSPITALS):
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
