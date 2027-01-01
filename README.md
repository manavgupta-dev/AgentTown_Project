# AgentTown V2 — AI Smart City Crisis Simulator

AgentTown is a simulated smart city where **eight specialized rule-based Python agents** and a **Central Coordinator** respond to urban emergencies, visualized through an interactive **React + TypeScript + 2.5D Isometric SVG** dashboard (plus an optional lazy-loaded **Three.js 3D** view for Classic City).

> **Important simulation disclaimer:** All agent decisions, routing times, fire suppression durations, flood assessments, hospital bed allocations, and City Health Index values are **deterministic Python rule-based simulation outputs**. AgentTown does **not** use live LLM calls, real-world emergency dispatch systems, live weather APIs, or scientifically validated city health measurements.

---

## Problem Statement

During compound urban emergencies (power outages, blocked/flooded roads, heavy congestion, building fires, hospital overcapacity, and corridor obstructions), siloed city departments often make locally reasonable choices that increase total response time. AgentTown lets users introduce crises and compare **independent** vs. **coordinated** multi-agent response side by side using identical starting conditions.

---

## Architecture & Multi-Agent System

AgentTown exposes **two strictly separated city models** that never share state:

1. **Modern Multi-Agent Crisis Simulator (`agents/`, `simulation.py`)** — stateless per-request simulation powering **City Simulator** via `GET /agents/map` and `POST /agents/run`.
   - **`classic` (`9-junction-agent-simulator`, default):** 9 junctions (`A1`–`C3`), 12 roads (`R1`–`R12`), 2 hospitals (`A3`, `C3`), 1 ambulance station (`A1`), 3 districts (`north`, `central`, `south`), 0 fire stations.
   - **`expanded` (`25-junction-expanded-simulator`):** 25 junctions (`A1`–`E5`), 40 roads (`R1`–`R40`), 3 hospitals (`A5`, `C4`, `E2`), 2 ambulance stations (`A1`, `E5`), 2 fire stations (`B1`, `D5`), 2 power substations (`A4`, `D2`), 2 waste facilities (`B2`, `D4`), 5 districts (`north`, `west`, `central`, `east`, `south`), 16 traffic signals.
2. **Legacy Live City Monitor (`city_data.py`)** — separate mutable in-memory 4-junction grid powering **Live Monitor** via `WS /ws` and legacy REST endpoints (`/city`, `/route`, `/close/{road}`, `/open/{road}`, `/traffic/{road}/{cars}`, `/power/{junction}/{level}`, `/reset`, `POST /decision`).

### Eight Specialized Agents + Central Coordinator

| Component | File | Responsibility |
|---|---|---|
| **Emergency Agent** | `agents/emergency.py` | Selects fastest reachable ambulance station and eligible powered hospital using Stage 1/Stage 2 Dijkstra routing. |
| **Traffic Agent** | `agents/traffic.py` | Computes open-road shortest paths (`base + signal + congestion + flood` delays) and applies `-2 min/road` congestion mitigation when coordinated. |
| **Electricity Agent** | `agents/electricity.py` | Monitors grid power and manages one mobile backup unit (assigns to `traffic signals` independently during blackouts). |
| **Waste Management Agent** | `agents/waste.py` | Clears waste trucks from the emergency corridor when coordinated (`0 min`); otherwise leaves one `+3`/`+4 min` conflict delay. |
| **Hospital Agent** | `agents/hospital.py` | Manages independent `general` (`stable`/`urgent`) and `icu` (`critical`) bed pools with `reserved → admitted` lifecycle and capacity invariants. |
| **Fire & Rescue Agent** | `agents/fire.py` | Dispatches nearest reachable fire station (`B1`/`D5` on Expanded City; honest `unavailable` on Classic City) with `SUPPRESSION_MINUTES = 6`. |
| **Weather Agent** | `agents/weather.py` | Classifies flood severity (`none`/`moderate`/`severe`), affected districts, and flood-closed vs. slow roads with zero duplicated penalties. |
| **Infrastructure Agent** | `agents/infrastructure.py` | Tracks open/closed road counts, impacted facilities, resolved interventions, and pending recovery actions. |
| **Central Coordinator** | `agents/coordinator.py` | Evaluates competing backup-power targets (`primary blackout hospital` vs. `traffic signals`) across full two-stage missions to minimize total mission time. |

