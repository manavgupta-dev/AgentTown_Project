"""
Deterministic Simulated City Health Index (0-100) for AgentTown 2.0.

All scores are computed strictly from authoritative simulation outputs with
identical formulas and weights for Teamwork ON and Teamwork OFF.
No random values, no fabricated savings, no separate scoring path per mode.

Weights (sum = 100):
  1. Road accessibility:          25%
       25 * (open_roads / total_roads)
  2. Power availability:          20%
       20 * (powered_hospitals / total_hospitals) * signal_factor
       where signal_factor = 0.75 if blackout and backup != "traffic signals", else 1.0
  3. Hospital readiness:          20%
       20 * (0.6 * eligible_ratio + 0.4 * required_bed_avail_ratio)
  4. Emergency mission perf.:     25%
       0.0 if mission failed or total_mission_minutes is missing
       else 25 * clamp(1 - max(0, total_mission_minutes - 12) / 30, 0, 1)
  5. Unresolved hazards:          10%
       max(0, 10 - 2.5 * unresolved_count)
       (a contained fire is not counted as an unresolved hazard)
"""

from __future__ import annotations

WEIGHT_ROAD = 25.0
WEIGHT_POWER = 20.0
WEIGHT_HOSPITAL = 20.0
WEIGHT_MISSION = 25.0
WEIGHT_HAZARDS = 10.0

MISSION_OPTIMAL_MINUTES = 12.0
MISSION_SPAN_MINUTES = 30.0
HAZARD_PENALTY = 2.5
DARK_SIGNAL_FACTOR = 0.75


def _clamp(value: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, value))


def _grade(score: float) -> str:
    if score >= 85.0:
        return "Healthy"
    if score >= 65.0:
        return "Strained"
    if score >= 40.0:
        return "Degraded"
    return "Critical"


def compute_city_health_score(
    *,
    total_roads: int,
    closed_roads_count: int,
    total_hospitals: int,
    powered_hospitals_count: int,
    blackout: bool,
    backup_target: str,
    hospital_states_final: list[dict] | None,
    required_resource: str,
    mission_status: str,
    total_mission_minutes: int | None,
    unresolved_hazards: list[str] | None,
    fire_status: str | None = None,
) -> dict:
    """Compute a deterministic 0-100 simulated city health index and breakdown."""
    missing_metrics: list[str] = []

    # 1. Road accessibility (25%)
    if total_roads <= 0:
        road_ratio = 0.0
        missing_metrics.append("total_roads")
    else:
        open_roads = max(0, total_roads - max(0, closed_roads_count))
        road_ratio = _clamp(open_roads / total_roads)
    road_score = round(WEIGHT_ROAD * road_ratio, 1)

    # 2. Power availability (20%)
    if total_hospitals <= 0:
        power_ratio = 0.0
        signal_factor = 0.0
        missing_metrics.append("total_hospitals")
    else:
        hosp_power_ratio = _clamp(powered_hospitals_count / total_hospitals)
        signals_dark = bool(blackout and backup_target != "traffic signals")
        signal_factor = DARK_SIGNAL_FACTOR if signals_dark else 1.0
        power_ratio = _clamp(hosp_power_ratio * signal_factor)
    power_score = round(WEIGHT_POWER * power_ratio, 1)

    # 3. Hospital readiness (20%)
    if not hospital_states_final or total_hospitals <= 0:
        hosp_score = 0.0
        eligible_count = 0
        avail_beds = 0
        total_beds = 0
        missing_metrics.append("hospital_states_final")
    else:
        eligible_count = 0
        avail_beds = 0
        total_beds = 0
        for h in hospital_states_final:
            pool = h.get(required_resource) or {}
            p_avail = int(pool.get("available", 0))
            p_total = int(pool.get("total", 0))
            total_beds += max(0, p_total)
            if h.get("powered") and not h.get("admission_suspended", False):
                avail_beds += max(0, p_avail)
                if p_avail > 0:
                    eligible_count += 1
        eligible_ratio = _clamp(eligible_count / total_hospitals)
        bed_ratio = _clamp(avail_beds / total_beds) if total_beds > 0 else 0.0
        hosp_score = round(WEIGHT_HOSPITAL * (0.6 * eligible_ratio + 0.4 * bed_ratio), 1)

    # 4. Emergency mission performance (25%)
    if mission_status != "succeeded" or total_mission_minutes is None:
        mission_score = 0.0
        if mission_status == "succeeded" and total_mission_minutes is None:
            missing_metrics.append("total_mission_minutes")
        mission_detail = "Failed or unreachable mission (0/25)"
    else:
        delay_over_opt = max(0.0, float(total_mission_minutes) - MISSION_OPTIMAL_MINUTES)
        perf_ratio = _clamp(1.0 - delay_over_opt / MISSION_SPAN_MINUTES)
        mission_score = round(WEIGHT_MISSION * perf_ratio, 1)
        mission_detail = f"{total_mission_minutes} min simulated total (baseline {int(MISSION_OPTIMAL_MINUTES)}m)"

    # 5. Unresolved hazards (10%)
    raw_hazards = list(unresolved_hazards or [])
    effective_unresolved = [
        h
        for h in raw_hazards
        if not (
            fire_status == "contained"
            and "fire" in h.lower()
            and "no fire & rescue agent" in h.lower()
        )
    ]
    hazard_count = len(effective_unresolved)
    hazard_score = round(max(0.0, WEIGHT_HAZARDS - HAZARD_PENALTY * hazard_count), 1)

    overall = round(
        max(
            0.0,
            min(
                100.0,
                road_score + power_score + hosp_score + mission_score + hazard_score,
            ),
        ),
        1,
    )

    return {
        "score": overall,
        "max_score": 100,
        "grade": _grade(overall),
        "label": "Simulated City Health Index",
        "formula_version": "1.0",
        "missing_metrics": missing_metrics,
        "components": [
            {
                "id": "road_accessibility",
                "label": "Road Accessibility",
                "weight": int(WEIGHT_ROAD),
                "score": road_score,
                "max_score": int(WEIGHT_ROAD),
                "detail": f"{max(0, total_roads - closed_roads_count)}/{total_roads} roads open",
            },
            {
                "id": "power_availability",
                "label": "Power Availability",
                "weight": int(WEIGHT_POWER),
                "score": power_score,
                "max_score": int(WEIGHT_POWER),
                "detail": (
                    f"{powered_hospitals_count}/{total_hospitals} hospitals powered · signals "
                    f"{'dark' if blackout and backup_target != 'traffic signals' else 'online'}"
                ),
            },
            {
                "id": "hospital_readiness",
                "label": "Hospital Readiness",
                "weight": int(WEIGHT_HOSPITAL),
                "score": hosp_score,
                "max_score": int(WEIGHT_HOSPITAL),
                "detail": f"{eligible_count}/{total_hospitals} accepting · {avail_beds}/{total_beds} {required_resource.upper()} beds open",
            },
            {
                "id": "emergency_performance",
                "label": "Mission Performance",
                "weight": int(WEIGHT_MISSION),
                "score": mission_score,
                "max_score": int(WEIGHT_MISSION),
                "detail": mission_detail,
            },
            {
                "id": "unresolved_hazards",
                "label": "Hazard Containment",
                "weight": int(WEIGHT_HAZARDS),
                "score": hazard_score,
                "max_score": int(WEIGHT_HAZARDS),
                "detail": (
                    "All hazards contained"
                    if hazard_count == 0
                    else f"{hazard_count} unresolved hazard(s)"
                ),
            },
        ],
    }
