
junctions = ["A1", "A2", "B1", "B2"]
roads = {
    "R1": ("A1", "A2"),
    "R2": ("A1", "B1"),
    "R3": ("A2", "B2"),
    "R4": ("B1", "B2"),
}
hospitals = {"City Hospital": "B2"}
fire_stations = {"Fire Station": "A1"}
electricity = {"A1": 100, "A2": 100, "B1": 100, "B2": 100}
closed_roads = []  # all roads are open at the start
traffic = {"R1": 10, "R2": 80, "R3":20, "R4":30} #cars on each road