# AgentTown — AI Smart City Simulator

AgentTown is a simulated mini city where four rule-based Python agents — **Emergency**, **Traffic**, **Electricity**, and **Waste Management** — coordinate city operations during crises, guided by a **Central Coordinator** and visualized through an interactive **React + 2.5D Isometric SVG** dashboard.

> **Important note:** All agent decisions, routing calculations, and timings are deterministic Python rule-based simulation outputs (Dijkstra shortest path + conflict resolution). **AgentTown does not use live LLM calls or real-world city telemetry.**

---

## Modern City Profiles (`classic` & `expanded`)

AgentTown 2.0 supports two explicitly separated modern city profiles via `profile` (default: **`"classic"`**). Neither shares state with the legacy 4-junction Live City Monitor (`city_data.py`).

| Profile | Model ID | Junctions | Roads | Districts | Hospitals | Ambulance Stations | Fire Stations *(future agent)* | Power Substations | Waste Facilities | Traffic Signals |
|---|---|---|---|---|---|---|---|---|---|---|
| **`classic`** *(default)* | `9-junction-agent-simulator` | 9 (`A1`–`C3`) | 12 (`R1`–`R12`) | 3 (`north`, `central`, `south`) | 2 (`A3`, `C3`) | 1 (`A1`) | 0 | 1 | 0 *(conflict road `R10`)* | 5 |
| **`expanded`** | `25-junction-expanded-simulator` | 25 (`A1`–`E5`) | 40 (`R1`–`R40`) | 5 (`north`, `west`, `central`, `east`, `south`) | 3 (`A5`, `C4`, `E2`) | 2 (`A1`, `E5`) | 2 (`B1`, `D5`) | 2 (`A4`, `D2`) | 2 (`B2`, `D4`) | 16 |

### Operational vs. Prepared Infrastructure (Expanded City)
- **Operational today:** 3 hospitals (`North Medical Center` `A5`, `Central General Hospital` `C4`, `South Community Hospital` `E2`), 2 ambulance stations (`North-West EMS Station` `A1`, `South-East EMS Station` `E5`), 16 signalized intersections, North Substation blackout impact (`A4` → affects `A5`), road closures (`R6`, `R10`), and waste conflict corridors (`R26`, `R15`).
- **Prepared infrastructure only (not yet dispatched):** `West Fire Station` (`B1`) and `East Fire Station` (`D5`), marked `operational_status: "standby_future_agent"` and `dispatch_implemented: false`.

### Expanded City Policies
- **Ambulance station selection (deterministic):** Evaluates all reachable ambulance stations using Stage 1 Dijkstra travel time (including active signal delays and closed roads). Picks the lowest travel time; tie-breaker preserves station list order (`A1` before `E5`).
- **Hospital selection (deterministic):** Evaluates all reachable powered hospitals using Stage 2 travel time; tie-breaker preserves hospital list order (`A5` → `C4` → `E2`).
- **Blackout & backup allocation:** `North Substation` (`A4`) fails, taking `North Medical Center` (`A5`) offline unless backed up and darkening traffic signals (`+2 min/road` unless backed up). `CityCoordinator` compares `"North Medical Center"` vs `"traffic signals"` across full two-stage missions using real station + hospital Dijkstra times.
- **Road closures (`closure` / `both`):** Closes `R6` (`B2-B3`) and `R10` (`C2-C3`).
- **Waste corridor conflicts:** `R26` (`B2-C2`) and `R15` (`D3-D4`) add a single `+3 min` delay when Teamwork is OFF.
- **Visualization:** Classic City supports both **Isometric** (default) and optional lazy-loaded **3D City** (`Three.js`). Expanded City uses the dedicated 25-junction **Isometric** digital twin; the 3D toggle is explicitly disabled for Expanded City during this phase.

### Profile API Examples

```powershell
# Default Classic City map (backward-compatible)
GET /agents/map

# Expanded City map
GET /agents/map?profile=expanded

# Run Expanded City simulation
POST /agents/run
{ "profile": "expanded", "crisis": "both", "coordinated": true, "emergency_location": "east" }
```

