from abc import ABC, abstractmethod
from dataclasses import dataclass


@dataclass(frozen=True)
class CityContext:
    crisis_name: str
    blackout: bool
    closed_roads: frozenset[str]
    emergency_junction: str = "B2"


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
