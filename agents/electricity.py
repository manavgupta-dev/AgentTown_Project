from agents.base import Agent, AgentReport, CityContext


class ElectricityAgent(Agent):
    id = "electricity"

    def propose(self, context: CityContext) -> AgentReport:
        if context.blackout:
            return AgentReport(
                self.id,
                "DONE",
                "Transformer failed; one mobile backup unit is available.",
                "Allocation needed: hospital or traffic signals.",
            )
        return AgentReport(
            self.id,
            "DONE",
            "Grid is stable. Backup unit remains in reserve.",
        )

    def allocate_independently(self, proposals: list[AgentReport]) -> str:
        traffic_requested_power = any(
            report.id == "traffic" and "signals" in report.proposal
            for report in proposals
        )
        return "traffic signals" if traffic_requested_power else "none"