### Technology Stack

- **Backend:** Python (`3.11+` recommended for Render), FastAPI, Pydantic v2, Uvicorn, NetworkX, WebSockets
- **Frontend:** React 18, TypeScript, Vite 6, Tailwind CSS 4, Lucide React, Recharts, Framer Motion, Three.js / React Three Fiber (lazy-loaded for Classic City 3D)

---

## Supported Crises & Custom Crisis Builder

### 10 Built-in Presets (`agents/crises.py`)
- **Basic Operations (4):** `normal`, `closure`, `blackout`, `both`
- **Advanced Crises (6):** `traffic_congestion`, `urban_flooding`, `building_fire`, `hospital_overcapacity`, `waste_crisis`, `citywide_disaster`

### Custom Crisis Builder (`crisis: "custom"`)
Combine any subset of the 7 supported hazards in the collapsible **Custom Crisis** panel:
`traffic_congestion`, `road_closure`, `blackout`, `urban_flooding`, `building_fire`, `hospital_overcapacity`, `waste_crisis`.
- Reuses existing profile preset definitions via `compose_custom_crisis()`.
- Deduplicates overlapping modifiers (`max()` per road for congestion/flood delays; closed roads never carry partial delay penalties).
- Validated strictly by `ScenarioConfig.custom_hazards` (`extra="forbid"`; required for `"custom"`, rejected on presets).

---

## Simulated City Health Index (`0–100`, `agents/health.py`)

Deterministic score computed identically for Teamwork ON and OFF:

| Component | Weight | Formula |
|---|---:|---|
| Road Accessibility | `25%` | `25 × (open_roads / total_roads)` |
| Power Availability | `20%` | `20 × (powered_hospitals / total_hospitals) × signal_factor` (`0.75` if blackout & signals unpowered, else `1.0`) |
| Hospital Readiness | `20%` | `20 × (0.6 × eligible_ratio + 0.4 × required_bed_avail_ratio)` |
| Mission Performance | `25%` | `0.0` if failed/missing; else `25 × clamp(1 − max(0, total_minutes − 12) / 30, 0, 1)` |
| Hazard Containment | `10%` | `max(0, 10 − 2.5 × unresolved_hazards_count)` *(contained fires excluded)* |

Grades: `Healthy` (`≥ 85`), `Strained` (`≥ 65`), `Degraded` (`≥ 40`), `Critical` (`< 40`).

---

## API Endpoints

| Method / Protocol | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Lightweight Render health check (`{"status": "ok", "service": "agenttown-api"}`) |
| `GET` | `/agents/map?profile=classic\|expanded` | Returns city topology, facilities, crisis registry, and initial hospital bed pools |
| `POST` | `/agents/run` | Runs stateless multi-agent simulation (`profile`, `crisis`, `coordinated`, `emergency_location`, `patient_severity`, optional `custom_hazards`) |
| `GET` | `/` | Serves legacy single-file HTML demo (`agenttown_demo.html`) |
| `GET` | `/city`, `/route`, `/reset` | Legacy 4-junction Live City Monitor endpoints |
| `GET` | `/close/{road}`, `/open/{road}`, `/traffic/{road}/{cars}`, `/power/{junction}/{level}` | Legacy grid mutation controls (validated with HTTP `404`/`422`) |
| `POST` | `/decision` | Legacy route validator (rejects duplicate junctions & invalid edges) |
| `WS` | `/ws` | Pushes legacy 4-junction state every 2 seconds |

---

## Local Installation & Startup (PowerShell)

### 1. Backend (FastAPI on `http://127.0.0.1:8000`)

```powershell
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe -m uvicorn server:app --reload
```

### 2. Frontend (React + Vite on `http://localhost:5173`)

```powershell
npm.cmd --prefix frontend install
npm.cmd --prefix frontend run dev
```

Leave `VITE_API_URL` empty in local development so Vite proxies HTTP and WebSocket calls to `http://127.0.0.1:8000`.

### 3. Tests & Production Build

