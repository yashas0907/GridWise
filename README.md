# GridWise

AI-powered energy optimization for campuses and commercial buildings, built for HackGlobal 2026.

**Development status: Phase 4.5 - Analytics (frontend) on the Phase 3.2 resilience engine.** The backend can simulate a 24-hour campus scenario, compute a rule-based baseline and a mixed-integer linear optimization (SciPy/HiGHS), and compare them. The bill is calculated from explicit billing settings only, and battery wear is costed for both schedules. It can also simulate grid outages and solar shortfalls: it splits demand into critical and flexible load, serves critical load first (proven by lexicographic optimization), and reports exactly how much energy goes unserved. Five deterministic presets (A-E) demonstrate this. **Phase 4.0** adds the frontend foundation: the application shell, routing, design system and typed API client, and a Command Center that shows the real scenario and runs a real optimization on request. **Phase 4.1** adds the Resilience Center (`/resilience`): the five presets with their measured outcomes, hourly load service, battery and grid response, a baseline-versus-optimized comparison, and the solver's priority stages checked against physical limits. **Phase 4.2** adds the Digital Twin (`/twin`): the campus as a live energy-flow diagram for any hour of the baseline or optimized schedule, with playback, outage visualization, per-node details and an hourly data table. **Phase 4.3** turns the Command Center (`/`) into the operational dashboard: it runs the selected preset on first load and brings together the operating status, five performance KPIs against the baseline, a live Digital Twin preview, a resilience snapshot, a 24-hour energy chart and the optimization summary. **Phase 4.4** adds the Optimization Studio (`/studio`): build a scenario from preset A or the default day, run the real optimizer on it, and compare the result with the baseline and with the unchanged base scenario. **Phase 4.5** adds Analytics (`/analytics`): the five presets in depth (energy, cost, carbon and resilience) with a five-preset comparison and CSV, JSON and print/PDF exports. Every workspace is now built, and there is no forecasting or AI assistant. See [backend/docs/OPTIMIZATION.md](backend/docs/OPTIMIZATION.md).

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

- Frontend: React 19, TypeScript 7 (strict), Vite 8, Tailwind CSS 4, React Router 7, TanStack Query 5, Recharts 3, Lucide icons, self-hosted Inter and JetBrains Mono
- Backend: Python 3.12, FastAPI, Uvicorn, Pydantic Settings, uv
- Optimization: SciPy `milp` with the HiGHS solver (mixed-integer linear programming)
- Testing: pytest and httpx (backend); Vitest and React Testing Library (frontend)
- Explanations: a rule-based explanation engine in the frontend (the Copilot). No LLM or AI model is connected.
- Deployment: Vultr Compute
- Source control: Git and GitHub

## Planned MVP features

1. Interactive Energy Digital Twin
2. Mathematical energy optimization engine
3. Demand and solar forecasting, or configurable simulation
4. Explainable assistant (built as the Copilot: a rule-based explanation engine, not an AI model)
5. Before-and-after analytics: energy cost, grid consumption, peak demand, carbon
6. Resilience simulation (for example, a grid outage)

## Project layout

```
GridWIse/
  backend/    FastAPI app (uv-managed, Python 3.12)
    app/      models/, services/ (optimizer, baseline, validation, presets), routers/
    docs/     OPTIMIZATION.md
    tests/    pytest tests
  frontend/   React + TypeScript + Vite + Tailwind CSS
    src/app/        shell, routes, navigation, query client
    src/api/        API client, error normalization, query hooks, generated types
    src/design/     design system components
    src/domain/     formatters, energy colour palette, chart series
    src/features/   one folder per workspace (command-center, twin, studio, resilience, analytics)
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

The sidebar shows "Backend online" when `GET /api/health` succeeds (checked every 30 seconds) and "Backend offline" when it does not. Start the backend first: the frontend never shows invented data when it is unreachable.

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
npm test            # Vitest + React Testing Library
npm run lint        # oxlint
npm run typecheck   # tsc -b (strict)
npm run build       # type-check + production bundle
```

## Frontend

The frontend has six workspaces: Command Center (`/`), Digital Twin (`/twin`), Optimization Studio (`/studio`), Resilience Center (`/resilience`), Analytics (`/analytics`) and Copilot (`/copilot`). Each workspace is code-split, and the chart library loads only with the first chart.

The Command Center, the Resilience Center and the Digital Twin keep their state in the URL (`?preset=extended_grid_failure&view=baseline&hour=19`), so any view can be shared and the same preset, schedule and hour opens in any of them. All three request a preset the same way, so each preset is solved once per session and then read from the cache.

