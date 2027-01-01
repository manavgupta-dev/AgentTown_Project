"""
Authoritative City Profile Registry for AgentTown 2.0.

Contains two strictly separated modern multi-agent city profiles:
  - "classic":  9 junctions, 12 roads, 2 hospitals, 1 ambulance station, 3 districts.
                Preserves exact V1 topology, weights, crises, and outcomes.
  - "expanded": 25 junctions (5x5), 40 roads, 3 hospitals, 2 ambulance stations,
                2 fire stations (infrastructure only), 2 power substations,
                2 waste facilities, 5 districts, 16 traffic signal intersections.

The legacy 4-junction live monitor (city_data.py) is intentionally NOT merged here.
All profile definitions are treated as immutable templates; helpers return fresh copies.
"""

from dataclasses import dataclass
from typing import Literal

CityProfileId = Literal["classic", "expanded"]
DEFAULT_CITY_PROFILE: CityProfileId = "classic"
PICKUP_MINUTES = 2


@dataclass(frozen=True)
class CityProfile:
    id: CityProfileId
    label: str
    description: str
    source_model: Literal["9-junction-agent-simulator", "25-junction-expanded-simulator"]
    junctions: dict[str, dict[str, int]]
    roads: tuple[dict, ...]
    hospitals: tuple[dict, ...]
    ambulance_stations: tuple[dict, ...]
    fire_stations: tuple[dict, ...]
    power_substations: tuple[dict, ...]
    waste_facilities: tuple[dict, ...]
    districts: tuple[dict, ...]
    emergency_locations: dict[str, dict[str, str]]
    default_emergency_district: str
    signal_junctions: tuple[str, ...]
    blackout_district: str
    blackout_affected_hospitals: frozenset[str]
    blackout_affected_substation: str
    blackout_description: str
    closure_roads: frozenset[str]
    waste_blocked_roads: frozenset[str]
    pickup_minutes: int = PICKUP_MINUTES

    @property
    def ambulance_base(self) -> str:
        return self.ambulance_stations[0]["junction"]

    @property
    def blackout_primary_hospital_name(self) -> str:
        for h in self.hospitals:
            if h["junction"] in self.blackout_affected_hospitals:
                return h["name"]
        return self.hospitals[0]["name"]

    def to_crisis_configs(self) -> dict[str, tuple[bool, frozenset[str]]]:
        return {
            "normal": (False, frozenset()),
            "blackout": (True, frozenset()),
            "closure": (False, self.closure_roads),
            "both": (True, self.closure_roads),
        }


# ---------------------------------------------------------------------------
# CLASSIC PROFILE (9 junctions, 12 roads) — EXACT V1 VALUES PRESERVED
# ---------------------------------------------------------------------------

JUNCTIONS = {
    "A1": {"x": 145, "y": 90},
    "A2": {"x": 350, "y": 90},
    "A3": {"x": 555, "y": 90},
    "B1": {"x": 145, "y": 205},
    "B2": {"x": 350, "y": 205},
    "B3": {"x": 555, "y": 205},
    "C1": {"x": 145, "y": 320},
    "C2": {"x": 350, "y": 320},
    "C3": {"x": 555, "y": 320},
}

ROADS = [
    {"id": "R1", "start": "A1", "end": "A2", "minutes": 3},
    {"id": "R2", "start": "A2", "end": "A3", "minutes": 3},
    {"id": "R3", "start": "B1", "end": "B2", "minutes": 3},
    {"id": "R4", "start": "B2", "end": "B3", "minutes": 3},
    {"id": "R5", "start": "C1", "end": "C2", "minutes": 3},
    {"id": "R6", "start": "C2", "end": "C3", "minutes": 3},
    {"id": "R7", "start": "A1", "end": "B1", "minutes": 4},
    {"id": "R8", "start": "A2", "end": "B2", "minutes": 4},
    {"id": "R9", "start": "A3", "end": "B3", "minutes": 4},
    {"id": "R10", "start": "B1", "end": "C1", "minutes": 2},
    {"id": "R11", "start": "B2", "end": "C2", "minutes": 4},
    {"id": "R12", "start": "B3", "end": "C3", "minutes": 5},
]

HOSPITALS = [
    {"name": "North Hospital", "junction": "A3"},
    {"name": "South Hospital", "junction": "C3"},
]
AMBULANCE_BASE = "A1"
DEFAULT_EMERGENCY_DISTRICT = "central"
EMERGENCY_LOCATIONS = {
    "north": {"label": "North District", "junction": "A2"},
    "central": {"label": "Central District", "junction": "B2"},
    "south": {"label": "South District", "junction": "C2"},
}
WASTE_BLOCKED_ROADS = frozenset({"R10"})

