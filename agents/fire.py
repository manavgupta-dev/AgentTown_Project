"""
Fire & Rescue Agent (AgentTown 2.0).

Reuses authoritative fire incident metadata and profile.fire_stations (B1 & D5 in
Expanded City). Classic City has no fire stations and honestly reports fire response
as unavailable rather than fabricating containment.

Lifecycle: standby -> dispatched -> responding -> on_scene -> contained (or failed/unavailable)
Uses TrafficAgent.find_route() directly so zero routing logic or penalties are duplicated.
"""

from typing import Literal

from agents.base import Agent, AgentReport, CityContext
from agents.traffic import TrafficAgent

FireLifecycle = Literal[
    "standby",
    "dispatched",
    "responding",
    "on_scene",
    "contained",
    "failed",
    "unavailable",
]

# Documented deterministic simulated suppression duration (minutes)
SUPPRESSION_MINUTES = 6


class FireRescueAgent(Agent):
    id = "fire"

    def propose(self, context: CityContext) -> AgentReport:
        if not context.fire_junction:
            if not context.profile.fire_stations:
                return AgentReport(
                    self.id,
                    "DONE",
                    "No fire incident active (Classic City has no modeled fire stations).",
                )
            return AgentReport(
                self.id,
                "DONE",
                f"Standby at {len(context.profile.fire_stations)} fire station(s); no active fire incident.",
            )
        if not context.profile.fire_stations:
            return AgentReport(
                self.id,
                "DONE",
                f"Fire incident at {context.fire_junction}, but no fire station exists in this city profile.",
                "Alert: fire response unavailable.",
            )
        return AgentReport(
            self.id,
            "DONE",
            f"Fire incident detected at {context.fire_junction}. Evaluating nearest reachable fire station.",
            "Request: clear emergency traffic corridor for fire apparatus.",
        )

    def respond(
        self,
        context: CityContext,
        backup_target: str,
        traffic: TrafficAgent | None = None,
        *,
        fire_label: str | None = None,
    ) -> dict:
        if not context.fire_junction:
            return {
                "active": False,
                "status": "standby",
                "incident_junction": None,
                "incident_label": None,
                "station_id": None,
                "station_name": None,
                "station_junction": None,
                "route_nodes": [],
                "route_roads": [],
                "response_minutes": None,
                "suppression_minutes": 0,
                "total_minutes": None,
                "message": (
                    f"Standby at {len(context.profile.fire_stations)} station(s)."
                    if context.profile.fire_stations
                    else "Standby (no fire stations in Classic City)."
                ),
            }

        incident = context.fire_junction
        label = fire_label or "Building Fire"

        if not context.profile.fire_stations:
            return {
                "active": True,
                "status": "unavailable",
                "incident_junction": incident,
                "incident_label": label,
                "station_id": None,
                "station_name": None,
                "station_junction": None,
                "route_nodes": [],
                "route_roads": [],
                "response_minutes": None,
                "suppression_minutes": 0,
                "total_minutes": None,
                "message": f"Fire response unavailable: no fire station modeled in {context.profile.label}.",
            }

        router = traffic or TrafficAgent()
        best: tuple[int, int, dict, tuple[list[str], list[str], int]] | None = None

        for order, station in enumerate(context.profile.fire_stations):
            route = router.find_route(
                incident,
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
            return {
                "active": True,
                "status": "failed",
                "incident_junction": incident,
                "incident_label": label,
                "station_id": None,
                "station_name": None,
                "station_junction": None,
                "route_nodes": [],
                "route_roads": [],
                "response_minutes": None,
                "suppression_minutes": 0,
                "total_minutes": None,
                "message": f"Fire response failed: no open route from any fire station to {incident}.",
            }

        response_min, _, station, (nodes, roads, _) = best
        total_min = response_min + SUPPRESSION_MINUTES
        return {
            "active": True,
            "status": "contained",
            "incident_junction": incident,
            "incident_label": label,
            "station_id": station["id"],
            "station_name": station["name"],
            "station_junction": station["junction"],
            "route_nodes": nodes,
            "route_roads": roads,
            "response_minutes": response_min,
            "suppression_minutes": SUPPRESSION_MINUTES,
            "total_minutes": total_min,
            "message": (
                f"{station['name']} ({station['junction']}) responded to {label} ({incident}) "
                f"in {response_min}m; contained after {SUPPRESSION_MINUTES}m suppression ({total_min}m total)."
            ),
        }
