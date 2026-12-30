from fastapi import FastAPI
from city_data import roads, closed_roads, hospitals, electricity
import networkx as nx
from city_data import junctions


app = FastAPI()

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
            town.add_edge(start, end)

    hospital = hospitals["City Hospital"]
    if nx.has_path(town, "A1", hospital):
        return {"route": nx.shortest_path(town, "A1", hospital)}
    return {"route": None, "message": "No route. Ambulance must wait."}

