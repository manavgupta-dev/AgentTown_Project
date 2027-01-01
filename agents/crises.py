"""
Centralized Crisis Configuration Registry for AgentTown 2.0 (10 presets).

Covers both modern city profiles ("classic" and "expanded") with immutable,
authoritative definitions referencing only valid graph entity IDs.
The legacy 4-junction live monitor (city_data.py) is intentionally excluded.

Road Cost Composition Policy (strictly additive, deterministic, non-negative):
  effective_road_cost(r) =
      base_minutes(r)
    + signal_delay(r)          # +2 min if blackout and backup != "traffic signals"
    + congestion_delay(r)      # reduced by TRAFFIC_MITIGATION_MINUTES when coordinated
    + flood_delay(r)           # partial flooding only (severely flooded roads are CLOSED)

Waste delays are evaluated ONCE across the combined mission corridor (stage1 ∪ stage2)
and applied strictly to the first stage that traverses a conflicted road.
"""

from dataclasses import dataclass, field
from typing import Literal

from agents.map_data import CityProfile, CityProfileId

CrisisId = Literal[
    "normal",
    "closure",
    "blackout",
    "both",
    "traffic_congestion",
    "urban_flooding",
    "building_fire",
    "hospital_overcapacity",
    "waste_crisis",
    "citywide_disaster",
    "custom",
]

HazardType = Literal[
    "road_closure",
    "blackout",
    "traffic_congestion",
    "urban_flooding",
    "building_fire",
    "hospital_overcapacity",
    "waste_crisis",
]

CrisisSeverity = Literal["none", "low", "medium", "high", "critical"]
CrisisGroup = Literal["basic", "advanced"]

# Documented deterministic coordination mitigation for active congestion (min/road)
TRAFFIC_MITIGATION_MINUTES = 2

CRISIS_ORDER: tuple[CrisisId, ...] = (
    "normal",
    "closure",
    "blackout",
    "both",
    "traffic_congestion",
    "urban_flooding",
    "building_fire",
    "hospital_overcapacity",
    "waste_crisis",
    "citywide_disaster",
)


@dataclass(frozen=True)
class CrisisDefinition:
    id: CrisisId
    label: str
    short_description: str
    group: CrisisGroup
    severity: CrisisSeverity
    hazard_types: tuple[HazardType, ...] = ()
    affected_districts: tuple[str, ...] = ()
    blackout: bool = False
    closed_roads: frozenset[str] = frozenset()
    flood_closed_roads: frozenset[str] = frozenset()
    congestion_delays: dict[str, int] = field(default_factory=dict)
    flood_delays: dict[str, int] = field(default_factory=dict)
    unavailable_hospitals: frozenset[str] = frozenset()
    waste_conflict_roads: frozenset[str] = frozenset()
    waste_delay_minutes: int = 3
    fire_junction: str | None = None
    fire_label: str | None = None
    traffic_mitigation_enabled: bool = False

    @property
    def all_closed_roads(self) -> frozenset[str]:
        return self.closed_roads | self.flood_closed_roads

    @property
    def all_affected_roads(self) -> list[str]:
        roads = (
            set(self.closed_roads)
            | set(self.flood_closed_roads)
            | set(self.congestion_delays.keys())
            | set(self.flood_delays.keys())
            | set(self.waste_conflict_roads)
        )
        return sorted(roads)

    def to_public_dict(self) -> dict:
        return {
            "id": self.id,
            "label": self.label,
            "short_description": self.short_description,
            "group": self.group,
            "severity": self.severity,
            "hazard_types": list(self.hazard_types),
            "affected_districts": list(self.affected_districts),
            "blackout": self.blackout,
            "closed_roads": sorted(self.all_closed_roads),
            "flood_closed_roads": sorted(self.flood_closed_roads),
            "congestion_delays": dict(sorted(self.congestion_delays.items())),
            "flood_delays": dict(sorted(self.flood_delays.items())),
            "unavailable_hospitals": sorted(self.unavailable_hospitals),
            "waste_conflict_roads": sorted(self.waste_conflict_roads),
            "waste_delay_minutes": self.waste_delay_minutes if self.waste_conflict_roads else 0,
            "fire_junction": self.fire_junction,
            "fire_label": self.fire_label,
            "traffic_mitigation_enabled": self.traffic_mitigation_enabled,
            "affected_roads": self.all_affected_roads,
        }


