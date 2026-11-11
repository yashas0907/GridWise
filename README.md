# GridWise

AI-powered energy optimization for campuses and commercial buildings, built for HackGlobal 2026.

**Development status: Phase 3.2 - energy resilience engine (backend only).** The backend can simulate a 24-hour campus scenario, compute a rule-based baseline and a mixed-integer linear optimization (SciPy/HiGHS), and compare them. The bill is calculated from explicit billing settings only, and battery wear is costed for both schedules. It can also simulate grid outages and solar shortfalls: it splits demand into critical and flexible load, serves critical load first (proven by lexicographic optimization), and reports exactly how much energy goes unserved. Five deterministic presets (A-E) demonstrate this. The frontend is still only the connection-status shell; there is no dashboard, forecasting or AI assistant yet. See [backend/docs/OPTIMIZATION.md](backend/docs/OPTIMIZATION.md).

## Description

GridWise helps facilities optimize electricity use by coordinating solar generation, battery storage, EV charging and flexible building loads. It combines an interactive energy digital twin with a mathematical optimization engine and an explainable AI assistant.

The prototype runs on **realistic, configurable simulations**. It does not control real electrical equipment and has no real-time integrations.

## Problem statement

Buildings pay for energy at varying prices and are often billed for their peak demand. Solar output, battery capacity, EV charging and shiftable loads all interact, and facility managers lack tools that plan them together, show the trade-offs, and explain decisions in plain language.

## Proposed architecture (initial)

- **Frontend:** a single-page app showing the digital twin, scenarios, results and the assistant.
- **Backend API:** a Python service that runs simulations, forecasts and the optimizer.
- **Optimization engine:** a mathematical program (real constraints: energy balance, battery limits, grid import limits, load flexibility windows) that minimizes cost, peak demand and carbon.
- **Forecasting / simulation:** configurable demand and solar profiles.
- **AI assistant:** an LLM that explains optimizer results. It never replaces the optimizer.
- **Storage:** to be chosen based on actual needs (SQLite is likely enough for the MVP).

## Technology stack

- Frontend (installed): React, TypeScript, Vite, Tailwind CSS
- Backend (installed): Python 3.12, FastAPI, Uvicorn, Pydantic Settings, uv
- Testing (installed): pytest, httpx
- Optimization: SciPy is installed for future use; no optimizer is implemented yet
- AI: LLM provider (planned, to be selected)
- Deployment: Vultr Compute
- Source control: Git and GitHub

## Planned MVP features

1. Interactive Energy Digital Twin
2. Mathematical energy optimization engine
3. Demand and solar forecasting, or configurable simulation
4. Explainable AI assistant
5. Before-and-after analytics: energy cost, grid consumption, peak demand, carbon
6. Resilience simulation (for example, a grid outage)

## Project layout

```
GridWIse/
  backend/    FastAPI app (uv-managed, Python 3.12)
    app/      main.py, config.py, routers/
    tests/    pytest tests
  frontend/   React + TypeScript + Vite + Tailwind CSS
```

## Prerequisites

