from agents.base import Agent, AgentReport, CityContext


class WasteAgent(Agent):
    id = "waste"

    def propose(self, context: CityContext) -> AgentReport:
        if context.blackout or context.closed_roads or context.congestion_delays:
            return AgentReport(
                self.id,
                "DONE",
                "Monitoring collection trucks near the affected districts.",
            )
        return AgentReport(self.id, "DONE", "Collection trucks are on schedule.")

    def act(
        self,
        coordinated: bool,
        route_roads: list[str],
        blocked_roads: frozenset[str] | None = None,
        delay_minutes: int = 3,
    ) -> tuple[AgentReport, int]:
        if coordinated:
            return (
                AgentReport(
                    self.id,
                    "DONE",
                    "Collection truck pulled aside to clear the ambulance route.",
                    "Action: keep the emergency corridor clear.",
                ),
                0,
            )

        from agents.map_data import WASTE_BLOCKED_ROADS

        targets = blocked_roads if blocked_roads is not None else WASTE_BLOCKED_ROADS
        conflict = targets.intersection(route_roads)
        if conflict:
            roads = ", ".join(sorted(conflict))
            return (
                AgentReport(
                    self.id,
                    "DONE",
                    f"Collection truck remained on {roads} and obstructed the ambulance.",
                    "No shared emergency instruction received.",
                ),
                max(0, delay_minutes),
            )
        return (
            AgentReport(
                self.id,
                "DONE",
                "No collection truck conflicts with the ambulance route.",
            ),
            0,
        )