The Command Center opens on preset A, "Normal campus day" (the same economics as the backend's default scenario). Its KPIs are backend fields (`total_billed_cost_inr`, `peak_grid_demand_kw`, `carbon_emissions_kg`, `solar_share_of_consumption`, `battery_equivalent_full_cycles`) shown against the baseline:
- **Bad results stay visible.** A result worse than the baseline is shown as worse.
- **Solar share is not "renewable share".** The grid's renewable content is unknown, so the KPI is the solar share of supply, and its change is in percentage points.
- **Battery cycles get no verdict.** More cycling is neither good nor bad in itself; its cost appears as battery wear.
- **Rounding noise reads "Same".** A change that rounds to zero at display precision is shown as unchanged, even when the backend's strict comparison calls it an improvement.
- **The bill gets context.** When the baseline ends the day below its battery requirement, a note beside the bill says that part of its lower bill is energy borrowed from the battery.

The "result received" time is when this browser received the response, not a backend timestamp; the backend does not record runs.

The Optimization Studio edits a draft and never runs it until **Run optimization** is pressed. The draft (base plus changed controls) is kept in the URL (`/studio?base=default&c=…`), so a link restores it but does not run it. Each control has a deliberately narrow interaction range, always inside the backend's limits. The 24-hour profiles are changed by scale factors and hour toggles, and the Studio builds the 24 values the backend receives. An unchanged base is sent as the preset request itself and shares its cached result with the other workspaces. A changed scenario is sent in full, so its result can never be confused with a preset's. Studio runs use a 25-second timeout instead of the global 15 seconds.

Custom runs stay in the Studio: the Digital Twin and Resilience Center show the presets only. The Studio does not shift flexible load (it can only be shed), export to the grid, set an hourly critical share, set an end-of-day battery target other than "at least the starting charge", show live telemetry or solver progress, or keep a run history. The rule-based baseline does not obey the grid import limit; when it breaks it, the Studio shows the backend's warning that the comparison is against an infeasible reference.

Analytics is scenario analytics: five simulated 24-hour presets solved by the optimizer, not historical or measured data. It has no trends over time because the backend keeps no run history.
- **Cost and carbon by hour.** These are exact: grid import × tariff (or × carbon intensity) × 1 h, and the page checks that the 24 hours add up to the backend's `energy_cost_inr` and `carbon_emissions_kg`.
- **Energy served is shown with every cost.** Energy served = building load served + EV energy delivered, i.e. the served part of the backend's total load. Billed cost per kWh served = total billed cost ÷ energy served, a normalized indicator rather than a tariff.
- **The presets are not ranked.** They stay in A–E order, because an outage preset can have a lower bill simply because less energy is served. Baseline battery shortfalls and infeasible baselines are flagged.
- **Exports.**
  - CSV files keep the backend's full precision, leave missing values empty, and mark every row `data_source=simulated`; derived columns end in `_derived`.
  - The JSON export is the selected preset's response as received.
  - **Print / Save as PDF** uses the browser's print dialog with a light, high-contrast print theme; no PDF library is used.

The Digital Twin draws only values from the backend's hourly schedule. The campus bus is a balance point (supply equals use every hour); the twin does not show which source supplies which load, because the optimizer does not decide that. Line width is proportional to power, arrows and moving dashes show direction, and animation stops when the operating system asks for reduced motion. Playback only changes which hour is shown. It runs all five presets once to show each one's measured outcome; results are cached because the backend is deterministic.

The Copilot explains the simulated results in plain language. It is labelled everywhere as a **rule-based explanation engine, not an AI model**: it runs in the browser, uses no LLM and no external service, and sends no requests of its own.
- **Where.** The `/copilot` workspace, and an **Explain** button in the top bar of every other workspace. The button opens a panel that explains exactly the preset (or submitted Studio run), schedule and hour that workspace shows. In the Studio it stays disabled until a run has been submitted: drafts are never explained.
- **How.** A typed or suggested question is matched to a known topic by fixed rules (battery at an hour, an hour overall, bill, peak, carbon, protected loads, critical shortfall, baseline against optimized, the objective, operator considerations, what-if). The answer is built from the response the workspace already holds; other presets are used only if they are already in the cache.
- **Evidence.** Answer text cannot contain digits: every number is an evidence record with a label, the exact value, a unit, and the response field it was read from (for example `optimized_schedule.battery_charge_kw[2]`) or, for calculated values, the formula and its inputs. Tests check every field path and recompute every formula against responses captured from the live API (`frontend/src/test/live`, refreshed with `node scripts/capture-preset-responses.mjs` while the backend runs).
- **Honesty.** Answers are split into simulation facts, how values are calculated, suggested operator considerations (always marked as simulated; GridWise controls no equipment) and what the data cannot tell. The solver reports no dual values or binding constraints, so answers describe verifiable conditions ("the tariff during this hour was…", "this is consistent with…"), never the solver's reasons. Questions about live data, buildings or devices, equipment control, forecasts or trends, grid export, load shifting or which source supplied which load are declined, not guessed.
- **What-if.** The Copilot predicts nothing. It links to the Optimization Studio with the change filled in on top of the scenario's own inputs; nothing runs until **Run optimization** is pressed there. Reduced solar is compared with preset D only when preset D's real result is already loaded.
- **Conversation.** One conversation is shared by the workspace and the panel for the session. Each answer keeps the context it was asked about, and is marked when the context on screen has changed since.

**API types are generated from the backend, not written by hand.** With the backend running, regenerate them after any backend model change:

```powershell
cd C:\Users\phata\projects\GridWIse\frontend
npm run gen:api
```

This writes `src/api/schema.gen.ts` (response types: fields with backend defaults are always present), `src/api/schema.request.gen.ts` (request types: those fields are optional) and `src/api/schema.bounds.gen.ts` (the backend's validation limits and defaults, read from the same OpenAPI document by `scripts/gen-api-bounds.mjs`, because `openapi-typescript` drops them). A test fails if any Optimization Studio control allows a value the backend would reject. `openapi-typescript` requires TypeScript 5 and cannot be installed next to the project's TypeScript 7, so the script runs it through `npx` with a pinned TypeScript 5 in an isolated cache. The generator is not a project dependency, and the generated files are committed.

**Low-memory machines.** Vitest runs in a single worker (`vite.config.ts`). Starting a worker per CPU core exhausted memory on the development machine.

## Configuration

Copy `.env.example` to `.env` (in the repository root or in `backend/`) and fill in values locally. Never commit `.env`. The backend reads `CORS_ALLOWED_ORIGINS` (default `http://localhost:5173`). The frontend reads `VITE_API_BASE_URL` (default `http://localhost:8000`) from `frontend/.env`; do not put secrets in `VITE_` variables.
