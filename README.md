# AgentTown — AI Smart City Simulator

AgentTown is a simulated mini city where four rule-based Python agents — **Emergency**, **Traffic**, **Electricity**, and **Waste Management** — coordinate city operations during crises, guided by a **Central Coordinator** and visualized through an interactive **React + 2.5D Isometric SVG** dashboard.

> **Important note:** All agent decisions, routing calculations, and timings are deterministic Python rule-based simulation outputs (Dijkstra shortest path + conflict resolution). **AgentTown does not use live LLM calls or real-world city telemetry.**

---

## Architecture

The FastAPI backend exposes **two strictly separated city models** that never share state:

1. **9-Junction AI Crisis Simulator** (`agents/`, `simulation.py`) — powers the main **City Simulator** view via `GET /agents/map` and `POST /agents/run`.
   - 9 junctions (`A1`–`C3`), 12 bidirectional roads (`R1`–`R12`) weighted by travel minutes.
   - 2 hospitals: **North Hospital (`A3`)** and **South Hospital (`C3`)**; **Ambulance Station (`A1`)**.
   - 3 emergency locations: **North District (`A2`)**, **Central District (`B2`, default)**, **South District (`C2`)**.
   - Stateless per-request simulation (making side-by-side comparisons completely fair and isolated).
2. **4-Junction Live City Grid** (`city_data.py`) — powers the **Live City Monitor** view via `WS /ws`, `/city`, `/route`, `/close/{road}`, `/open/{road}`, `/traffic/{road}/{cars}`, `/power/{junction}/{level}`, `/reset`, and `POST /decision`.
   - Separate mutable in-memory state pushed over WebSocket every 2 seconds.

```text
AgentTown_Project/
├── agents/
│   ├── __init__.py       # Package marker
│   ├── base.py           # CityContext, AgentReport, abstract Agent interface
│   ├── map_data.py       # 9-junction graph, hospitals, emergency locations, PICKUP_MINUTES
│   ├── emergency.py      # Hospital selection & patient emergency handling
│   ├── electricity.py    # Power monitoring & independent backup allocation
│   ├── traffic.py        # Dijkstra routing for both mission stages
│   ├── waste.py          # Corridor conflict & clearance logic (R10)
│   └── coordinator.py    # CityCoordinator (backup-power optimization)
├── simulation.py         # Two-stage mission orchestration & event timeline
├── server.py             # FastAPI app, CORS, REST + WebSocket endpoints
├── city_data.py          # Separate 4-junction mutable live city state
├── test.py               # Unit tests (structure, all 24 combinations, edge cases)
├── agenttown_demo.html   # Legacy single-file HTML demo served at GET /
└── frontend/             # React + Vite + TypeScript + Tailwind + Recharts UI
```

---

## Four Agents & Coordinator Logic

| Component | Responsibility |
|---|---|
| **Emergency Agent** (`agents/emergency.py`) | Receives the medical emergency, dispatches the ambulance, evaluates all reachable powered hospitals from the patient's junction using actual Stage 2 travel times, and deterministically picks the fastest hospital (tie-breaker: `North Hospital` before `South Hospital`). |
| **Traffic Agent** (`agents/traffic.py`) | Calculates open Dijkstra shortest paths for both Stage 1 (`base → patient`) and Stage 2 (`patient → hospital`), avoiding closed roads and applying `+2 min/road` signal delay during blackouts when signals lack backup power. |
| **Electricity Agent** (`agents/electricity.py`) | Monitors grid status and manages one mobile backup unit. Acting independently (Teamwork OFF), it assigns backup power to `Traffic Signals` if Traffic requests them, leaving North Hospital unpowered. |
| **Waste Management Agent** (`agents/waste.py`) | When coordinated (Teamwork ON), clears trucks from the emergency corridor (`0 min` delay). Acting independently (Teamwork OFF), a truck remaining on `R10` adds a single `+3 min` delay to the leg using `R10`. |
| **Central Coordinator** (`agents/coordinator.py`) | During a blackout with Teamwork ON, evaluates **both** `"North Hospital"` (keeps `A3` powered; signals dark) and `"traffic signals"` (signals restored; only South Hospital powered) across the full two-stage mission, choosing whichever yields the **lowest total mission time** (tie-breaker favors `"North Hospital"` to keep both hospitals operational). |

---

## Two-Stage Ambulance Mission

Every simulation executes one complete mission:

1. **Stage 1 — Patient Response** (cyan route): `Ambulance Station (A1)` → `Patient Location (A2 / B2 / C2)`
2. **Patient Pickup**: fixed simulation assumption **`PICKUP_MINUTES = 2`** to stabilize and load the patient.
3. **Stage 2 — Hospital Transport** (emerald route): `Patient Location` → `Selected Powered Hospital (A3 / C3)`

Invariant verified across all 24 scenario × mode × location combinations:

```text
Total Mission Time = Patient Response Time + Patient Pickup Time (2 min) + Patient Transport Time
```

Waste delay (`+3 min` on `R10` when Teamwork is OFF) is counted **at most once** in the stage that traverses `R10`.

---

## Crisis Scenarios

| Scenario Key | UI Label | Condition |
|---|---|---|
| `normal` | Normal Operations | All roads open, grid stable |
| `closure` | Road Closure | Road `R1` closed (barricaded & excluded from routing) |
| `blackout` | Power Failure | North District blackout; 1 mobile backup unit available |
| `both` | Combined Emergency | North District blackout + `R1` closed |

Each scenario can be run at **North District (`A2`)**, **Central District (`B2`)**, or **South District (`C2`)**, with **Agent Teamwork ON** (coordinated) or **OFF** (independent).

---

## Setup & Run Instructions (PowerShell)

### 1. Backend (FastAPI on port `8000`)

