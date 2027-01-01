"""
Lightweight Weather Agent (AgentTown 2.0).

Assesses flood hazards purely from active crisis configuration (no external weather
APIs, no live forecasting, and ZERO duplicated road penalties).
Communicates affected districts and road hazard severity to Traffic & Infrastructure.
"""

from agents.base import Agent, AgentReport, CityContext


class WeatherAgent(Agent):
    id = "weather"

    def assess(self, context: CityContext) -> dict:
        closed = sorted(context.flood_closed_roads)
        partial = sorted(context.flood_delays.keys())
        all_flood = set(closed) | set(partial)

        if not all_flood:
            return {
                "active": False,
                "severity": "none",
                "affected_districts": [],
                "flood_closed_roads": [],
                "partial_flood_roads": [],
                "message": "Clear weather conditions; no active flood hazards.",
            }

        districts = sorted(
            {
                r["district"]
                for r in context.profile.roads
                if r["id"] in all_flood and r.get("district")
            }
        )
        severity = "severe" if closed else "moderate"
        msg = (
            f"{severity.capitalize()} flood hazard: {len(closed)} road(s) impassable "
            f"({', '.join(closed) or 'none'}), {len(partial)} road(s) slow ({', '.join(partial) or 'none'})."
        )
        return {
            "active": True,
            "severity": severity,
            "affected_districts": districts,
            "flood_closed_roads": closed,
            "partial_flood_roads": partial,
            "message": msg,
        }

    def propose(self, context: CityContext) -> AgentReport:
        info = self.assess(context)
        proposal = (
            "Advisory: exclude flood-closed roads and notify Infrastructure/Traffic."
            if info["active"]
            else ""
        )
        return AgentReport(self.id, "DONE", info["message"], proposal)