Invalid profile IDs or emergency locations incompatible with the selected profile (e.g., `"west"` on `"classic"`) return HTTP `422`.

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

## Intelligent Hospital Agent & Bed Capacity (`agents/hospital.py`)

AgentTown includes a dedicated rule-based **Hospital Agent** managing two strictly **independent** bed pools per hospital (ICU beds are never counted as general beds):

- **`general` pool:** serves `stable` and `urgent` *(default)* patients.
- **`icu` pool:** serves `critical` patients.

Strict capacity invariant enforced per mutation: `occupied + reserved <= total`, `available >= 0`.

| Profile | Hospital | Junction | General Beds (initial occ.) | ICU Beds (initial occ.) |
|---|---|---|---|---|
| Classic (`9J`) | North Hospital | `A3` | 20 (12) | 6 (5) |
| Classic (`9J`) | South Hospital | `C3` | 18 (12) | 6 (3) |
| Expanded (`25J`) | North Medical Center | `A5` | 24 (18) | 8 (5) |
| Expanded (`25J`) | Central General Hospital | `C4` | 28 (22) | 8 (7) |
| Expanded (`25J`) | South Community Hospital | `E2` | 16 (10) | 4 (2) |

- **Eligibility vs. ranking:** Power, admission suspension (`hospital_overcapacity`), and required pool availability are checked first (machine-readable codes: `admission_suspended`, `insufficient_power`, `no_general_beds`, `no_icu_beds`, `no_route`). Eligible hospitals are ranked by lowest Stage 2 travel time, with lower required-pool utilization as secondary tie-breaker and hospital list order as tertiary tie-breaker.
- **Reservation lifecycle:** `reserved → admitted` (duplicate-safe, overflow-safe, idempotent admission, `release()` on abort/failure). Independent runs create fresh per-simulation state (no leaked occupancy).
- **Important note:** Simplified deterministic simulation rules — **not** real clinical triage guidance.

---

## Specialized Batch 1 Agents (`agents/fire.py`, `weather.py`, `infrastructure.py`)

Alongside the 4 core agents (`Emergency`, `Traffic`, `Electricity`, `Waste`) and `HospitalAgent`, AgentTown 2.0 includes:

- **Fire & Rescue Agent (`agents/fire.py`):** Activates during `building_fire` and `citywide_disaster`. Dispatches the nearest reachable fire station (`B1` or `D5` in Expanded City) using shared Dijkstra routing and records `SUPPRESSION_MINUTES = 6` (`standby → dispatched → responding → on_scene → contained`, or honest `unavailable` on Classic City / `failed` when unreachable).
- **Weather Agent (`agents/weather.py`):** Assesses flood severity (`none` / `moderate` / `severe`), affected districts, and flood-closed vs. slow roads directly from crisis configuration with **zero duplicated road penalties** (no external weather API).
- **Infrastructure Agent (`agents/infrastructure.py`):** Tracks road accessibility, impacted facilities, resolved interventions (`signal_timing_mitigation`, `backup_power:*`, `fire_contained:*`), and honestly pending recovery actions (`road_reopening_pending:*`).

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

## Crisis Scenarios (10 Presets)

All 10 crisis presets are defined centrally in `agents/crises.py` and exposed through `GET /agents/map` (`available_crises[]`). Effective open-road routing cost is strictly additive and non-negative:

```text
effective_road_cost(r) = base_minutes(r) + signal_delay(r) + effective_congestion(r) + partial_flood_delay(r)
```

Waste conflict delays are evaluated **once** across the combined mission corridor (`stage1 ∪ stage2`).

### Basic Operations (4)
| Scenario Key | UI Label | Classic (`9J`) | Expanded (`25J`) |
|---|---|---|---|
| `normal` | Normal Operations | All roads open, grid stable | All roads open, grid stable |
| `closure` | Road Closure | `R1` closed | `R6`, `R10` closed |
| `blackout` | Power Failure | North District outage (`A3`) | North Substation (`A4`) outage (`A5`) |
| `both` | Combined Emergency | Outage + `R1` closed | Outage + `R6`, `R10` closed |