def _build_classic_crises(profile: CityProfile) -> dict[CrisisId, CrisisDefinition]:
    return {
        "normal": CrisisDefinition(
            id="normal",
            label="Normal Operations",
            short_description="All roads open, power stable",
            group="basic",
            severity="none",
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
        ),
        "closure": CrisisDefinition(
            id="closure",
            label="Road Closure",
            short_description="Road R1 blocked",
            group="basic",
            severity="medium",
            hazard_types=("road_closure",),
            affected_districts=("north",),
            closed_roads=profile.closure_roads,
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
        ),
        "blackout": CrisisDefinition(
            id="blackout",
            label="Power Failure",
            short_description="North District outage",
            group="basic",
            severity="high",
            hazard_types=("blackout",),
            affected_districts=("north",),
            blackout=True,
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
        ),
        "both": CrisisDefinition(
            id="both",
            label="Combined Emergency",
            short_description="Power outage + R1 blocked",
            group="basic",
            severity="high",
            hazard_types=("blackout", "road_closure"),
            affected_districts=("north",),
            blackout=True,
            closed_roads=profile.closure_roads,
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
        ),
        "traffic_congestion": CrisisDefinition(
            id="traffic_congestion",
            label="Heavy Traffic Congestion",
            short_description="Severe delays on R3, R4, R8",
            group="advanced",
            severity="medium",
            hazard_types=("traffic_congestion",),
            affected_districts=("central",),
            congestion_delays={"R3": 5, "R4": 5, "R8": 4},
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
            traffic_mitigation_enabled=True,
        ),
        "urban_flooding": CrisisDefinition(
            id="urban_flooding",
            label="Urban Flooding",
            short_description="R5, R11 flooded closed; R6, R10 slow",
            group="advanced",
            severity="high",
            hazard_types=("urban_flooding", "road_closure"),
            affected_districts=("south", "central"),
            flood_closed_roads=frozenset({"R5", "R11"}),
            flood_delays={"R6": 4, "R10": 3},
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
        ),
        "building_fire": CrisisDefinition(
            id="building_fire",
            label="Building Fire",
            short_description="Central fire (B2); R4 closed, smoke delay",
            group="advanced",
            severity="high",
            hazard_types=("building_fire", "road_closure"),
            affected_districts=("central",),
            closed_roads=frozenset({"R4"}),
            congestion_delays={"R8": 3, "R3": 2},
            fire_junction="B2",
            fire_label="Central Tower Fire",
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
        ),
        "hospital_overcapacity": CrisisDefinition(
            id="hospital_overcapacity",
            label="Hospital Overcapacity",
            short_description="North Hospital full — divert patients",
            group="advanced",
            severity="medium",
            hazard_types=("hospital_overcapacity",),
            affected_districts=("north",),
            unavailable_hospitals=frozenset({"A3"}),
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
        ),
        "waste_crisis": CrisisDefinition(
            id="waste_crisis",
            label="Waste Collection Crisis",
            short_description="Truck blockages on R5, R10, R11",
            group="advanced",
            severity="medium",
            hazard_types=("waste_crisis",),
            affected_districts=("south", "central"),
            waste_conflict_roads=frozenset({"R10", "R5", "R11"}),
            waste_delay_minutes=4,
        ),
        "citywide_disaster": CrisisDefinition(
            id="citywide_disaster",
            label="Citywide Disaster",
            short_description="Blackout, flood, fire, full hospital & traffic",
            group="advanced",
            severity="critical",
            hazard_types=(
                "blackout",
                "road_closure",
                "urban_flooding",
                "building_fire",
                "hospital_overcapacity",
                "traffic_congestion",
                "waste_crisis",
            ),
            affected_districts=("north", "central", "south"),
            blackout=True,
            closed_roads=frozenset({"R1"}),
            flood_closed_roads=frozenset({"R5"}),
            congestion_delays={"R4": 4, "R8": 3},
            flood_delays={"R11": 3},
            unavailable_hospitals=frozenset({"A3"}),
            waste_conflict_roads=frozenset({"R10"}),
            waste_delay_minutes=3,
            fire_junction="B2",
            fire_label="Central District Fire",
            traffic_mitigation_enabled=True,
        ),
    }


