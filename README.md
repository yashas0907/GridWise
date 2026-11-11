# GridWise

AI-powered energy optimization for campuses and commercial buildings, built for HackGlobal 2026.

**Development status: Foundation scaffolding.** The backend skeleton (health endpoint) and frontend shell (backend status indicator) run locally. There is no optimization, forecasting, AI or dashboard functionality yet.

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

## Test and build

```powershell
cd C:\Users\phata\projects\GridWIse\backend
uv run pytest

cd C:\Users\phata\projects\GridWIse\frontend
npm run build
```

## Configuration

Copy `.env.example` to `.env` (in the repository root or in `backend/`) and fill in values locally. Never commit `.env`. The backend reads `CORS_ALLOWED_ORIGINS` (default `http://localhost:5173`). The frontend reads `VITE_API_BASE_URL` (default `http://localhost:8000`) from `frontend/.env`; do not put secrets in `VITE_` variables.