CLASSIC_PROFILE = CityProfile(
    id="classic",
    label="Classic City",
    description="Original 9-junction, 12-road simulation with 2 hospitals and 1 ambulance station.",
    source_model="9-junction-agent-simulator",
    junctions=JUNCTIONS,
    roads=tuple(ROADS),
    hospitals=tuple(HOSPITALS),
    ambulance_stations=(
        {
            "id": "station-a1",
            "name": "Ambulance Station",
            "junction": "A1",
            "district": "north",
        },
    ),
    fire_stations=(),
    power_substations=(
        {
            "id": "substation-north",
            "name": "North Grid Substation",
            "junction": "A3",
            "district": "north",
        },
    ),
    waste_facilities=(),
    districts=(
        {
            "id": "north",
            "label": "North District",
            "junction": "A2",
            "junctions": ["A1", "A2", "A3"],
        },
        {
            "id": "central",
            "label": "Central District",
            "junction": "B2",
            "junctions": ["B1", "B2", "B3"],
        },
        {
            "id": "south",
            "label": "South District",
            "junction": "C2",
            "junctions": ["C1", "C2", "C3"],
        },
    ),
    emergency_locations=EMERGENCY_LOCATIONS,
    default_emergency_district=DEFAULT_EMERGENCY_DISTRICT,
    signal_junctions=("A2", "B1", "B2", "B3", "C2"),
    blackout_district="north",
    blackout_affected_hospitals=frozenset({"A3"}),
    blackout_affected_substation="substation-north",
    blackout_description="North District transformer failure; one mobile backup unit available.",
    closure_roads=frozenset({"R1"}),
    waste_blocked_roads=WASTE_BLOCKED_ROADS,
)


# ---------------------------------------------------------------------------
# EXPANDED PROFILE (25 junctions, 40 roads, 5 districts, 3 hospitals, 2 EMS)
# ---------------------------------------------------------------------------

EXPANDED_ROWS = ("A", "B", "C", "D", "E")
EXPANDED_COLS = (1, 2, 3, 4, 5)
EXPANDED_JUNCTIONS: dict[str, dict[str, int]] = {
    f"{row}{col}": {"x": 100 + (col - 1) * 140, "y": 80 + r_idx * 100}
    for r_idx, row in enumerate(EXPANDED_ROWS)
    for col in EXPANDED_COLS
}

EXPANDED_DISTRICTS: tuple[dict, ...] = (
    {
        "id": "north",
        "label": "North District",
        "junction": "A3",
        "junctions": ["A1", "A2", "A3", "A4", "A5"],
    },
    {
        "id": "west",
        "label": "West District",
        "junction": "B2",
        "junctions": ["B1", "B2", "C1", "C2", "D1"],
    },
    {
        "id": "central",
        "label": "Central District",
        "junction": "C3",
        "junctions": ["B3", "B4", "C3", "C4", "D3"],
    },
    {
        "id": "east",
        "label": "East District",
        "junction": "C5",
        "junctions": ["B5", "C5", "D4", "D5"],
    },
    {
        "id": "south",
        "label": "South District",
        "junction": "E3",
        "junctions": ["D2", "E1", "E2", "E3", "E4", "E5"],
    },
)

_JUNCTION_TO_DISTRICT: dict[str, str] = {
    jid: d["id"]
    for d in EXPANDED_DISTRICTS
    for jid in d["junctions"]
}

EXPANDED_SIGNALS: tuple[str, ...] = (
    "A2", "A3", "A4",
    "B1", "B2", "B3", "B4", "B5",
    "C1", "C2", "C3", "C4", "C5",
    "D2", "D3", "D4",
)

