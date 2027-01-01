"""
Lightweight Infrastructure Agent (AgentTown 2.0).

Assesses road accessibility, blocked roads, impacted facilities, and eligible
recovery interventions using existing simulation state only.
Only marks interventions supported by active rules as resolved; physical closures,
flooding, and uncontained fires stay honestly reported as recovery_pending.
"""

from agents.base import Agent, AgentReport, CityContext


class InfrastructureAgent(Agent):
    id = "infrastructure"

    def assess(
        self,
        context: CityContext,
        backup_target: str,
        fire_response: dict | None = None,
    ) -> dict:
        total_roads = len(context.profile.roads)
        closed_roads = sorted(context.closed_roads)
        open_roads = max(0, total_roads - len(closed_roads))

        affected_facilities: list[str] = []
        if context.blackout:
            if context.profile.id != "classic":
                affected_facilities.append(context.profile.blackout_affected_substation)
            for hj in sorted(context.profile.blackout_affected_hospitals):
                affected_facilities.append(f"hospital-{hj.lower()}")
        for hj in sorted(context.unavailable_hospitals):
            fid = f"hospital-{hj.lower()}"
            if fid not in affected_facilities:
                affected_facilities.append(fid)

        resolved: list[str] = []
        pending: list[str] = []

        if context.traffic_mitigation_active and context.congestion_delays:
            resolved.append("signal_timing_mitigation")
        elif context.congestion_delays:
            pending.append("congestion_clearance_pending")

        if context.blackout:
            if backup_target != "none":
                resolved.append(f"backup_power:{backup_target}")
            else:
                pending.append("grid_power_restoration_pending")

        if closed_roads:
            pending.append(f"road_reopening_pending:{','.join(closed_roads)}")

        if context.fire_junction:
            if fire_response and fire_response.get("status") == "contained":
                resolved.append(f"fire_contained:{context.fire_junction}")
            else:
                pending.append(f"fire_recovery_pending:{context.fire_junction}")

        has_damage = bool(closed_roads or context.blackout or context.unavailable_hospitals or context.fire_junction)
        status = (
            "degraded"
            if pending
            else "stabilized"
            if resolved
            else "nominal"
        )
        msg = (
            f"{open_roads}/{total_roads} roads accessible; "
            f"{len(closed_roads)} closed, {len(affected_facilities)} facility(s) affected."
            if has_damage
            else f"All {total_roads}/{total_roads} roads accessible; core infrastructure nominal."
        )
        return {
            "status": status,
            "open_roads_count": open_roads,
            "closed_roads_count": len(closed_roads),
            "closed_roads": closed_roads,
            "affected_facilities": affected_facilities,
            "resolved_interventions": resolved,
            "pending_recovery": pending,
            "message": msg,
        }

    def propose(self, context: CityContext) -> AgentReport:
        info = self.assess(context, backup_target="none")
        proposal = (
            "Coordinate road closures, power status, and recovery tracking."
            if info["pending_recovery"]
            else ""
        )
        return AgentReport(self.id, "DONE", info["message"], proposal)
