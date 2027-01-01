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
# Simulation assumption: fixed duration (in minutes) to stabilize and load the patient.
PICKUP_MINUTES = 2
WASTE_BLOCKED_ROADS = frozenset({"R10"})


def get_city_map() -> dict:
    return {
        "schema_version": "2.0",
        "source_model": "9-junction-agent-simulator",
        "junctions": [
            {"id": junction, **coordinates}
            for junction, coordinates in JUNCTIONS.items()
        ],
        "roads": [road.copy() for road in ROADS],
        "hospitals": [hospital.copy() for hospital in HOSPITALS],
        "ambulance_base": AMBULANCE_BASE,
        "emergency_locations": [
            {"district": district, **details}
            for district, details in EMERGENCY_LOCATIONS.items()
        ],
        "default_emergency_district": DEFAULT_EMERGENCY_DISTRICT,
        "pickup_minutes": PICKUP_MINUTES,
    }
