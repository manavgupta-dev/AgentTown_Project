"""
Versioned Simulation Data Contract for AgentTown 2.0 (schema_version = "2.0").

Covers ONLY the modern 9-junction agent simulator ("9-junction-agent-simulator").
The legacy 4-junction live monitor model (city_data.py) is intentionally kept
separate because overlapping road IDs (R2-R4) represent different edges.

All decision records capture deterministic rule-based Python logic only —
no fabricated conversations, confidence scores, or LLM reasoning claims.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


SCHEMA_VERSION = "2.0"
SOURCE_MODEL: Literal["9-junction-agent-simulator"] = "9-junction-agent-simulator"

ActorId = Literal["emergency", "electricity", "traffic", "waste", "coordinator"]
CrisisPreset = Literal["normal", "blackout", "closure", "both"]
EmergencyDistrictId = Literal["north", "central", "south"]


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


class DistrictInfo(BaseModel):
    id: EmergencyDistrictId
    label: str
    junction: str


class FacilityNode(BaseModel):
    id: str
    kind: Literal["ambulance_station", "hospital"]
    name: str
    junction: str
    powered: bool
    backup_assigned: bool


class CityGraph(BaseModel):
    model_id: Literal["9-junction-agent-simulator"] = SOURCE_MODEL
    junctions: list[JunctionNode]
    roads: list[RoadEdge]
    districts: list[DistrictInfo]
    facilities: list[FacilityNode]
    ambulance_base: str
    power_infrastructure: list[str]


class CrisisRecord(BaseModel):
    id: str
    type: Literal["blackout", "road_closure"]
    severity: Literal["low", "medium", "high"]
    affected_roads: list[str]
    affected_junctions: list[str]
    description: str


class ScenarioConfig(BaseModel):
    """
    Validated input contract for the existing four crisis presets.
    Rejects unknown/unsupported scenario fields explicitly (extra='forbid').
    """

    model_config = ConfigDict(extra="forbid")

    crisis: CrisisPreset = "normal"
    coordinated: bool = True
    emergency_location: EmergencyDistrictId = "central"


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
        "backup_request",
        "backup_allocation",
        "road_closure_check",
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
    response_minutes: int = Field(ge=0)
    pickup_minutes: int = Field(ge=0)
    transport_minutes: int = Field(ge=0)
    total_mission_minutes: int = Field(ge=0)


class CitySnapshot(BaseModel):
    schema_version: Literal["2.0"] = SCHEMA_VERSION
    source_model: Literal["9-junction-agent-simulator"] = SOURCE_MODEL
    graph: CityGraph
    crises: list[CrisisRecord]
    missions: list[EmergencyMission]
    decisions: list[AgentDecisionRecord]
    metrics: SimulationMetrics
