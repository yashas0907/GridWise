# GridWise

AI-assisted energy optimization for campuses and commercial buildings, built for HackGlobal 2026.

GridWise coordinates solar generation, battery storage, EV charging and flexible building loads over a 24-hour day. A mixed-integer optimizer plans the day, an interactive digital twin shows it, and a rule-based Copilot explains the results in plain language.

> **Simulation, not a live system.** GridWise runs on realistic, configurable, **simulated** scenarios. It does not connect to real meters or equipment, does not control anything, and uses no forecasts or measured data. All prices, tariffs and penalties are labelled assumptions, not verified figures.

## What you can do

| Page | Route | Purpose |
|---|---|---|
| Landing | `/` | Cinematic scroll story told with real optimizer results |
| Command Center | `/command` | Operating status, KPIs against the baseline, live twin preview, 24-hour energy chart |
| Digital Twin | `/twin` | Interactive 3D (and 2D) campus for any hour of the baseline or optimized schedule |
| Optimization Studio | `/studio` | Edit a scenario, run the real optimizer, compare with the baseline |
| Resilience Center | `/resilience` | Grid-outage and solar-shortfall presets A-E with measured outcomes |
| Analytics | `/analytics` | Energy, cost, carbon and resilience for the presets; CSV, JSON and print/PDF export |
| Copilot | `/copilot` | Rule-based explanations; every number is cited back to a backend field |

## ARCHITECTURE

```
Browser (React SPA, static files)
   |  GET/POST /api/...   (relative URL, same origin)
   v
Nginx  --- serves frontend/dist, proxies /api/ --->  Uvicorn + FastAPI (127.0.0.1:8000)
                                                        |
                                                        v
                                       Solver worker process (SciPy milp / HiGHS)
```

- **Frontend** (`frontend/`): React 19, TypeScript (strict), Vite, Tailwind CSS 4, React Router 7, TanStack Query, Recharts, React Three Fiber (3D campus), GSAP (landing). Fonts are self-hosted. API types are generated from the backend's OpenAPI schema.
- **Backend** (`backend/`): Python 3.12, FastAPI, Pydantic, NumPy, SciPy. Stateless: no database, no run history, no secrets. Routes: `/api/health`, `/api/energy/*`, `/api/optimization/run`.
- **Optimizer**: baseline (rule-based) versus optimized (mixed-integer linear program, HiGHS). Energy balance, battery limits, grid import limit, outage handling with critical-load priority. Formulation and measured results: [backend/docs/OPTIMIZATION.md](backend/docs/OPTIMIZATION.md).
- **Solver isolation**: each solve runs in a separate worker process with a hard deadline (`app/services/solver_pool.py`), so a stuck solve cannot block the API.
- **Copilot**: runs in the browser. It is a rule-based engine, **not an AI model**; no LLM or external service is used.

## Simulation limitations