def _build_expanded_crises(profile: CityProfile) -> dict[CrisisId, CrisisDefinition]:
    return {
        "normal": CrisisDefinition(
            id="normal",
            label="Normal Operations",
            short_description="All roads open, power stable",
            group="basic",
            severity="none",
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
        ),
        "closure": CrisisDefinition(
            id="closure",
            label="Road Closure",
            short_description="2 roads blocked (R6, R10)",
            group="basic",
            severity="medium",
            hazard_types=("road_closure",),
            affected_districts=("central", "west"),
            closed_roads=profile.closure_roads,
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
        ),
        "blackout": CrisisDefinition(
            id="blackout",
            label="Power Failure",
            short_description="North Substation (A4) outage",
            group="basic",
            severity="high",
            hazard_types=("blackout",),
            affected_districts=("north",),
            blackout=True,
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
        ),
        "both": CrisisDefinition(
            id="both",
            label="Combined Emergency",
            short_description="Substation outage + R6, R10 blocked",
            group="basic",
            severity="high",
            hazard_types=("blackout", "road_closure"),
            affected_districts=("north", "central", "west"),
            blackout=True,
            closed_roads=profile.closure_roads,
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
        ),
        "traffic_congestion": CrisisDefinition(
            id="traffic_congestion",
            label="Heavy Traffic Congestion",
            short_description="Gridlock on central spine (R6, R7, R10, R11, R30)",
            group="advanced",
            severity="medium",
            hazard_types=("traffic_congestion",),
            affected_districts=("central",),
            congestion_delays={"R6": 4, "R7": 4, "R10": 5, "R11": 5, "R30": 4},
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
            traffic_mitigation_enabled=True,
        ),
        "urban_flooding": CrisisDefinition(
            id="urban_flooding",
            label="Urban Flooding",
            short_description="R13, R14, R28 flooded closed; SW roads slow",
            group="advanced",
            severity="high",
            hazard_types=("urban_flooding", "road_closure"),
            affected_districts=("south", "west"),
            flood_closed_roads=frozenset({"R13", "R14", "R28"}),
            flood_delays={"R17": 4, "R24": 3, "R27": 3},
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
        ),
        "building_fire": CrisisDefinition(
            id="building_fire",
            label="Building Fire",
            short_description="Midtown fire (B3); R6, R7 closed, smoke delay",
            group="advanced",
            severity="high",
            hazard_types=("building_fire", "road_closure"),
            affected_districts=("central", "north"),
            closed_roads=frozenset({"R6", "R7"}),
            congestion_delays={"R29": 3, "R30": 3},
            fire_junction="B3",
            fire_label="Midtown Commercial Fire",
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
        ),
        "hospital_overcapacity": CrisisDefinition(
            id="hospital_overcapacity",
            label="Hospital Overcapacity",
            short_description="Central General (C4) full — divert patients",
            group="advanced",
            severity="medium",
            hazard_types=("hospital_overcapacity",),
            affected_districts=("central",),
            unavailable_hospitals=frozenset({"C4"}),
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
        ),
        "waste_crisis": CrisisDefinition(
            id="waste_crisis",
            label="Waste Collection Crisis",
            short_description="Blockages on R14, R15, R26, R35",
            group="advanced",
            severity="medium",
            hazard_types=("waste_crisis",),
            affected_districts=("west", "east", "central"),
            waste_conflict_roads=frozenset({"R26", "R15", "R14", "R35"}),
            waste_delay_minutes=4,
        ),
        "citywide_disaster": CrisisDefinition(
            id="citywide_disaster",
            label="Citywide Disaster",
            short_description="Blackout, flood, fire, C4 full & congestion",
            group="advanced",
            severity="critical",
            hazard_types=(
                "blackout",
                "road_closure",
                "urban_flooding",
                "building_fire",
                "hospital_overcapacity",
                "traffic_congestion",
                "waste_crisis",
            ),
            affected_districts=("north", "west", "central", "east", "south"),
            blackout=True,
            closed_roads=frozenset({"R6", "R10"}),
            flood_closed_roads=frozenset({"R13"}),
            congestion_delays={"R7": 4, "R11": 4, "R30": 3},
            flood_delays={"R14": 3, "R28": 3},
            unavailable_hospitals=frozenset({"C4"}),
            waste_conflict_roads=frozenset({"R26", "R15"}),
            waste_delay_minutes=3,
            fire_junction="B3",
            fire_label="Midtown Commercial Fire",
            traffic_mitigation_enabled=True,
        ),
    }