### Advanced Crises (6)
| Scenario Key | UI Label | Description & Teamwork Effect |
|---|---|---|
| `traffic_congestion` | Heavy Traffic Congestion | Additive congestion delays on main arteries; Teamwork ON eases congestion by `-2 min/road` (floor `0`). |
| `urban_flooding` | Urban Flooding | Severely flooded roads fully closed; partially flooded roads carry additive delay penalties. |
| `building_fire` | Building Fire | Valid incident location (`B2` Classic / `B3` Expanded) with closed safety perimeter roads and smoke delay. *No fire suppression agent yet.* |
| `hospital_overcapacity` | Hospital Overcapacity | Scenario-level admission diversion (`A3` Classic / `C4` Expanded marked `FULL`), excluding the hospital with a structured rejection reason. *No bed counts yet.* |
| `waste_crisis` | Waste Collection Crisis | Multiple truck corridor conflicts (`+4 min` once when uncoordinated; cleared to `0 min` when Teamwork ON). |
| `citywide_disaster` | Citywide Disaster | Compound multi-hazard preset combining blackout, road closure, flood, fire, overcapacity hospital, congestion, and waste conflicts. |

Unreachable patients or zero eligible hospitals return an honest structured failure response (`mission_status: "failed"`, `arrival_minutes: null`, `destination: null`, `failure_reason`).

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
# Backend unit tests (Classic + Expanded profiles, contracts, legacy hardening)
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

---

## Final City Intelligence Upgrade (Custom Crisis, Health Index & Explanations)

### Custom Crisis Builder (`crisis: "custom"`)
Users can toggle any combination of the 7 supported hazards (`traffic_congestion`, `road_closure`, `blackout`, `urban_flooding`, `building_fire`, `hospital_overcapacity`, `waste_crisis`) inside the collapsible **Custom Crisis** section of the control sidebar.
- Reuses existing profile preset definitions (`agents/crises.py -> compose_custom_crisis`).
- Deduplicates overlapping modifiers (`max()` per road for congestion/flood delays; closed roads never carry partial delay penalties).
- Activates Fire & Rescue, Weather, Infrastructure, Hospital, Electricity, Traffic, Waste, and Emergency agents strictly based on actual configured hazards.
- Validates strictly via `ScenarioConfig.custom_hazards` (`extra="forbid"`, required when `crisis == "custom"`, rejected on presets).

### Simulated City Health Index (`0–100`, `agents/health.py`)
Deterministic index computed identically for Teamwork ON and OFF:
- **Road Accessibility (`25%`):** `25 × (open_roads / total_roads)`
- **Power Availability (`20%`):** `20 × (powered_hospitals / total_hospitals) × signal_factor` (`0.75` if blackout and signals unpowered, else `1.0`)
- **Hospital Readiness (`20%`):** `20 × (0.6 × eligible_ratio + 0.4 × required_bed_avail_ratio)`
- **Emergency Mission Performance (`25%`):** `0.0` if failed or missing ETA; else `25 × clamp(1 − max(0, total_minutes − 12) / 30, 0, 1)`
- **Hazard Containment (`10%`):** `max(0, 10 − 2.5 × unresolved_hazards_count)` (contained fires excluded)

Grades: `Healthy` (≥ 85), `Strained` (≥ 65), `Degraded` (≥ 40), `Critical` (< 40). Shown in the dashboard card and compared ON vs OFF inside **Compare Results**.

### Agent Decision Explanations
Advanced Mode displays a collapsible **Agent Decision Explanations** panel and enriched **Agent Communication Feed** drawers populated directly from `snapshot.decisions[]` (responsible agent, selected action, reason, rejected alternatives, and actual outcome). No fabricated reasoning or LLM claims.
