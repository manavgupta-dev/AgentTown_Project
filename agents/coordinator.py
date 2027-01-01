from agents.base import AgentReport, CityContext
from agents.emergency import EmergencyAgent
from agents.traffic import TrafficAgent


class CityCoordinator:
    """
    Resolves competing backup-power requests during a blackout using city-wide
    life-safety metrics rather than blindly powering the blackout-affected hospital.

    Decision rules (when context.blackout is True):
    1. Evaluate candidate backup allocations requested by agents:
       - Affected hospital name (e.g. "North Hospital" or "North Medical Center"):
         keeps that hospital powered, signals stay dark (+2m/road).
       - "traffic signals": restores signals (0m delay), affected hospital stays
         unpowered so only remaining grid-powered hospitals can accept patients.
    2. For each candidate, compute the real two-stage emergency mission time:
       best reachable station stage1 (station -> patient)
       + profile.pickup_minutes
       + best reachable powered hospital stage2 (patient -> hospital).
    3. Choose the reachable option with the lowest total mission time.
       Deterministic tie-breaker: prefer the affected hospital so maximum
       hospital capacity stays online when response times are equal.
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

        primary_hospital = context.profile.blackout_primary_hospital_name
        candidates: list[str] = []
        if hospital_requested:
            candidates.append(primary_hospital)
        if traffic_requested:
            candidates.append("traffic signals")
        if not candidates:
            return "none"

        emerg_agent = emergency or EmergencyAgent()
        traffic_agent = traffic or TrafficAgent()

        evaluated: list[tuple[int, int, str]] = []
        for priority, target in enumerate(candidates):
            station_choice = emerg_agent.choose_station(context, target, traffic_agent)
            if station_choice is None:
                continue
            _, stage1 = station_choice
            hospital_choice = emerg_agent.choose_hospital(context, target, traffic_agent)
            if hospital_choice is None:
                continue
            _, _, stage2 = hospital_choice
            total_minutes = stage1[2] + context.profile.pickup_minutes + stage2[2]
            evaluated.append((total_minutes, priority, target))

        if not evaluated:
            return candidates[0]

        evaluated.sort(key=lambda item: (item[0], item[1]))
        return evaluated[0][2]
