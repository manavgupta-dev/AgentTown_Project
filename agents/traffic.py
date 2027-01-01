from heapq import heappop, heappush

from agents.base import Agent, AgentReport, CityContext
from agents.crises import TRAFFIC_MITIGATION_MINUTES, effective_road_congestion


class TrafficAgent(Agent):
    id = "traffic"

    def propose(self, context: CityContext) -> AgentReport:
        if context.blackout:
            return AgentReport(
                self.id,
                "DONE",
                "Signals in the North District have lost power.",
                "Request: reserve backup power for ambulance-route signals.",
            )
        if context.congestion_delays:
            roads = ", ".join(sorted(context.congestion_delays))
            if context.traffic_mitigation_active:
                return AgentReport(
                    self.id,
                    "DONE",
                    f"Coordinated signal timing eased congestion on {roads} (-{TRAFFIC_MITIGATION_MINUTES}m/road).",
                    "Action: route around remaining delays.",
                )
            return AgentReport(
                self.id,
                "DONE",
                f"Heavy traffic congestion detected on {roads}. Routing via fastest open path.",
            )
        if context.closed_roads:
            closed = ", ".join(sorted(context.closed_roads))
            return AgentReport(
                self.id,
                "DONE",
                f"{closed} is closed. I will calculate a detour.",
            )
        return AgentReport(self.id, "DONE", "Road network is clear.")

    def road_effective_cost(
        self,
        road: dict,
        context: CityContext,
        backup_target: str,
    ) -> int:
        """
        Additive deterministic road cost (always >= base minutes):
          base + signal_delay + effective_congestion + partial_flood_delay
        """
        signal_delay = (
            2 if context.blackout and backup_target != "traffic signals" else 0
        )
        congestion = effective_road_congestion(
            road["id"],
            context.congestion_delays,
            context.traffic_mitigation_active,
        )
        flood = max(0, context.flood_delays.get(road["id"], 0))
        return max(0, road["minutes"]) + signal_delay + congestion + flood

    def find_route(
        self,
        destination: str,
        context: CityContext,
        backup_target: str,
        start: str | None = None,
    ) -> tuple[list[str], list[str], int] | None:
        origin = start if start is not None else context.profile.ambulance_base
        roads = context.profile.roads
        distances = {origin: 0}
        previous: dict[str, tuple[str, str]] = {}
        queue: list[tuple[int, str]] = [(0, origin)]

        while queue:
            distance, junction = heappop(queue)
            if distance != distances.get(junction):
                continue
            if junction == destination:
                break

            for road in roads:
                if road["id"] in context.closed_roads:
                    continue
                if road["start"] == junction:
                    neighbor = road["end"]
                elif road["end"] == junction:
                    neighbor = road["start"]
                else:
                    continue

                step_cost = self.road_effective_cost(road, context, backup_target)
                next_distance = distance + step_cost
                if next_distance < distances.get(neighbor, float("inf")):
                    distances[neighbor] = next_distance
                    previous[neighbor] = (junction, road["id"])
                    heappush(queue, (next_distance, neighbor))

        if destination not in distances:
            return None

        junctions = [destination]
        road_ids = []
        current = destination
        while current != origin:
            parent, road_id = previous[current]
            road_ids.append(road_id)
            junctions.append(parent)
            current = parent

        return list(reversed(junctions)), list(reversed(road_ids)), distances[destination]