- Node.js 20.19+ or 22.12+, and npm
- [uv](https://docs.astral.sh/uv/) (it installs and manages Python 3.12 for the backend)

## Setup (Windows PowerShell)

Backend (first time only; `uv` creates `backend\.venv` with Python 3.12):

```powershell
cd C:\Users\phata\projects\GridWIse\backend
uv sync
```

Frontend (first time only):

```powershell
cd C:\Users\phata\projects\GridWIse\frontend
npm install
```

## Run (two separate terminals)

Backend, at http://localhost:8000 (API docs at `/docs`):

```powershell
cd C:\Users\phata\projects\GridWIse\backend
uv run uvicorn app.main:app --reload --port 8000
```

Frontend, at http://localhost:5173:

```powershell
cd C:\Users\phata\projects\GridWIse\frontend
npm run dev
```

The page shows a "Backend: Connected" badge when `GET /api/health` succeeds, and a clear error message when it does not.

## API

| Endpoint | Purpose |
|---|---|
| `GET /api/health` | liveness check |
| `GET /api/energy/scenario` | the default deterministic 24-hour campus scenario (kW, kWh, INR, kg CO2e) |
| `GET /api/energy/presets` | the five resilience presets A-E (id, name, outage hours, solar change) |
| `GET /api/energy/presets/{preset_id}` | the full scenario of one preset (editable, can be posted back) |
| `POST /api/optimization/run` | run baseline + optimization; body is optional (`scenario` **or** `preset`, `weights`, `solver`, `baseline_policy`) |

Interactive docs: http://localhost:8000/docs. Examples (PowerShell):

```powershell
# Run the default scenario
Invoke-RestMethod -Method Post http://localhost:8000/api/optimization/run | ConvertTo-Json -Depth 6

# Fetch the scenario, change it, and run it
$s = Invoke-RestMethod http://localhost:8000/api/energy/scenario
$s.grid.max_import_kw = 700
$body = @{ scenario = $s; weights = @{ carbon_price_inr_per_kg = 5 } } | ConvertTo-Json -Depth 6
Invoke-RestMethod -Method Post http://localhost:8000/api/optimization/run -ContentType 'application/json' -Body $body
```

Invalid input returns HTTP 422 with the offending field in `loc`. A scenario with no feasible schedule returns HTTP 422 with `detail.code = "optimization_infeasible"` and diagnostics. The solver time limit is capped at 10 seconds.

**Assumptions, not verified prices.** Each one is returned in the response's `assumptions` list so it can be labelled in the UI:

| Setting | Default | Role |
|---|---|---|
| `scenario.billing.demand_charge_inr_per_kw` | 15 INR per kW of daily peak | part of the bill (daily-equivalent, not a real tariff) |
| `scenario.battery.wear_cost_inr_per_kwh` | 3 INR per kWh cycled | battery operating cost for both schedules; not billed |
| `weights.carbon_price_inr_per_kg` | 2 INR per kg CO2e | steers the optimizer only; never billed |

Objective weights (`weights.energy_cost_weight`, `weights.demand_charge_weight`, `weights.carbon_price_inr_per_kg`) change what the optimizer prioritizes, never the reported bill.

### Resilience

```powershell
# Run a preset: grid outage 14:00-22:00
$r = Invoke-RestMethod -Method Post http://localhost:8000/api/optimization/run -ContentType 'application/json' -Body '{"preset": "extended_grid_failure"}'
$r.resilience.optimized | Select-Object resilience_status, critical_load_served_percentage, unserved_critical_energy_kwh, unserved_flexible_energy_kwh
```

A scenario becomes a resilience scenario through three inputs:
- `grid.availability`: 24 booleans, where false means an outage with grid import exactly 0.
- `solar_multiplier`: 24 values in [0, 1] that scale the solar forecast.
- `resilience.allow_load_shedding: true`.

With load shedding disabled (the default), all demand must be served, exactly as in Phase 3.1, so an outage that cannot be covered returns HTTP 422 `optimization_infeasible` with guidance. With it enabled, the response's `resilience` block reports each schedule's `resilience_status`:
- `fully_served`
- `critical_load_protected`
- `critical_load_at_risk`

It also reports unserved critical, flexible and EV energy in kWh, served percentages and critical-load reliability. The status comes only from the measured schedule, never from the solver status.

More assumptions, also listed in `assumptions`. None of them is a verified price:

| Setting | Default | Role |
|---|---|---|
| `scenario.resilience.critical_load_fraction` | 0.35 | share of building demand that is critical |
| `scenario.resilience.unserved_critical_penalty_inr_per_kwh` | 200 INR/kWh | value of unserved critical energy (reporting only; priority does not depend on it) |
| `scenario.resilience.unserved_flexible_penalty_inr_per_kwh` | 20 INR/kWh | value of unserved flexible or EV energy (reporting only) |

The optimizer is assumed to know the outage in advance (perfect foresight); the baseline only reacts. See section 10 of [backend/docs/OPTIMIZATION.md](backend/docs/OPTIMIZATION.md) for the formulation and the measured preset results.

## Test and build

```powershell
cd C:\Users\phata\projects\GridWIse\backend
uv run pytest

cd C:\Users\phata\projects\GridWIse\frontend
npm run build
```

## Configuration

Copy `.env.example` to `.env` (in the repository root or in `backend/`) and fill in values locally. Never commit `.env`. The backend reads `CORS_ALLOWED_ORIGINS` (default `http://localhost:5173`). The frontend reads `VITE_API_BASE_URL` (default `http://localhost:8000`) from `frontend/.env`; do not put secrets in `VITE_` variables.
