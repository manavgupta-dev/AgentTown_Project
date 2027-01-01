"""
Versioned Simulation Data Contract for AgentTown 2.0 (schema_version = "2.0").

Covers ONLY the modern multi-agent city simulator profiles:
  - "classic"  ("9-junction-agent-simulator")
  - "expanded" ("25-junction-expanded-simulator")

The legacy 4-junction live monitor model (city_data.py) is intentionally kept
separate because overlapping road IDs represent different edges.

All decision records capture deterministic rule-based Python logic only —
no fabricated conversations, confidence scores, or LLM reasoning claims.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


SCHEMA_VERSION = "2.0"
SOURCE_MODEL: Literal["9-junction-agent-simulator"] = "9-junction-agent-simulator"
CityProfileId = Literal["classic", "expanded"]
SourceModelId = Literal["9-junction-agent-simulator", "25-junction-expanded-simulator"]

ActorId = Literal[
    "emergency",
    "electricity",
    "traffic",
    "waste",
    "hospital",
    "fire",
    "weather",
    "infrastructure",
    "coordinator",
]
PatientSeverity = Literal["stable", "urgent", "critical"]
RequiredBedPool = Literal["general", "icu"]
CrisisPreset = Literal[
    "normal",
    "blackout",
    "closure",
    "both",
    "traffic_congestion",
    "urban_flooding",
    "building_fire",
    "hospital_overcapacity",
    "waste_crisis",
    "citywide_disaster",
    "custom",
]
EmergencyDistrictId = Literal["north", "central", "south", "west", "east"]


class JunctionNode(BaseModel):
    id: str
    x: int
    y: int


class RoadEdge(BaseModel):
    id: str
    start: str
    end: str
    minutes: int = Field(ge=0)
    status: Literal["open", "closed"]
    classification: str | None = None
    district: str | None = None
    has_signal: bool | None = None
    effective_minutes: int | None = None
    restriction_reason: str | None = None


class DistrictInfo(BaseModel):
    id: EmergencyDistrictId
    label: str
    junction: str
    junctions: list[str] = Field(default_factory=list)
    roads: list[str] = Field(default_factory=list)
    facilities: list[str] = Field(default_factory=list)


class FacilityNode(BaseModel):
    id: str
    kind: Literal[
        "ambulance_station",
        "hospital",
        "fire_station",
        "power_substation",
        "waste_facility",
    ]
    name: str
    junction: str
    powered: bool
    backup_assigned: bool
    district: str | None = None
    operational_status: Literal["operational", "offline", "standby_future_agent"] = "operational"
    dispatch_implemented: bool = True


class CityGraph(BaseModel):
    model_id: SourceModelId = SOURCE_MODEL
    profile: CityProfileId = "classic"
    junctions: list[JunctionNode]
    roads: list[RoadEdge]
    districts: list[DistrictInfo]
    facilities: list[FacilityNode]
    ambulance_base: str
    power_infrastructure: list[str]
    signal_junctions: list[str] = Field(default_factory=list)


class CrisisRecord(BaseModel):
    id: str
    type: Literal[
        "blackout",
        "road_closure",
        "traffic_congestion",
        "urban_flooding",
        "building_fire",
        "hospital_overcapacity",
        "waste_crisis",
    ]
    severity: Literal["low", "medium", "high", "critical"]
    affected_roads: list[str]
    affected_junctions: list[str]
    description: str


class CustomCrisisHazards(BaseModel):
    """Toggleable hazard flags for Custom Crisis Builder (reuses existing presets)."""

    model_config = ConfigDict(extra="forbid")

    traffic_congestion: bool = False
    road_closure: bool = False
    blackout: bool = False
    urban_flooding: bool = False
    building_fire: bool = False
    hospital_overcapacity: bool = False
    waste_crisis: bool = False


class ScenarioConfig(BaseModel):
    """
    Validated input contract for the existing crisis presets (and optional custom
    hazard combinations) across supported modern city profiles.
    Rejects unknown/unsupported fields (extra='forbid').
    """

    model_config = ConfigDict(extra="forbid")

    profile: CityProfileId = "classic"
    crisis: CrisisPreset = "normal"
    coordinated: bool = True
    emergency_location: EmergencyDistrictId = "central"
    patient_severity: PatientSeverity = "urgent"
    custom_hazards: CustomCrisisHazards | None = None

    @model_validator(mode="after")
    def _validate_custom_hazards(self) -> "ScenarioConfig":
        if self.crisis == "custom" and self.custom_hazards is None:
            raise ValueError("custom_hazards is required when crisis is 'custom'.")
        if self.crisis != "custom" and self.custom_hazards is not None:
            raise ValueError("custom_hazards may only be provided when crisis is 'custom'.")
        return self


class MissionLeg(BaseModel):
    nodes: list[str]
    roads: list[str]
    minutes: int = Field(ge=0)


class EmergencyMission(BaseModel):
    id: str
    vehicle_id: str
    vehicle_type: Literal["ambulance"] = "ambulance"
    patient_district: EmergencyDistrictId
    patient_label: str
    patient_junction: str
    start_junction: str
    destination_hospital_id: str
    destination_hospital_name: str
    destination_junction: str
    response_route: MissionLeg
    transport_route: MissionLeg
    response_minutes: int = Field(ge=0)
    pickup_minutes: int = Field(ge=0)
    transport_minutes: int = Field(ge=0)
    waste_delay_minutes: int = Field(ge=0)
    waste_delay_stage: Literal["stage1", "stage2", "none"]
    total_minutes: int = Field(ge=0)
    outcome: Literal["planned"] = "planned"


class EvaluatedAlternative(BaseModel):
    label: str
    option: str
    total_minutes: int | None = None
    reachable: bool
    selected: bool
    reason: str


class AgentDecisionRecord(BaseModel):
    id: str
    sequence: int = Field(ge=1)
    source_agent: ActorId
    target_agent: ActorId | None = None
    decision_type: Literal[
        "emergency_dispatch",
        "station_selection",
        "backup_request",
        "backup_allocation",
        "road_closure_check",
        "congestion_mitigation",
        "flood_check",
        "fire_hazard_check",
        "hospital_capacity_check",
        "bed_reservation",
        "patient_admission",
        "fire_response",
        "weather_assessment",
        "infrastructure_assessment",
        "route_calculation",
        "hospital_selection",
        "waste_corridor",
        "mission_summary",
    ]
    summary: str
    input_facts: dict[str, str | int | bool | list[str]]
    selected_action: str
    reason: str
    affected_roads: list[str] = Field(default_factory=list)
    affected_facilities: list[str] = Field(default_factory=list)
    alternatives: list[EvaluatedAlternative] = Field(default_factory=list)
    outcome: str | None = None


class SimulationMetrics(BaseModel):
    active_crises_count: int = Field(ge=0)
    closed_roads_count: int = Field(ge=0)
    powered_hospitals_count: int = Field(ge=0)
    total_hospitals_count: int = Field(ge=0)
    waste_delay_minutes: int = Field(ge=0)
    response_minutes: int | None = Field(default=None, ge=0)
    pickup_minutes: int | None = Field(default=None, ge=0)
    transport_minutes: int | None = Field(default=None, ge=0)
    total_mission_minutes: int | None = Field(default=None, ge=0)
    mission_status: Literal["succeeded", "failed"] = "succeeded"
    health_score: float | None = Field(default=None, ge=0, le=100)


class CitySnapshot(BaseModel):
    schema_version: Literal["2.0"] = SCHEMA_VERSION
    source_model: SourceModelId = SOURCE_MODEL
    profile: CityProfileId = "classic"
    graph: CityGraph
    crises: list[CrisisRecord]
    missions: list[EmergencyMission]
    decisions: list[AgentDecisionRecord]
    metrics: SimulationMetrics
