from agents.base import Agent, AgentReport, CityContext
from agents.map_data import WASTE_BLOCKED_ROADS


class WasteAgent(Agent):
    id = "waste"

    def propose(self, context: CityContext) -> AgentReport:
        if context.blackout or context.closed_roads:
            return AgentReport(
                self.id,
                "DONE",
                "Monitoring collection trucks near the affected districts.",
            )
        return AgentReport(self.id, "DONE", "Collection trucks are on schedule.")

    def act(
        self, coordinated: bool, route_roads: list[str]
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

        conflict = WASTE_BLOCKED_ROADS.intersection(route_roads)
        if conflict:
            roads = ", ".join(sorted(conflict))
            return (
                AgentReport(
                    self.id,
                    "DONE",
                    f"Collection truck remained on {roads} and obstructed the ambulance.",
                    "No shared emergency instruction received.",
                ),
                3,
            )
        return (
            AgentReport(
                self.id,
                "DONE",
                "No collection truck conflicts with the ambulance route.",
            ),
            0,
        )