_EXPANDED_ROADS_RAW = [
    # Horizontal Row A (arterial)
    ("R1", "A1", "A2", 3, "arterial"),
    ("R2", "A2", "A3", 3, "arterial"),
    ("R3", "A3", "A4", 3, "arterial"),
    ("R4", "A4", "A5", 4, "arterial"),
    # Horizontal Row B (central boulevard)
    ("R5", "B1", "B2", 3, "avenue"),
    ("R6", "B2", "B3", 2, "avenue"),
    ("R7", "B3", "B4", 3, "avenue"),
    ("R8", "B4", "B5", 3, "avenue"),
    # Horizontal Row C (main east-west avenue)
    ("R9", "C1", "C2", 3, "avenue"),
    ("R10", "C2", "C3", 2, "avenue"),
    ("R11", "C3", "C4", 2, "avenue"),
    ("R12", "C4", "C5", 3, "avenue"),
    # Horizontal Row D (connector)
    ("R13", "D1", "D2", 3, "connector"),
    ("R14", "D2", "D3", 3, "connector"),
    ("R15", "D3", "D4", 3, "connector"),
    ("R16", "D4", "D5", 4, "connector"),
    # Horizontal Row E (south ring)
    ("R17", "E1", "E2", 4, "ring"),
    ("R18", "E2", "E3", 3, "ring"),
    ("R19", "E3", "E4", 3, "ring"),
    ("R20", "E4", "E5", 3, "ring"),
    # Vertical Col 1
    ("R21", "A1", "B1", 4, "ring"),
    ("R22", "B1", "C1", 3, "connector"),
    ("R23", "C1", "D1", 3, "connector"),
    ("R24", "D1", "E1", 4, "ring"),
    # Vertical Col 2
    ("R25", "A2", "B2", 3, "avenue"),
    ("R26", "B2", "C2", 3, "avenue"),
    ("R27", "C2", "D2", 2, "avenue"),
    ("R28", "D2", "E2", 3, "avenue"),
    # Vertical Col 3 (central spine)
    ("R29", "A3", "B3", 3, "arterial"),
    ("R30", "B3", "C3", 2, "arterial"),
    ("R31", "C3", "D3", 2, "arterial"),
    ("R32", "D3", "E3", 3, "arterial"),
    # Vertical Col 4
    ("R33", "A4", "B4", 3, "avenue"),
    ("R34", "B4", "C4", 3, "avenue"),
    ("R35", "C4", "D4", 3, "avenue"),
    ("R36", "D4", "E4", 3, "avenue"),
    # Vertical Col 5
    ("R37", "A5", "B5", 4, "ring"),
    ("R38", "B5", "C5", 3, "connector"),
    ("R39", "C5", "D5", 3, "connector"),
    ("R40", "D5", "E5", 4, "ring"),
]

_SIGNAL_SET = frozenset(EXPANDED_SIGNALS)
EXPANDED_ROADS: tuple[dict, ...] = tuple(
    {
        "id": rid,
        "start": start,
        "end": end,
        "minutes": minutes,
        "classification": cls,
        "district": _JUNCTION_TO_DISTRICT[start],
        "has_signal": start in _SIGNAL_SET or end in _SIGNAL_SET,
    }
    for rid, start, end, minutes, cls in _EXPANDED_ROADS_RAW
)

EXPANDED_EMERGENCY_LOCATIONS: dict[str, dict[str, str]] = {
    "north": {"label": "North District", "junction": "A3"},
    "west": {"label": "West District", "junction": "B2"},
    "central": {"label": "Central District", "junction": "C3"},
    "east": {"label": "East District", "junction": "C5"},
    "south": {"label": "South District", "junction": "E3"},
}

EXPANDED_PROFILE = CityProfile(
    id="expanded",
    label="Expanded City",
    description="5×5 metropolitan grid: 25 junctions, 40 roads, 3 hospitals, 2 ambulance stations, 2 fire stations, 2 substations, and 2 waste facilities.",
    source_model="25-junction-expanded-simulator",
    junctions=EXPANDED_JUNCTIONS,
    roads=EXPANDED_ROADS,
    hospitals=(
        {"id": "hospital-a5", "name": "North Medical Center", "junction": "A5", "district": "north"},
        {"id": "hospital-c4", "name": "Central General Hospital", "junction": "C4", "district": "central"},
        {"id": "hospital-e2", "name": "South Community Hospital", "junction": "E2", "district": "south"},
    ),
    ambulance_stations=(
        {"id": "station-a1", "name": "North-West EMS Station", "junction": "A1", "district": "north"},
        {"id": "station-e5", "name": "South-East EMS Station", "junction": "E5", "district": "south"},
    ),
    fire_stations=(
        {"id": "fire-b1", "name": "West Fire Station", "junction": "B1", "district": "west"},
        {"id": "fire-d5", "name": "East Fire Station", "junction": "D5", "district": "east"},
    ),
    power_substations=(
        {"id": "substation-a4", "name": "North Substation", "junction": "A4", "district": "north"},
        {"id": "substation-d2", "name": "South-West Substation", "junction": "D2", "district": "south"},
    ),
    waste_facilities=(
        {"id": "waste-b2", "name": "West Recycling Depot", "junction": "B2", "district": "west", "roads": ["R26"]},
        {"id": "waste-d4", "name": "East Transfer Station", "junction": "D4", "district": "east", "roads": ["R15"]},
    ),
    districts=EXPANDED_DISTRICTS,
    emergency_locations=EXPANDED_EMERGENCY_LOCATIONS,
    default_emergency_district="central",
    signal_junctions=EXPANDED_SIGNALS,
    blackout_district="north",
    blackout_affected_hospitals=frozenset({"A5"}),
    blackout_affected_substation="substation-a4",
    blackout_description="North Substation failure impacts North Medical Center (A5) and traffic signals; one mobile backup unit available.",
    closure_roads=frozenset({"R6", "R10"}),
    waste_blocked_roads=frozenset({"R26", "R15"}),
)

