# Implementation report: first-time-user audit, phases 1–7

Source of findings: `docs/first-time-user-audit.md`. Nothing here is committed yet. The landing page, the optimization engine and the backend API were not touched in this pass.

## What changed, by phase

**1. One scenario everywhere.**
- New `features/shared/scenarioStore.ts` remembers preset, schedule and hour in `localStorage` (`gridwise-scenario`).
- `useScenarioParams` resolves each value in this order: the URL first, then the remembered scenario, then one shared default (A, normal day). The per-page defaults (A, B and C) are gone.
- The sidebar and the bottom tabs carry the scenario into Command Center, Twin, Resilience, Analytics and Copilot.
- The top bar shows the active scenario (letter, name and schedule).
- Back and forward restore each history entry's own scenario.
- Runs keep the shared TanStack Query keys, so a preset is never solved twice.

**2. Studio on phones and tablets.**
- Below 1280 px, Run scrolls to the results, moves focus there and announces "Run complete".
- A "View results" button stays available.
- Side by side (1280 px and wider), the page never scrolls.

**3. Trust.**
- **Command Center:** says why the optimized bill can be higher. The baseline ends the day short of its battery requirement; otherwise the optimizer trades the bill against carbon and wear.
- **Resilience:** shows the critical-load % beside every status pill (overview and preset cards).
- **Resilience, economic stage:** "Then cost" is now "Then the combined cost", broken down into the bill, battery wear and the carbon penalty.
- **Studio:** names its two comparisons, "Optimizer against simple rules" and "Your changes against the base scenario", and says what each measures.
- **KPI note:** names the baseline as the simple rule-based schedule.
- **Command Center status card:** solver and timing detail is folded into a disclosure.

**4. Navigation.**
- **Twin:** the timeline sits directly under the campus, with a note that the hour is shared.
- **Resilience:** the outage sequence (with Play) comes right after the scenario picker. Play is at y = 488 px of 900 at desktop width and y = 569 px of 812 on a phone.
- **Resilience on phones:** the scenario cards are a swipeable row that keeps the selected card in view.

**5. Copilot.**
- "What is happening right now?" and other "now" or "currently" questions answer for the selected simulated hour and start with "Simulated, not measured".
- Questions asking for live, meter or telemetry data are still declined.
- "Explain the optimization results" gives the summary.
- "Why did the optimizer make this decision?" gets a new `decision` answer: what the schedule does that hour and the conditions around it, with no causal claim.
- "Explain like I am five" gives a plain-words summary.

**6. Simplification.**
- **Studio:**
  - four "Starting points" fill in existing inputs and never run anything;
  - only Solar, Battery and Grid start open;
  - a collapsed group with changes opens by itself.
- **Analytics:**
  - opens with "Key findings";
  - section titles are now questions;
  - secondary charts sit in labelled disclosures, as do the scenario bars, which repeat the table;
  - the misleading "Click an hour to show it in the twin" copy is fixed;
  - exports are unchanged.

**7. Small screens and polish.**
- **Header:**
  - shorter Explain label on phones;
  - no overlaps at 375 px.
- **Touch targets:** a 40 px minimum on touch screens for segmented controls, the theme toggle, Explain, Play and Restart, hour steppers, asset buttons, "Open in…" links and assumption badges.
- **Mobile tab:** "Overview" is now "Command".
- **Dispatch legend:** grouped into Supply and Use.
- **Twin inspector:** jargon replaced with plain words.
- **Palette:** night EV magenta is now #E78AD8.

## Audit findings

