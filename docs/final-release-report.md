# GridWise: final release-candidate report

**Status:** release candidate, code frozen. Nothing is committed (last commit `5931808`) and nothing is deployed.

All requested checks passed. One release-blocking defect was found and fixed during validation (see *Defects found during release checks*). No features, sections or palette values were changed in this pass.

---

## 1. Starting the project

You need Python with [uv](https://docs.astral.sh/uv/) and Node.js with npm. Run each block in its own terminal, from the repository root (the folder containing `backend/` and `frontend/`).

**Backend** (API at http://localhost:8000, docs at http://localhost:8000/docs):

```bash
cd backend
uv sync
uv run uvicorn app.main:app --reload --port 8000
```

**Frontend** (landing page at http://localhost:5173, workspaces from http://localhost:5173/command):

```bash
cd frontend
npm install
npm run dev
```

**Checks** (the same commands used for this report):

```bash
cd backend
uv run --frozen pytest -q
```

```bash
cd frontend
npx vitest run
npx tsc -b --noEmit
npm run lint
npm run build
```

**Configuration:**
- The frontend reads `VITE_API_BASE_URL` from `frontend/.env` (default `http://localhost:8000`).
- The backend reads `CORS_ALLOWED_ORIGINS` (default `http://localhost:5173`).
- `.env.example` lists both. Never commit `.env`.

---

## 2. Final colour palette and semantic mapping

Every colour has one meaning in both themes. **Interaction is deliberately neutral** (ivory at night, ink on paper), so no energy colour ever doubles as a "click me" colour. **Primary actions** are a solid neutral button, one per workspace that has one.

| Meaning | Token | Dark (app) | Light (app) | Where it appears |
|---|---|---|---|---|
| Grid import | `--color-energy-grid` | `#45D8E8` Electric Cyan | `#00788F` | Charts, dispatch board, 2D/3D twin cables, legends |
| Solar | `--color-energy-solar` | `#FFC45C` Solar Amber | `#A05F00` | Charts, twin, solar facts |
| Battery | `--color-energy-battery` | `#A88BFF` Battery Violet | `#5B3FD6` | Charts, twin, charge/discharge arrows |
| EV charging | `--color-energy-ev` | `#E78AD8` EV Magenta | `#B0237F` | Charts, twin, EV hub |
| Critical load | `--color-energy-critical` | `#F1EEE8` | `#121128` | Load charts |
| Flexible load / baseline | `--color-energy-flexible`, `--chart-baseline` | `#8D8BA6` | `#6F6C8C` | Load charts; baseline bars and meters |
| Optimized / better | `--color-volt`, `--color-emerald` | `#D5FF45` Optimized Lime | `#346600` | Improvement deltas, optimized meters, "Passed" and "Proven optimal" pills |
| Outage / critical loss / worse | `--color-danger`, `--color-energy-unserved-critical` | `#FF5576` Outage Coral | `#AE1538` | Outage hours, critical unserved, worse deltas |
| Caution / flexible shed | `--color-warning`, `--color-energy-unserved-flexible` | `#FF9A5C` | `#A3410A` (text), `#D9661A` (chart fill) | Warnings, shed load, "Critical load protected" |
| Interaction / selection / focus | `--color-accent`, focus outline `--color-fg` | `#F1EEE8` Warm Ivory | `#121128` | Selected states, focus rings, links (underlined) |
| Control borders | `--color-control`, `--color-line-strong` | `#5A6382` | `#8F8AAE` | Inputs, buttons, selectors |
| Canvas / plate / raised | `--color-ink-950`, `--color-surface-900`, `--color-surface-700` | `#080B19` Midnight Ink, `#0E1222`, `#1C2236` | `#F4F3FA`, `#FFFFFF`, `#E8E5F3` | Backgrounds |
| Text | `--color-fg`, `-muted`, `-subtle` | `#F1EEE8`, `#BDBAC6`, `#9C99AB` | `#121128`, `#45426A`, `#5C5980` | All text |

**Before → after** (changed in Phase 8; light-theme energy colours deepened for paper):

| Token | Before | After | Why |
|---|---|---|---|
| Interaction (was `cyan`, now `accent`) | dark `#B8A6FF`, light `#5B3FD6` | dark `#F1EEE8`, light `#121128` | Was almost identical to battery violet |
| Warning (dark) | `#FFC45C` | `#FF9A5C` | Was identical to solar amber |
| Warning (light) | `#8A5200` | `#A3410A` | Orange family, distinct from solar |
| Line-strong, dark / light | `#3A4260` / `#B7B2D1` | `#5A6382` / `#8F8AAE` | Control borders were about 2:1; now ≥ 3:1 on plates |
| Grid, light | `#0083A6` | `#00788F` | 4.38 → 5.14 on white |
| Solar, light | `#B36B00` | `#A05F00` | 4.18 → 5.08 on white |
| EV, light | `#C0268F` | `#B0237F` | Deeper; 6.19 on white |
| Flexible / baseline, light | `#8C89AA` | `#6F6C8C` | 3.35 → 5.00 on white |
| Optimized meter bar | interaction violet | optimized lime / green | The bar means "optimized" |
| App logo | legacy blue / green dots | palette solar / grid / lime | The landing keeps the original mark |
| 2D campus accents | `#3CF29A`, `#22D3EE`, `#F87171` | ivory, grid cyan, `#FF5576` | Same meaning as the charts |

**Landing isolation.** The landing page reads its own pinned token block (`.landing-root` in `src/index.css`), independent of the app's tokens and theme. I verified this in the running app on `/`:

| Landing token | Computed value | Matches the frozen value |
|---|---|---|
| `--color-accent` | `#b8a6ff` | yes (the original interaction violet) |
| `--color-line-strong` | `#3a4260` | yes |
| `--color-control` | `#232a40` | yes (the original hairline) |
| `--color-warning` | `#ffc45c` | yes |
| Logo plate | `#14181D` | yes (the original mark) |

The landing source files (`features/landing/**`) were last modified at 08:43 on 2026-11-15, before Phase 8, so none of its code changed. Its 3D scene (`Campus3D`) was not touched.

**One deviation:** the landing's EV hue is `#E78AD8`. It was `#F58BD0` when the landing was first frozen, and was changed in Phase 7 because the palette mandate asked for EV Magenta `#E78AD8`. It is the only landing colour that differs from the original freeze.

---

## 3. Contrast measurements (WCAG 2 relative luminance)

The numbers below were computed from the shipped hex values. Text needs 4.5:1; large text and UI components need 3:1.

**Dark theme**

| Colour | on canvas `#080B19` | on plate `#0E1222` | on raised `#1C2236` |
|---|---|---|---|
| fg `#F1EEE8` (and accent) | 16.91 | 16.07 | 13.62 |
| fg-muted `#BDBAC6` | 10.26 | 9.75 | 8.26 |
| fg-subtle `#9C99AB` | 7.05 | 6.70 | 5.68 |
| Optimized lime `#D5FF45` | 16.99 | 16.15 | 13.68 |
| Outage coral `#FF5576` | 6.35 | 6.04 | 5.12 |
| Warning orange `#FF9A5C` | 9.35 | 8.89 | 7.53 |
| Grid cyan `#45D8E8` | 11.42 | 10.85 | 9.19 |
| Solar amber `#FFC45C` | 12.41 | 11.79 | 9.99 |
| Battery violet `#A88BFF` | 7.28 | 6.91 | 5.86 |
| EV magenta `#E78AD8` | 8.42 | 8.00 | 6.78 |
| Baseline grey `#8D8BA6` | 5.95 | 5.65 | 4.79 |
| Control border `#5A6382` (UI, 3:1) | 3.30 | 3.14 | **2.66** |

**Light theme**

| Colour | on canvas `#F4F3FA` | on plate `#FFFFFF` | on raised `#E8E5F3` |
|---|---|---|---|
| fg `#121128` (and accent) | 16.76 | 18.48 | 14.90 |
| fg-muted `#45426A` | 8.50 | 9.37 | 7.56 |
| fg-subtle `#5C5980` | 5.96 | 6.57 | 5.30 |
| Optimized green `#346600` | 6.25 | 6.89 | 5.56 |
| Outage coral `#AE1538` | 6.43 | 7.08 | 5.71 |
| Warning orange `#A3410A` | 5.74 | 6.33 | 5.10 |
| Grid `#00788F` | 4.66 | 5.14 | **4.15** |
| Solar `#A05F00` | 4.61 | 5.08 | **4.10** |
| Battery `#5B3FD6` | 6.09 | 6.72 | 5.42 |
| EV `#B0237F` | 5.61 | 6.19 | 4.99 |
| Baseline grey `#6F6C8C` | 4.54 | 5.00 | **4.03** |
| Control border `#8F8AAE` (UI, 3:1) | **2.97** | 3.27 | **2.64** |

**Other pairs**

| Pair | Ratio |
|---|---|
| Primary button, dark (ink on ivory) | 16.91 |
| Primary button, light (white on ink) | 18.48 |
| Disabled primary, dark (`#BDBAC6` on `#252A3B`) | 7.47 |
| Disabled primary, light (`#45426A` on `#DBD7EB`) | 6.66 |
| Focus ring, dark (ivory on plate) | 16.07 |
| Focus ring, light (ink on white) | 18.48 |

**Bold values are below threshold on that surface.** None of those pairs appears as rendered text: axe-core reported no colour-contrast violation anywhere (section 4). They are listed so a future change does not put them together.

---

## 4. Checks performed (in the running app and the code, this session)

**Scope and method.**
- **Tool:** axe-core (WCAG 2 A and AA rules), loaded into each page.
- **Disclosures:** every `<details>` was opened before scanning, so folded content was audited too.
- **Studio:** the scan ran after a real preset → Run, so its results were included.

| # | Check | Result |
|---|---|---|
| 1 | Copilot at 390 px, light: "Explain the optimization results" answered with the summary; limitations visible; working folded; no overflow; 0 axe violations | **Pass** |
| 2 | All six workspaces at 390 px, light and dark: horizontal overflow 0 px, header overlaps 0, 0 axe violations on all 12 pages | **Pass** |
| 3 | Keyboard-only: real Tab presses through Command Center (60 stops), Studio (45), Resilience (30), Copilot (25), Twin (25), Analytics (30); every stop showed a focus indicator | **Pass after a fix** (see below) |
| 4 | Accessibility at phone (390), tablet (820 dark and light; 1024 light) and desktop (1440 dark and light): 6 workspaces each, 0 violations everywhere | **Pass** |
| 5 | Studio preset → Run → Results (phone and tablet, both themes, plus desktop): results focused and in view on stacked layouts; "Run complete" status; "Your changes against the base scenario" table present; on desktop the page did not scroll | **Pass** |
| 6 | Scenario consistency: a preset chosen in the Twin showed in the Command Center, Resilience, Analytics and Copilot, and in the top-bar indicator; back, back and forward restored each entry; a full page load of `/command` with no parameters restored preset C, the baseline schedule and hour 14 | **Pass** |
| 7 | Exports, by capturing each download's content: hourly schedule CSV (48 data rows plus header), metric comparison CSV (17 rows plus header), five-preset matrix CSV (10 rows plus header), raw JSON (25.7 kB); Print opened the browser dialog | **Pass** |
| 8a | Frontend tests: `npx vitest run` passed 353 of 353 in 24 files | **Pass** |
| 8b | Backend tests: `uv run --frozen pytest -q` passed 187 (1 library deprecation warning) | **Pass** |
| 8c | Typecheck: `npx tsc -b --noEmit` exits 0 | **Pass** |
| 8d | Lint: `npm run lint` (oxlint) exits 0 | **Pass** |
| 8e | Production build: `npm run build` succeeds. The chunk-size warning for the 3D library was there before this work | **Pass** |
| 9 | No undefined colour tokens: every `var(--color-…)` outside the landing resolves to a defined token | **Pass** |
| 10 | Landing isolation: computed landing tokens match the frozen values; landing files unchanged since 08:43 | **Pass**, with the EV note in section 2 |

**Measured page lengths at 390 × 844, with disclosures closed and the first-visit hint showing:**

| Workspace | Screens |
|---|---|
| Command Center | 6.9 |
| Digital Twin | 4.2 |
| Optimization Studio (after a run) | 12.7–13.1 |
| Resilience Center | 10.7 |
| Analytics | 14.7 |
| Copilot | 4.1 |

Analytics measured 16.2 screens at the start of Phase 8.

### Defects found during release checks

**1. Keyboard focus on the campus map was invisible (release-blocking, fixed).**
- **Cause:** the SVG equipment nodes draw their focus ring with `stroke: var(--color-cyan)`. That token was renamed to `--color-accent` in Phase 8, so the ring had no colour.
- **Fix:** `.twin-node:focus-visible .twin-node-ring` now uses `var(--color-accent)`.
- **Verified:** a focused node draws a 3 px ivory ring.
- **Same root cause, also fixed:** the print stylesheet still defined the old token. It now defines `--color-accent` and `--color-control`, so printed links and borders keep their colour.
- **Guard:** an automated scan confirms no other undefined token remains.
- **File:** `frontend/src/index.css`. No other code changed in this pass.

---

## 5. Screenshots (final build, dark theme)

These were captured from the app's hidden browser pane with a 1440 × 900 viewport. The pane saves an 800 × 500 image of the top-left part of the page, so the right edge of wide layouts is cut off.

| Workspace | File |
|---|---|
| Command Center | [1-command-center.jpg](release-screenshots/1-command-center.jpg) |
| Digital Twin (3D campus) | [2-digital-twin.jpg](release-screenshots/2-digital-twin.jpg) |
| Optimization Studio (after preset → Run) | [3-optimization-studio.jpg](release-screenshots/3-optimization-studio.jpg) |
| Resilience Center | [4-resilience-center.jpg](release-screenshots/4-resilience-center.jpg) |
| Analytics (Key findings) | [5-analytics.jpg](release-screenshots/5-analytics.jpg) |
| Copilot ("Why did the bill change?") | [6-copilot.jpg](release-screenshots/6-copilot.jpg) |

No phone-width or light-theme screenshots were saved. The phone and light checks are the measurements in section 4.

---

## 6. Known limitations

**Not tested**
- **Real people.** Nothing here was tested with real users. The scores in earlier reports are my judgement. Test with first-time users before claiming usability results.
- **Real devices.** Phone and tablet widths were emulated in a desktop browser (with touch emulation below 768 px). No real devices or other browser engines (Safari, Firefox) were tested.
- **Screen readers.** No screen reader (NVDA, VoiceOver) was used. Labels, roles and live regions are covered by axe and the unit tests only.

**Colour and visuals**
- **3D campus colours.** The 3D scene is shared with the frozen landing page, so a few of its internal hues are older shades: battery-charging green `#4FD18B`, disconnected red `#F87171` and solar-panel amber `#FBBF24`. They are close to, but not exactly, the chart palette.
- **Contrast on some surfaces.** Some colour/surface pairs fall below their thresholds (section 3, bold). None appears as rendered text today.
- **Light theme on the campus.** The Twin's campus view is always "night", even in the light theme.

**Layout and interaction**
- **Page length on phones.** Analytics (14.7 screens) and the Studio (about 13) are still long. The scenario comparison and the assumptions and warnings stay fully expanded on purpose, because they hold the five-preset comparison and the unfavourable outcomes.
- **Studio inputs.** The Studio still shows all 40 inputs (starting points and collapsed groups reduce what a first visit has to read).
- **Small touch targets.** The 24 hour cells of the shortfall strip and the range sliders stay below 40 px.
- **Studio scroll on phones.** After Run, the results header lands about 240 px from the top, not at the very top. While the run is pending, the page is too short to scroll further. The results are in view and focused.
- **Twin keyboard order.** Play is reached after the 3D camera controls, about 15 stops in.

**Process and tooling**
- **Commit size.** Everything since `5931808` (Phases 1–8) is uncommitted. It is a large change set to review before committing.
- **Low memory.** On this machine, run `tsc` and the build with the 3D browser preview closed, or they can run out of memory.

---

## 7. Files changed

Files modified since 09:55 on 2026-11-15 (late Phase 7, Phase 8 and this pass). Earlier Phase 1–7 changes are listed in `docs/implementation-report.md`.

- **New:**
  - `frontend/src/app/StartHere.tsx`
  - `frontend/src/app/StartHere.test.tsx`
  - `frontend/src/design/buttonStyles.ts`
  - `docs/final-release-report.md`
  - `docs/release-screenshots/*.jpg` (6)
- **Tokens and shell:**
  - `frontend/index.html`
  - `frontend/src/index.css`
  - `frontend/src/domain/energy.ts`
  - `frontend/src/app/{AppShell,Logo,PageHeader,StatusPages,ThemeToggle,navigation,theme}.ts(x)`
  - `frontend/src/app/app.test.tsx`
  - `frontend/src/test/setup.ts`
- **Design components:**
  - `frontend/src/design/{AssumptionBadge,ChangedIndicator,HourScrubber,HourSelector,KpiTile,SegmentedControl,SliderField,StatusPill,Switch,index}.ts(x)`
- **Workspaces:**
  - `features/analytics/{AnalyticsPage,AnalyticsPage.test,AnalyticsParts,CarbonAnalysis,CostBreakdown,ExportPanel,ResilienceAnalytics,ScenarioMatrix}`
  - `features/campus/CampusRig`
  - `features/command-center/{EnergyOverview,PerformanceKpis,ResilienceSnapshot,TwinHero}`
  - `features/copilot/{AnswerCard,Conversation,Copilot.test,CopilotPage,EvidenceVisual,ExplainPanel}`
  - `features/copilot/engine/{answers,engine,engine.test,intents}`
  - `features/dispatch/DispatchBoard`
  - `features/resilience/{LoadServiceChart,OutageSequence,PresetSelector,PriorityProof,ResilienceCenterPage,ResilienceCenterPage.test}`
  - `features/shared/PresetSelect`
  - `features/studio/{ConfigPanel,StartingPoints,StudioPage,StudioPage.test,useStudio}`
  - `features/twin/{AssetPicker,DigitalTwinPage,DigitalTwinPage.test,NodeDetails,TwinDataTable,TwinTimeline}`

**Not changed:**
- the backend, optimizer, API contracts and simulation logic;
- `features/landing/**`;
- `features/campus3d/**`.
