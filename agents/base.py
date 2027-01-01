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