| # | Status |
|---|---|
| P0 #1 Studio results invisible on single column | Resolved |
| P1 #2 Different default per workspace | Resolved |
| P1 #3 Bill-increase reason missing | Resolved |
| P1 #4 Expert status too prominent | Resolved on Command Center; the Studio run header still shows backend time |
| P1 #5 "Then cost" against the bill | Resolved |
| P1 #6 Twin timeline far from campus | Resolved |
| P1 #7 Resilience Play below the fold | Resolved |
| P1 #8 Same status, different outcomes | Resolved (critical % shown) |
| P1 #9 Studio's 40 inputs, no quick start | Partly: starting points and collapsed groups; all 40 inputs remain |
| P1 #10 Two Studio comparisons look alike | Resolved |
| P1 #11 Analytics density | Partly: findings first, question titles, folded detail; still long on phones |
| P1 #12 Wrong EnergyOverview copy | Resolved |
| P1 #13 Four failed Copilot phrasings | Resolved |
| P2 #14 Header dot overlaps wordmark | Resolved |
| P2 #15 "Overview" tab label | Resolved |
| P2 #16 Touch targets | Mostly; chart hour cells and the range slider are still small |
| P2 #17 14-item dispatch legend | Grouped; still 14 items |
| P2 #18 Twin inspector jargon | Resolved |
| P2 #19 Repeated preset card text | Resolved |
| P2 #20 Five equal-weight headline tiles | Not addressed |
| P3 #21–#24 | Not addressed |

## Tests added or updated
- `features/command-center/situation.test.ts` (new): bill reason with and without a baseline battery shortfall.
- **Twin:**
  - shared default scenario;
  - remembered scenario across a reload;
  - a scenario chosen in the Twin reaches the Command Center and the top bar.
- **Studio:**
  - Run reveals and focuses the results on stacked layouts and never scrolls side by side;
  - starting points.
- **Resilience:**
  - critical % beside each status;
  - combined-cost breakdown;
  - shared default.
- **Copilot engine:**
  - the four phrasings, both in the all-questions evidence sweep and as their own regressions;
  - measurement questions are still declined.
- **Analytics:** key findings, and folded detail closed by default.
- **Command Center and app tests:** updated for the shared default and for links that carry the scenario.

## Verification (run in this session)
- **Frontend:** `npx vitest run` passed 351 of 351 tests in 23 files. `tsc -b` is clean. `npm run lint` (oxlint) exits 0. `npm run build` succeeds; the chunk-size warning was there before (3D library).
- **Backend:** `uv run --frozen pytest` passed 187 tests.
- **Browser, axe-core (WCAG 2 A/AA):** zero violations on all six workspaces at 768 px, in both dark and light, with every disclosure opened.
- **Browser, 375 px (dark):** no horizontal overflow and no header overlaps on any workspace measured.
- **Browser, flows:**
  - the Studio Run reveal;
  - the remembered scenario after reload;
  - back and forward;
  - Copilot "right now" in the real UI.

**Not verified in the browser this pass:**
- axe at 375 px and 1440 px;
- light theme at 375 px;
- the Twin, Command Center and Analytics at 1440 px;
- a manual keyboard-only walk-through (keyboard behaviour is covered by unit tests only);
- downloading exports (the export code is unchanged and its unit tests pass).

## Remaining limitations
- Analytics is still long on phones: about 20 screens before the scenario bars were folded; not re-measured afterwards.
- The Studio still exposes all 40 inputs. Starting points and collapsing reduce what a first visit has to read, not the count.
- Chart hour cells (24 per day) stay small touch targets by design. The keyboard and table alternatives remain.
- P2 #20 and P3 #21–#24 are open.

## Scorecard
This is my judgement after this pass, on the audit's scale. It was not measured with users.

| Workspace | Clarity | Ease | Hierarchy | Interaction | Data | First-time user |
|---|---|---|---|---|---|---|
| Command Center | 8 | 7 | 7 | 8 | 8 | 7 |
| Digital Twin | 8 | 7 | 8 | 8 | 7 | 7 |
| Optimization Studio | 7 | 7 | 6 | 8 | 7 | 6 |
| Resilience Center | 7 | 7 | 7 | 8 | 8 | 7 |
| Analytics | 6 | 6 | 6 | 7 | 7 | 5 |
| Copilot | 8 | 7 | 7 | 7 | 8 | 7 |

None of these is a 10. The largest gaps are Analytics length on phones and the Studio's input count.
