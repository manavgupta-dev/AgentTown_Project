from agents.base import AgentReport, CityContext
from agents.emergency import EmergencyAgent
from agents.map_data import AMBULANCE_BASE, PICKUP_MINUTES
from agents.traffic import TrafficAgent


class CityCoordinator:
    """
    Resolves competing backup-power requests during a blackout using city-wide
    life-safety metrics rather than blindly powering North Hospital.

    Decision rules (when context.blackout is True):
    1. Evaluate candidate backup allocations requested by agents:
       - "North Hospital": keeps A3 powered, signals stay dark (+2m/road).
       - "traffic signals": restores signals (0m delay), A3 remains unpowered
         so only South Hospital (C3) can accept patients.
    2. For each candidate, compute the real two-stage emergency mission time:
       stage1 (base -> patient) + PICKUP_MINUTES + best reachable powered hospital stage2.
    3. Choose the reachable option with the lowest total mission time.
       Deterministic tie-breaker: prefer "North Hospital" so both hospitals stay
       operational when response times are equal.
    """

    def resolve_backup(
        self,
        context: CityContext,
        proposals: list[AgentReport],
        emergency: EmergencyAgent | None = None,
        traffic: TrafficAgent | None = None,
    ) -> str:
        if not context.blackout:
            return "none"

        hospital_requested = any(
            report.id == "emergency" and "powered hospital" in report.proposal.lower()
            for report in proposals
        )
        traffic_requested = any(
            report.id == "traffic" and "signals" in report.proposal.lower()
            for report in proposals
        )

        candidates: list[str] = []
        if hospital_requested:
            candidates.append("North Hospital")
        if traffic_requested:
            candidates.append("traffic signals")
        if not candidates:
            return "none"

        emerg_agent = emergency or EmergencyAgent()
        traffic_agent = traffic or TrafficAgent()

        evaluated: list[tuple[int, int, str]] = []
        for priority, target in enumerate(candidates):
            stage1 = traffic_agent.find_route(
                context.emergency_junction,
                context,
                target,
                start=AMBULANCE_BASE,
            )
            if stage1 is None:
                continue
            hospital_choice = emerg_agent.choose_hospital(context, target, traffic_agent)
            if hospital_choice is None:
                continue
            _, _, stage2 = hospital_choice
            total_minutes = stage1[2] + PICKUP_MINUTES + stage2[2]
            evaluated.append((total_minutes, priority, target))

        if not evaluated:
            return candidates[0]

        evaluated.sort(key=lambda item: (item[0], item[1]))
        return evaluated[0][2]