- Scenarios are synthetic; nothing is measured or forecast. The backend keeps no history, so there are no trends over time.
- The optimizer assumes **perfect foresight** of tariffs, solar and outages; the baseline only reacts.
- Tariff, demand charge, battery wear cost, carbon price and outage penalties are **assumptions** (listed in each response's `assumptions` field), not real prices.
- The twin shows the energy balance at a shared bus, not which source supplies which load.
- Load can be shed during outages but not shifted in time; no grid export.
- The solver time limit is capped at 10 seconds (30-second hard deadline per request).
- GridWise is a prototype for demonstration, not for operating real facilities.

## Local development

Prerequisites: Node.js 20.19+ or 22.12+ with npm, and [uv](https://docs.astral.sh/uv/) (installs Python 3.12).

```bash
# terminal 1 - backend on http://127.0.0.1:8000 (API docs at /docs)
cd backend
uv sync
uv run uvicorn app.main:app --reload --port 8000

# terminal 2 - frontend on http://localhost:5173
cd frontend
npm ci
npm run dev
```

The Vite dev server proxies `/api` to the backend, so no configuration is needed. The sidebar shows "Backend online" when `GET /api/health` succeeds.

### Tests and checks

```bash
cd backend  && uv run pytest
cd frontend && npm test && npm run lint && npm run typecheck && npm run build
```

On low-memory machines: `npx tsc -b --noEmit --singleThreaded` and `RAYON_NUM_THREADS=1 npx vite build`. Vitest already runs in a single worker.

If the backend models change, regenerate the frontend API types with the backend running: `cd frontend && npm run gen:api`.

## Configuration

GridWise needs **no API keys or secrets**. Copy `.env.example` to `.env` (repository root or `backend/`) only to set:

| Variable | Default | Meaning |
|---|---|---|
| `APP_ENV` | `development` | Shown by `/api/health` |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | Comma-separated origins allowed cross-origin; unnecessary when Nginx serves both on one origin |
| `GRIDWISE_SOLVER_ISOLATION` | `process` | `inline` solves inside the API process (used by tests) |
| `VITE_API_BASE_URL` | empty | Build-time; empty means relative `/api`. Never put secrets in `VITE_` variables. |

`.env` files are git-ignored. Never commit them.

## Deployment (Ubuntu 24.04 behind Nginx)

The frontend is static files; Nginx serves them and proxies `/api/` to Uvicorn on `127.0.0.1:8000`. Run **one** Uvicorn worker.

```bash
sudo apt update && sudo apt install -y nginx git curl ufw certbot python3-certbot-nginx
curl -LsSf https://astral.sh/uv/install.sh | sh          # then: source ~/.local/bin/env
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable

sudo git clone https://github.com/<you>/<repo>.git /opt/gridwise
sudo chown -R $USER /opt/gridwise && cd /opt/gridwise

# Backend (uses the system Python 3.12 so the www-data service user can run it)
cd backend && uv sync --frozen --no-dev --python /usr/bin/python3.12 && cd ..
printf 'APP_ENV=production\n' > backend/.env

# Frontend (needs ~1.5 GB RAM; on a 1 GB server add swap or build elsewhere)
cd frontend && npm ci && npm run build && cd ..
```

`/etc/systemd/system/gridwise.service`:

```ini
[Unit]
Description=GridWise API
After=network.target

[Service]
User=www-data
WorkingDirectory=/opt/gridwise/backend
ExecStart=/opt/gridwise/backend/.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
Restart=always
Environment=HOME=/tmp

[Install]
WantedBy=multi-user.target
```

`/etc/nginx/sites-available/gridwise`:

```nginx
server {
    listen 80;
    server_name your-domain.example;
    root /opt/gridwise/frontend/dist;

    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 40s;
    }
    location / {
        try_files $uri /index.html;
    }
}
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now gridwise
sudo ln -s /etc/nginx/sites-available/gridwise /etc/nginx/sites-enabled/gridwise
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d your-domain.example        # HTTPS (needs DNS pointing at the server)
curl https://your-domain.example/api/health
```

Update: `git pull`, rebuild the frontend (`npm ci && npm run build`), `uv sync --frozen --no-dev`, `sudo systemctl restart gridwise`.

## Demo script (3 minutes)

1. Open `/` and scroll the cinematic story (the landing plays calmly, driven only by scroll, when the OS requests reduced motion).
2. Press **Enter the platform**: the Command Center shows the optimized day against the baseline.
3. **Digital Twin**: scrub the hours; orbit the 3D campus.
4. **Resilience Center**: pick preset C (long grid outage) and see critical load protected.
5. **Optimization Studio**: change an input and press **Run optimization**.
6. **Copilot**: ask a suggested question (for example about the battery or the bill) and open the evidence for any number.

## Project layout

```
backend/   FastAPI app (app/models, app/services, app/routers), tests/, docs/OPTIMIZATION.md
frontend/  React app: src/app, src/api, src/design, src/domain, src/features/<workspace>
docs/      design direction and QA reports (screenshots in docs/release-screenshots)
```

## License

No license file has been chosen yet; until one is added, all rights are reserved by the authors.
