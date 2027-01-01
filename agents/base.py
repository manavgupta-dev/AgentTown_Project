from abc import ABC, abstractmethod
from dataclasses import dataclass, field

from agents.map_data import CLASSIC_PROFILE, CityProfile


@dataclass(frozen=True)
class CityContext:
    crisis_name: str
    blackout: bool
    closed_roads: frozenset[str]
    emergency_junction: str = "B2"
    profile: CityProfile = field(default_factory=lambda: CLASSIC_PROFILE)
    # Phase 17 crisis state
    congestion_delays: dict[str, int] = field(default_factory=dict)
    flood_delays: dict[str, int] = field(default_factory=dict)
    flood_closed_roads: frozenset[str] = frozenset()
    unavailable_hospitals: frozenset[str] = frozenset()
    fire_junction: str | None = None
    traffic_mitigation_active: bool = False
    # Phase 18 hospital resource & patient severity state
    patient_severity: str = "urgent"
    exhausted_icu_hospitals: frozenset[str] = frozenset()
    exhausted_general_hospitals: frozenset[str] = frozenset()


@dataclass
class AgentReport:
    id: str
    status: str
    message: str
    proposal: str = ""


class Agent(ABC):
    id: str

    @abstractmethod
    def propose(self, context: CityContext) -> AgentReport:
        raise NotImplementedError
