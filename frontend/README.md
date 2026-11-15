# GridWise frontend

React 19 + TypeScript (strict) + Vite + Tailwind CSS 4. See the root [README](../README.md) for setup, run and test commands, and for how API types are generated (`npm run gen:api`).

## Structure

| Folder | Contents |
|---|---|
| `src/app` | Application shell (sidebar, top bar, mobile tab bar), routes, navigation, query client, status pages |
| `src/api` | `client.ts` (the only code that calls the backend: base URL, 15 s timeout, `ApiError`), `errors.ts`, `queries.ts` (TanStack Query hooks), generated `schema*.gen.ts`, `types.ts` |
| `src/design` | Design system: Panel, KpiTile/KpiStrip, DeltaBadge, StatusPill, AssumptionBadge, Skeleton, EmptyState, ErrorPanel, ChartFrame, SegmentedControl, HourScrubber |
| `src/domain` | Formatters (INR with Indian grouping, kW, kWh, %, hours, durations), energy colour palette, chart series |
| `src/features` | One folder per workspace; `copilot/engine` is the Copilot's rule-based explanation engine (no React) |
| `src/test` | Test setup and test-only fixtures (never imported by the app); `test/live` holds preset responses captured from the live API by `scripts/capture-preset-responses.mjs` |

## Rules

- Every number on screen comes from a backend response. Loading shows skeletons, failures show `ErrorPanel`, and nothing is ever filled in with made-up values.
- Colours come from the tokens in `src/index.css`. The energy palette (grid, solar, battery, EV, unserved load) has one meaning everywhere, and `src/domain/energy.ts` mirrors it for charts; a test keeps the two in sync.
- Values that depend on a modelling assumption carry an `AssumptionBadge`.

Configuration: the app calls a relative `/api` (proxied to the backend by Vite in development and by Nginx in production). Set `VITE_API_BASE_URL` only to target a backend on another origin. Never put secrets in `VITE_` variables; they are exposed to the browser.