```powershell
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe -m uvicorn server:app --reload
```

- API docs: http://127.0.0.1:8000/docs
- Legacy HTML demo: http://127.0.0.1:8000/
- WebSocket stream: `ws://127.0.0.1:8000/ws`

### 2. Frontend (React + Vite on port `5173`)

In a second PowerShell window from the project folder:

```powershell
npm.cmd --prefix frontend install
npm.cmd --prefix frontend run dev
```

Open **http://localhost:5173/** in Chrome. Vite automatically proxies API and WebSocket requests to `http://127.0.0.1:8000`.

### 3. Tests & Production Build

```powershell
# Backend unit tests
.\venv\Scripts\python.exe -m unittest -v test

# Frontend TypeScript check + production build
npm.cmd --prefix frontend run build
```

---

## Recommended Hackathon Demo Sequence

1. **Default Central (`B2`) + Normal Operations + Teamwork ON** — click **Start Simulation** to show the clean 2.5D city, cyan Stage 1 route to the patient, pickup pause, emerald Stage 2 route to the hospital, and compact 5-stage timeline.
2. **North District (`A2`) + Power Failure** — click **Compare Results** to show the Coordinator powering **North Hospital** (`12 min`) vs independent mode diverting to **South Hospital** (`16 min`, `4 min` saved).
3. **Central District (`B2`) + Power Failure** — show the Coordinator intelligently powering **Traffic Signals** and using already-powered **South Hospital** (`16 min`) instead of blindly powering North Hospital.
4. **South District (`C2`) + Combined Emergency** — click **Compare Results** to demonstrate **Waste Agent** clearing `R10` (`14 min` vs `17 min`, `3 min` saved).
5. Switch to **Advanced Mode** to show the **Agent Negotiation Network**, **Agent Communication Feed**, **Session Run History**, and road/junction IDs.
6. Switch to **Live Monitor** in the left sidebar to demonstrate real-time WebSocket updates and road toggles on the separate 4-junction grid.

---

## Simulation Assumptions & Limitations

- All agent decisions are deterministic rule-based Python logic (no live LLM API calls).
- Patient pickup duration is fixed at `PICKUP_MINUTES = 2`.
- Blackout signal delay is modeled as a flat `+2 min` per road when backup power is not allocated to `Traffic Signals`.
- Waste truck conflicts are modeled on road `R10` (`+3 min` when Teamwork is OFF).
- Animation playback runs over a fixed visual sequence (`~6.4s`) distinct from simulated mission minutes.
- Session run history in Advanced Mode is stored in memory only (clears on page refresh).
- The legacy `agenttown_demo.html` page remains functional using the combined `route` field, though it does not render Stage 1/Stage 2 colors or the patient pickup marker.
- FastAPI CORS allows `http://localhost:5173`, `http://localhost:3000`, `http://127.0.0.1:5173`, and `http://127.0.0.1:3000`.

---

## Versioned Simulation Data Contract (`schema_version: "2.0"`)

AgentTown 2.0 defines a Pydantic v2 contract in `agents/contracts.py` (`CitySnapshot`, `CityGraph`, `CrisisRecord`, `ScenarioConfig`, `EmergencyMission`, `AgentDecisionRecord`, `SimulationMetrics`) scoped explicitly to **`source_model: "9-junction-agent-simulator"`**.

- **Additive compatibility**: `POST /agents/run` keeps every existing top-level field unchanged (`route`, `mission`, `arrival_minutes`, `agents`, `events`, `summary`, etc.) and adds `schema_version`, `source_model`, and `snapshot`. `GET /agents/map` adds `schema_version` and `source_model`.
- **Strict validation**: `ScenarioConfig` uses `extra="forbid"`, explicitly rejecting unknown/unsupported crisis parameters with HTTP `422`.
- **Structured agent decisions**: `snapshot.decisions[]` records deterministic, sequential rule-based decisions (`source_agent`, optional `target_agent`, `decision_type`, `input_facts`, `selected_action`, `reason`, `affected_roads`, `affected_facilities`, real evaluated `alternatives[]`, and `outcome`). No fabricated conversations, confidence scores, or LLM reasoning claims.
- **Model separation**: the legacy 4-junction model (`city_data.py` / `/city` / `/ws`) remains strictly separate because road IDs `R2`–`R4` connect different junctions in each graph.
- **Backend authority & shared rendering**: Python remains the sole source of truth. On the frontend, `frontend/src/adapters/cityViewModel.ts` normalizes responses for both the current 2.5D SVG city and a future lazy-loaded 3D renderer, and `frontend/src/hooks/useMissionPlayback.ts` owns a single mission animation controller so a shared parent can keep both renderers synchronized.

Example request (`POST /agents/run`):

```json
{ "crisis": "blackout", "coordinated": true, "emergency_location": "north" }
```

Representative additive `snapshot` excerpt:

```json
{
  "schema_version": "2.0",
  "source_model": "9-junction-agent-simulator",
  "missions": [
    {
      "id": "mission-1",
      "vehicle_id": "ambulance-1",
      "patient_junction": "A2",
      "destination_hospital_id": "hospital-a3",
      "response_minutes": 5,
      "pickup_minutes": 2,
      "transport_minutes": 5,
      "total_minutes": 12,
      "outcome": "planned"
    }
  ],
  "decisions": [
    {
      "id": "dec-4",
      "sequence": 4,
      "source_agent": "coordinator",
      "target_agent": "electricity",
      "decision_type": "backup_allocation",
      "selected_action": "allocate_backup:North Hospital",
      "alternatives": [
        { "option": "North Hospital", "total_minutes": 12, "reachable": true, "selected": true },
        { "option": "traffic signals", "total_minutes": 16, "reachable": true, "selected": false }
      ]
    }
  ]
}
```
