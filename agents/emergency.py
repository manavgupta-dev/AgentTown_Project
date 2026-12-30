from agents.base import Agent, AgentReport, CityContext


class EmergencyAgent(Agent):
    id = "emergency"

    def propose(self, context: CityContext) -> AgentReport:
        if context.blackout:
            return AgentReport(
                self.id,
                "DONE",
                "A patient in the North District needs urgent care.",
                "Request: prioritize backup power for North Hospital.",
            )
        return AgentReport(
            self.id,
            "DONE",
            "Hospitals are available. Preparing an ambulance dispatch.",
        )

    def choose_hospital(
        self, context: CityContext, backup_target: str
    ) -> tuple[str, str, int]:
        if not context.blackout or backup_target == "North Hospital":
            return "A3", "North Hospital", 0
        return "C3", "South Hospital", 12
