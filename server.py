import os
import networkx as nx
import asyncio
from pathlib import Path
from fastapi import FastAPI, HTTPException
from city_data import roads, closed_roads, hospitals, electricity
from city_data import junctions
from city_data import traffic
from city_data import fire_stations
from fastapi import WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel
from agents.contracts import CityProfileId, ScenarioConfig
from simulation import get_simulation_map, run_agent_simulation



app = FastAPI()


class AgentRunRequest(ScenarioConfig):
    """Backward-compatible alias of the versioned ScenarioConfig contract."""
    pass


@app.get("/health")
def health_check():
    return {"status": "ok", "service": "agenttown-api"}


@app.get("/")
def get_demo():
    return FileResponse(Path(__file__).with_name("agenttown_demo.html"))


@app.get("/agents/map")
def get_agent_map(profile: CityProfileId = "classic"):
    try:
        return get_simulation_map(profile)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post("/agents/run")
def run_agents(request: AgentRunRequest):
    try:
        return run_agent_simulation(
            request.crisis,
            request.coordinated,
            request.emergency_location,
            request.profile,
            patient_severity=request.patient_severity,
            custom_hazards=(
                request.custom_hazards.model_dump()
                if request.custom_hazards is not None
                else None
            ),
        )
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.get("/city")
def get_city():
    return {
        "junctions": junctions,
        "roads": roads,
        "closed_roads": closed_roads,
        "hospitals": hospitals,
        "fire_stations": fire_stations,
        "electricity": electricity,
        "traffic": traffic,
    }

@app.get("/close/{road}")
def close_road(road: str):
    if road not in roads:
        raise HTTPException(status_code=404, detail="No such road")
    if road not in closed_roads:
        closed_roads.append(road)
    return {"closed_roads": closed_roads}

@app.get("/route")
def get_route():
    town = nx.Graph()
    town.add_nodes_from(junctions)
    for road, (start, end) in roads.items():
        if road not in closed_roads:
            town.add_edge(start, end, cars=traffic[road])

    hospital = hospitals["City Hospital"]
    if nx.has_path(town, "A1", hospital):
        return {"route": nx.shortest_path(town, "A1", hospital, weight="cars")}
    return {"route": None, "message": "No route. Ambulance must wait."}

@app.get("/traffic/{road}/{cars}")
def set_traffic(road: str, cars: int):
    if road not in roads:
        raise HTTPException(status_code=404, detail="No such road")
    if cars < 0:
        raise HTTPException(status_code=422, detail="Cars cannot be negative")
    traffic[road] = cars
    return {"traffic": traffic}

@app.get("/power/{junction}/{level}")
def set_power(junction: str, level: int):
    if junction not in electricity:
        raise HTTPException(status_code=404, detail="No such junction")
    if not 0 <= level <= 100:
        raise HTTPException(status_code=422, detail="Level must be 0 to 100")
    electricity[junction] = level
    shortages = [j for j in electricity if electricity[j] < 50]
    return {"electricity": electricity, "shortages": shortages}

@app.websocket("/ws")
async def live_city(websocket: WebSocket):
    await websocket.accept()
    try:
        while True:
            data = get_city()
            data["traffic"] = traffic
            data["route"] = get_route()["route"]
            data["decisions"] = decision_log[-5:]   # last 5 accepted decisions
            await websocket.send_json(data)
            await asyncio.sleep(2)      # send every 2 seconds
    except WebSocketDisconnect:
        pass

DEFAULT_ALLOWED_ORIGINS = [
    "http://localhost:5173",
    "http://localhost:3000",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:3000",
]


def get_allowed_origins() -> list[str]:
    """Build CORS allow-list from defaults + comma-separated ALLOWED_ORIGINS env var.

    Trailing slashes are stripped to match browser Origin headers. Wildcard '*'
    is ignored to prevent unrestricted production CORS.
    """
    raw = os.getenv("ALLOWED_ORIGINS", "")
    merged = list(DEFAULT_ALLOWED_ORIGINS)
    if raw.strip():
        for entry in raw.split(","):
            origin = entry.strip().rstrip("/")
            if origin and origin != "*" and origin not in merged:
                merged.append(origin)
    return merged


app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_methods=["*"],
    allow_headers=["*"],
)

start_traffic = dict(traffic)            # copies of the starting values
start_electricity = dict(electricity)

@app.get("/open/{road}")
def open_road(road: str):
    if road not in roads:
        raise HTTPException(status_code=404, detail="No such road")
    if road in closed_roads:
        closed_roads.remove(road)
    return {"closed_roads": closed_roads}

@app.get("/reset")
def reset_city():
    closed_roads.clear()
    decision_log.clear()
    traffic.update(start_traffic)
    electricity.update(start_electricity)
    return {"message": "City reset"}

decision_log = []


class Decision(BaseModel):
    agent: str
    route: list[str]
    reason: str = ""


@app.post("/decision")
def check_decision(decision: Decision):
    route = decision.route
    if not route or route[0] != "A1" or route[-1] != hospitals["City Hospital"]:
        return {"status": "rejected", "why": "Route must go from A1 to the hospital"}
    if len(route) != len(set(route)):
        return {"status": "rejected", "why": "Route visits a junction twice"}
    for a, b in zip(route, route[1:]):
        usable = [r for r, ends in roads.items()
                  if set(ends) == {a, b} and r not in closed_roads]
        if not usable:
            return {"status": "rejected", "why": f"No open road from {a} to {b}"}
    decision_log.append(decision.model_dump())
    return {"status": "accepted"}