CITY_PROFILES: dict[CityProfileId, CityProfile] = {
    "classic": CLASSIC_PROFILE,
    "expanded": EXPANDED_PROFILE,
}


def get_city_profile(profile_id: str = DEFAULT_CITY_PROFILE) -> CityProfile:
    if profile_id not in CITY_PROFILES:
        raise ValueError(
            f"Unknown city profile '{profile_id}'. Supported profiles: {', '.join(CITY_PROFILES)}."
        )
    return CITY_PROFILES[profile_id]  # type: ignore[index]


def _district_roads(profile: CityProfile, district_junctions: set[str]) -> list[str]:
    return [
        r["id"]
        for r in profile.roads
        if r["start"] in district_junctions or r["end"] in district_junctions
    ]


def _district_facilities(profile: CityProfile, district_id: str) -> list[str]:
    ids: list[str] = []
    for st in profile.ambulance_stations:
        if st.get("district") == district_id:
            ids.append(st["id"])
    for hosp in profile.hospitals:
        if hosp.get("district") == district_id:
            ids.append(hosp.get("id", f"hospital-{hosp['junction'].lower()}"))
    for fs in profile.fire_stations:
        if fs.get("district") == district_id:
            ids.append(fs["id"])
    for sub in profile.power_substations:
        if sub.get("district") == district_id:
            ids.append(sub["id"])
    for wf in profile.waste_facilities:
        if wf.get("district") == district_id:
            ids.append(wf["id"])
    return ids


def get_city_map(profile_id: str = DEFAULT_CITY_PROFILE) -> dict:
    profile = get_city_profile(profile_id)
    districts_payload = []
    for d in profile.districts:
        jset = set(d["junctions"])
        districts_payload.append(
            {
                "id": d["id"],
                "label": d["label"],
                "junction": d["junction"],
                "junctions": list(d["junctions"]),
                "roads": _district_roads(profile, jset),
                "facilities": _district_facilities(profile, d["id"]),
            }
        )

    return {
        "schema_version": "2.0",
        "profile": profile.id,
        "profile_label": profile.label,
        "source_model": profile.source_model,
        "available_profiles": [
            {
                "id": p.id,
                "label": p.label,
                "description": p.description,
                "junction_count": len(p.junctions),
                "road_count": len(p.roads),
                "hospital_count": len(p.hospitals),
                "ambulance_station_count": len(p.ambulance_stations),
                "fire_station_count": len(p.fire_stations),
                "substation_count": len(p.power_substations),
                "waste_facility_count": len(p.waste_facilities),
                "signal_count": len(p.signal_junctions),
            }
            for p in CITY_PROFILES.values()
        ],
        "junctions": [
            {"id": junction, **coordinates}
            for junction, coordinates in profile.junctions.items()
        ],
        "roads": [road.copy() for road in profile.roads],
        "hospitals": [hospital.copy() for hospital in profile.hospitals],
        "ambulance_base": profile.ambulance_base,
        "ambulance_stations": [st.copy() for st in profile.ambulance_stations],
        "fire_stations": [
            {
                **fs.copy(),
                "operational_status": "standby_future_agent",
                "dispatch_implemented": False,
            }
            for fs in profile.fire_stations
        ],
        "power_substations": [sub.copy() for sub in profile.power_substations],
        "waste_facilities": [
            {**wf.copy(), "roads": list(wf.get("roads", []))}
            for wf in profile.waste_facilities
        ],
        "signal_junctions": list(profile.signal_junctions),
        "districts": districts_payload,
        "emergency_locations": [
            {"district": district, **details}
            for district, details in profile.emergency_locations.items()
        ],
        "default_emergency_district": profile.default_emergency_district,
        "blackout_affected_hospitals": sorted(profile.blackout_affected_hospitals),
        "waste_blocked_roads": sorted(profile.waste_blocked_roads),
        "pickup_minutes": profile.pickup_minutes,
        "available_crises": _list_crises_safe(profile),
        "initial_hospitals": _build_initial_hospitals(profile),
    }


def _list_crises_safe(profile: CityProfile) -> list[dict]:
    from agents.crises import list_public_crises

    return list_public_crises(profile)


def _build_initial_hospitals(profile: CityProfile) -> list[dict]:
    from agents.base import CityContext
    from agents.hospital import HospitalAgent

    ctx = CityContext(
        crisis_name="normal",
        blackout=False,
        closed_roads=frozenset(),
        emergency_junction=profile.emergency_locations[profile.default_emergency_district]["junction"],
        profile=profile,
    )
    states = HospitalAgent().init_states(ctx, backup_target="none")
    return [states[h["junction"]].to_dict() for h in profile.hospitals]
