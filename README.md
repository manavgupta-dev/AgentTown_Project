# AgentTown_Project
A simulated city where independent AI agents manage different city operations.

Features:
- Traffic management agent.
- Electricity management agent.
- Emergency response agent.
- Waste management agent.
- A central dashboard showing decisions.
Unique twist: Introduce a crisis, such as a road closure or power shortage, and watch the agents coordinate.

Tech: Python, React, simulation engine, FastAPI, LLM APIs.

Demo: Close a major road and show the traffic and emergency agents adapting their decisions.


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
| /decision (POST) | Check an agent's route |
| /ws (WebSocket) | Live updates |