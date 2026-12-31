import networkx as nx
import asyncio
from pathlib import Path
from typing import Literal
from fastapi import FastAPI, HTTPException
from city_data import roads, closed_roads, hospitals, electricity
from city_data import junctions
from city_data import traffic
from fastapi import WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel
from simulation import get_simulation_map, run_agent_simulation



app = FastAPI()


class AgentRunRequest(BaseModel):
    crisis: Literal["normal", "blackout", "closure", "both"] = "normal"
    coordinated: bool = True
    emergency_location: Literal["north", "central", "south"] = "central"


@app.get("/")
def get_demo():
    return FileResponse(Path(__file__).with_name("agenttown_demo.html"))


@app.get("/agents/map")
def get_agent_map():
    return get_simulation_map()


@app.post("/agents/run")
def run_agents(request: AgentRunRequest):
    try:
        return run_agent_simulation(
            request.crisis,
            request.coordinated,
            request.emergency_location,
        )
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.get("/city")
def get_city():
    return {"roads": roads, "closed_roads": closed_roads,
            "hospitals": hospitals, "electricity": electricity}

@app.get("/close/{road}")
def close_road(road: str):
    if road not in roads:
        return {"error": "No such road"}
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
        return {"error": "No such road"}
    traffic[road] = cars
    return {"traffic": traffic}

@app.get("/power/{junction}/{level}")
def set_power(junction: str, level: int):
    if junction not in electricity:
        return {"error": "No such junction"}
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
            data["decisions"] = decision_log[-5:]   # this is the new line
            await websocket.send_json(data)
            await asyncio.sleep(2)      # send every 2 seconds
    except WebSocketDisconnect:
        pass

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)

start_traffic = dict(traffic)            # copies of the starting values
start_electricity = dict(electricity)

@app.get("/open/{road}")
def open_road(road: str):
    if road in closed_roads:
        closed_roads.remove(road)
    return {"closed_roads": closed_roads}

@app.get("/reset")
def reset_city():
    closed_roads.clear()
    traffic.update(start_traffic)
    electricity.update(start_electricity)
    return {"message": "City reset"}

decision_log = []

@app.post("/decision")
def check_decision(decision: dict):
    route = decision.get("route") or []
    if not route or route[0] != "A1" or route[-1] != hospitals["City Hospital"]:
        return {"status": "rejected", "why": "Route must go from A1 to the hospital"}
    for a, b in zip(route, route[1:]):
        usable = [r for r, ends in roads.items()
                  if set(ends) == {a, b} and r not in closed_roads]
        if not usable:
            return {"status": "rejected", "why": f"No open road from {a} to {b}"}
    decision_log.append(decision)
    return {"status": "accepted"}