def get_profile_crises(profile: CityProfile) -> dict[CrisisId, CrisisDefinition]:
    if profile.id == "expanded":
        return _build_expanded_crises(profile)
    return _build_classic_crises(profile)


def get_crisis_definition(profile: CityProfile, crisis_id: str) -> CrisisDefinition:
    crises = get_profile_crises(profile)
    if crisis_id not in crises:
        raise ValueError(
            f"Unknown crisis scenario '{crisis_id}'. Supported crises: {', '.join(CRISIS_ORDER)}."
        )
    return crises[crisis_id]  # type: ignore[index]


def list_public_crises(profile: CityProfile) -> list[dict]:
    crises = get_profile_crises(profile)
    return [crises[cid].to_public_dict() for cid in CRISIS_ORDER]


def effective_road_congestion(
    road_id: str,
    congestion_delays: dict[str, int],
    traffic_mitigation_active: bool,
) -> int:
    """Compute effective congestion delay (>= 0) after optional documented mitigation."""
    raw = congestion_delays.get(road_id, 0)
    if raw <= 0:
        return 0
    if traffic_mitigation_active:
        return max(0, raw - TRAFFIC_MITIGATION_MINUTES)
    return raw


CUSTOM_HAZARD_KEYS: tuple[HazardType, ...] = (
    "traffic_congestion",
    "road_closure",
    "blackout",
    "urban_flooding",
    "building_fire",
    "hospital_overcapacity",
    "waste_crisis",
)

CUSTOM_HAZARD_LABELS: dict[str, str] = {
    "traffic_congestion": "Traffic",
    "road_closure": "Road Block",
    "blackout": "Power Outage",
    "urban_flooding": "Flooding",
    "building_fire": "Fire",
    "hospital_overcapacity": "Hospital Full",
    "waste_crisis": "Waste",
}


