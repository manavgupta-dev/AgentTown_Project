from agents.base import AgentReport, CityContext


class CityCoordinator:
    def resolve_backup(
        self, context: CityContext, proposals: list[AgentReport]
    ) -> str:
        if not context.blackout:
            return "none"

        hospital_requested = any(
            report.id == "emergency" and "North Hospital" in report.proposal
            for report in proposals
        )
        if hospital_requested:
            return "North Hospital"

        traffic_requested = any(
            report.id == "traffic" and "signals" in report.proposal
            for report in proposals
        )
        return "traffic signals" if traffic_requested else "none"