```powershell
.\venv\Scripts\python.exe -m unittest -v test
npm.cmd --prefix frontend run build
git diff --check
```

---

## Production Deployment

### Backend — Render (Web Service)

| Setting | Value |
|---|---|
| Service Type | `Web Service` |
| Runtime | `Python` *(recommended `PYTHON_VERSION=3.12.8`)* |
| Branch | `agenttown-v2` |
| Root Directory | *(repository root)* |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `uvicorn server:app --host 0.0.0.0 --port $PORT` |
| Health Check Path | `/health` |

**Backend Environment Variables** (see `.env.example`):
- `ALLOWED_ORIGINS` — comma-separated Vercel frontend origin(s), e.g. `https://your-app.vercel.app` (trailing slashes stripped; wildcard `*` is ignored; local dev origins remain allowed).

> **Note:** Keep Render on a single worker process so the legacy in-memory `Live Monitor` state (`/city` and `/ws`) remains consistent across connected clients.

### Frontend — Vercel

| Setting | Value |
|---|---|
| Branch | `agenttown-v2` |
| Root Directory | `frontend` |
| Framework Preset | `Vite` |
| Build Command | `npm run build` |
| Output Directory | `dist` |

**Frontend Environment Variables** (see `frontend/.env.example`):
- `VITE_API_URL` — your deployed Render FastAPI HTTPS URL (e.g. `https://your-api.onrender.com`). Trailing slashes are stripped automatically; HTTP requests use HTTPS and WebSocket `/ws` upgrades automatically to WSS.

Navigation between **City Simulator** and **Live Monitor** is state-based (no client URL router), so no custom SPA rewrite rule is required.

---

## Three-Minute Hackathon Demo Sequence

1. **0:00–0:40 — Setup (`Expanded City`, `Central`, Custom Crisis):** Select **Expanded City (25J)**, open **Custom Crisis**, and toggle **Traffic congestion**, **Power outage**, **Urban flooding**, **Building fire**, and **Waste obstruction**.
2. **0:40–1:30 — Fair Comparison (`Compare Results`):** Click **Compare Results** to verify the measured difference on identical starting conditions:
   - **Without teamwork (OFF):** `24 min` total (`15m response + 2m pickup + 7m transport`), `Central General Hospital`, backup on `traffic signals`, Fire `contained (21 min)`, Health Index **`64.5` (`Degraded`)**.
   - **With teamwork (ON):** `18 min` total (`11m response + 2m pickup + 5m transport`), `Central General Hospital`, backup on `traffic signals`, Fire `contained (19 min)`, Health Index **`72.0` (`Strained`)**.
3. **1:30–2:20 — Simultaneous Playback (`Start Simulation`):** Click **Start Simulation** with Teamwork ON. Watch the cyan/emerald ambulance route (`18 min`) park at **Central General Hospital** while the orange dashed **Fire & Rescue** engine from `B1` continues suppressing the `B3` fire until **Contained** (`19 min`) on the single shared clock, with **Hospital Resources** updating on admission.
4. **2:20–3:00 — Explainability (`Advanced Mode`):** Switch to **Advanced Mode** to show **Agent Decision Explanations** (selected actions, reasons, rejected alternatives such as `Power North Medical Center (28m)` vs `Power Traffic Signals (18m)`), the **Agent Negotiation Network**, and **Agent Communication Feed**.

---

## Known Limitations

- Deterministic rule-based simulation only (no LLM, no external weather API, no live traffic telemetry).
- No database: legacy `Live Monitor` state (`/city`, `/ws`) is mutable in-memory and resets on server restart; multi-worker deployments would split legacy Live Monitor state. Session run history is stored in browser memory only.
- Modern `/agents/run` simulations are fully stateless per request and do not leak hospital reservations, hazards, or agent state between users.
- Single ambulance and single patient per simulation run; fixed `PICKUP_MINUTES = 2` and `SUPPRESSION_MINUTES = 6`.
- Optional 3D view (`Three.js`) is available for Classic City basic scenarios only; Expanded City and advanced hazards render in the high-detail Isometric digital twin.
- Render free-tier web services may cold-start after inactivity (typically ~30–60s on first request).
