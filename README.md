# AgentTown_Project
A simulated city where four independent service agents coordinate city operations.

Features:
- Traffic management agent.
- Electricity management agent.
- Emergency response agent.
- Waste management agent.
- A central dashboard showing decisions.
Unique twist: Introduce a crisis, such as a road closure or power shortage, and watch the agents coordinate.

Tech: Python agents, FastAPI, and an HTML/CSS/JavaScript dashboard.

Demo: Close a major road and show the traffic and emergency agents adapting their decisions.


## Run the visual agent demo

The page is served by FastAPI. Its four Python agents make the decisions shown on the dashboard.

In PowerShell, run these commands from the project folder:

```
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe -m uvicorn server:app --reload
```

Then open http://127.0.0.1:8000/ in your browser. Keep the PowerShell window open while you use the demo.

Suggested judge demo:
1. Choose **Blackout + road closure — combined crisis** and run with **Agents coordinate** selected.
2. Point out the agents' competing requests, the coordinator's power decision, the ambulance route, and the waste truck moving aside.
3. Switch to **Agents act independently** and run again. Compare the hospital diversion and estimated arrival time.

The displayed times are illustrative simulation estimates, not live city data or an LLM response.

## Agent project structure

All agents are kept together in one `agents/` folder, with one Python file per responsibility so teammates can work on separate files:

```
agents/
  __init__.py     package marker
  base.py         shared Agent interface and report/context types
  emergency.py    emergency response decisions
  electricity.py  power decisions
  traffic.py      route finding
  waste.py        truck and route conflicts
  coordinator.py  resolves cross-agent resource conflicts
  map_data.py     shared junction, road, and hospital data
simulation.py              connects agents for one simulation run
test.py                    integration and structure tests
```

There are no separate folders for individual agents. A teammate can own one agent file; the shared `base.py` defines the contract, and `simulation.py` is the integration point. Coordinate before changing those shared files.

Run the tests from the project folder:

```
.\venv\Scripts\python.exe -m unittest -v test
```

## Backend (Member 1)

Run:

```
python -m pip install -r requirements.txt
python -m uvicorn server:app --reload
```

Open http://127.0.0.1:8000/docs to test everything.

| Address | What it does |
|---|---|
| /city | City data |
| /route | Ambulance route |
| /close/{road} and /open/{road} | Close or open a road |
| /traffic/{road}/{cars} | Set traffic |
| /power/{junction}/{level} | Set power level |
| /reset | Restart the demo |
| /agents/map | City map used by the visual dashboard |
| /agents/run (POST) | Run the four Python agents for a crisis |
| /decision (POST) | Check an agent's route |
| /ws (WebSocket) | Live updates |