def compose_custom_crisis(
    profile: CityProfile,
    hazards: dict[str, bool],
) -> CrisisDefinition:
    """
    Deterministically compose a Custom CrisisDefinition by reusing existing
    profile preset definitions with strict deduplication (no doubled penalties).
    """
    unknown = set(hazards.keys()) - set(CUSTOM_HAZARD_KEYS)
    if unknown:
        raise ValueError(
            f"Unsupported custom hazard flag(s): {', '.join(sorted(unknown))}."
        )

    presets = get_profile_crises(profile)
    selected_keys = [k for k in CUSTOM_HAZARD_KEYS if hazards.get(k)]

    if not selected_keys:
        return CrisisDefinition(
            id="custom",
            label="Custom Crisis (None)",
            short_description="No custom hazards selected",
            group="advanced",
            severity="none",
            waste_conflict_roads=profile.waste_blocked_roads,
            waste_delay_minutes=3,
        )

    preset_map: dict[str, CrisisId] = {
        "traffic_congestion": "traffic_congestion",
        "road_closure": "closure",
        "blackout": "blackout",
        "urban_flooding": "urban_flooding",
        "building_fire": "building_fire",
        "hospital_overcapacity": "hospital_overcapacity",
        "waste_crisis": "waste_crisis",
    }

    blackout = False
    closed_roads: set[str] = set()
    flood_closed_roads: set[str] = set()
    congestion_delays: dict[str, int] = {}
    flood_delays: dict[str, int] = {}
    unavailable_hospitals: set[str] = set()
    waste_conflict_roads: set[str] = set()
    waste_delay_minutes = 3
    fire_junction: str | None = None
    fire_label: str | None = None
    affected_districts: list[str] = []
    traffic_mitigation_enabled = False

    for key in selected_keys:
        src = presets[preset_map[key]]
        blackout = blackout or src.blackout
        closed_roads.update(src.closed_roads)
        flood_closed_roads.update(src.flood_closed_roads)
        # Prevent duplicate additive penalties: take max per road, never sum
        for rid, delay in src.congestion_delays.items():
            congestion_delays[rid] = max(congestion_delays.get(rid, 0), delay)
        for rid, delay in src.flood_delays.items():
            flood_delays[rid] = max(flood_delays.get(rid, 0), delay)
        unavailable_hospitals.update(src.unavailable_hospitals)
        if key == "waste_crisis":
            waste_conflict_roads.update(src.waste_conflict_roads)
            waste_delay_minutes = max(waste_delay_minutes, src.waste_delay_minutes)
        if src.fire_junction and fire_junction is None:
            fire_junction = src.fire_junction
            fire_label = src.fire_label
        if src.traffic_mitigation_enabled:
            traffic_mitigation_enabled = True
        for dist in src.affected_districts:
            if dist not in affected_districts:
                affected_districts.append(dist)

    # Disjointness: a closed or flood-closed road never carries a partial delay penalty
    all_closed = closed_roads | flood_closed_roads
    flood_delays = {r: d for r, d in flood_delays.items() if r not in all_closed}
    congestion_delays = {r: d for r, d in congestion_delays.items() if r not in all_closed}
    closed_only = closed_roads - flood_closed_roads

    if not waste_conflict_roads:
        waste_conflict_roads = set(profile.waste_blocked_roads)

    count = len(selected_keys)
    severity: CrisisSeverity
    if count >= 5:
        severity = "critical"
    elif count >= 3 or blackout or "urban_flooding" in selected_keys or "building_fire" in selected_keys:
        severity = "high"
    else:
        severity = "medium"

    short_labels = [CUSTOM_HAZARD_LABELS[k] for k in selected_keys]
    return CrisisDefinition(
        id="custom",
        label=f"Custom ({', '.join(short_labels)})",
        short_description=f"{count} combined hazard(s): {', '.join(short_labels)}",
        group="advanced",
        severity=severity,
        hazard_types=tuple(selected_keys),
        affected_districts=tuple(affected_districts),
        blackout=blackout,
        closed_roads=frozenset(closed_only),
        flood_closed_roads=frozenset(flood_closed_roads),
        congestion_delays=congestion_delays,
        flood_delays=flood_delays,
        unavailable_hospitals=frozenset(unavailable_hospitals),
        waste_conflict_roads=frozenset(waste_conflict_roads),
        waste_delay_minutes=waste_delay_minutes,
        fire_junction=fire_junction,
        fire_label=fire_label,
        traffic_mitigation_enabled=traffic_mitigation_enabled,
    )
