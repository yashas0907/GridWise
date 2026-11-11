# GridWise optimization engine

This document explains, in plain language, how the optimizer works, what it can and
cannot do, and how to read its output. All data are **simulated and illustrative**:
GridWise does not control real equipment and uses no real-time integrations.

Code map (`backend/app/`):

| Part | File |
|---|---|
| Input/output data models | `models/scenario.py`, `models/optimization.py`, `models/results.py` |
| Synthetic scenario data (no optimization logic) | `services/scenario_generator.py` |
| Baseline strategy | `services/baseline.py` |
| The MILP | `services/optimizer.py` |
| Independent physics check of any schedule | `services/validation.py` |
| Metrics (bill, wear, energy, carbon) and comparison | `services/metrics.py` |
| Resilience presets A-E (data only) | `services/scenario_presets.py` |
| Orchestration | `services/optimization_service.py` |
| HTTP endpoints | `routers/energy.py`, `routers/optimization.py` |

No LLM is involved in any decision. Every number in a schedule comes from either the
rule-based baseline or the HiGHS solver.

## 1. Time and units

The model covers one day in **24 one-hour steps**. Index `t = 0` is 00:00-01:00 and
`t = 23` is 23:00-24:00. A list of 24 numbers always means "one value per hour".

| Quantity | Unit |
|---|---|
| Power (demand, solar, grid, battery, EV) | kW |
| Energy (battery charge level, totals) | kWh |
| Electricity price | INR per kWh |
| Cost, penalties, objective | INR |
| Grid carbon intensity | kg CO2e per kWh |
| Carbon emissions | kg CO2e |
| Carbon price (objective-only assumption, never billed) | INR per kg CO2e |
| Demand charge (billing assumption, `scenario.billing`) | INR per kW of daily peak |
| Battery wear cost (cost assumption, `scenario.battery`) | INR per kWh cycled |
| Equivalent full cycles | cycles (dimensionless) |

Because a step is one hour, `P kW` for one step is `P kWh` of energy. The code still
multiplies by the step length `dt = 1 h` so units stay explicit.

## 2. Decision variables

For every hour `t` (the optimizer chooses all of these):

| Variable | Meaning | Unit | Range |
|---|---|---|---|
| `grid[t]` | power imported from the grid | kW | 0 to grid import limit |
| `charge[t]` | power taken from the campus bus to charge the battery | kW | 0 to max charge power |
| `discharge[t]` | power the battery delivers to the campus bus | kW | 0 to max discharge power |
| `soc[t]` | energy stored in the battery (`t = 0..24`; `soc[0]` is the known start) | kWh | min SOC to max SOC |
| `ev[t]` | EV fleet charging power | kW | 0 to EV max power inside the EV window, otherwise 0 |
| `curtail[t]` | solar power deliberately wasted | kW | 0 to available solar |
| `mode[t]` | **binary**: 1 = battery may charge, 0 = battery may discharge | - | {0, 1} |
| `peak` | highest hourly grid import of the day | kW | 0 to grid limit |
| `u_crit[t]` | critical demand **not** served (resilience mode only) | kW | 0 to critical demand |
| `u_flex[t]` | flexible demand **not** served (resilience mode only) | kW | 0 to flexible demand |
| `ev_short` | EV energy **not** delivered by the deadline (resilience mode only) | kWh | 0 to EV requirement |
| `soc_short` | end-of-day battery shortfall (resilience mode only) | kWh | 0 to floor - min SOC |

That is 170 variables, 24 of them binary (220 in resilience mode; still 24 binary). Because some variables must be whole
numbers (0 or 1) the problem is a **mixed-integer linear program (MILP)**.

## 3. Bill, battery wear and objective

GridWise keeps three things strictly apart:

1. **The bill**: what the utility would charge. It uses only the scenario's tariff and billing
   settings.
2. **Battery wear**: a real operating cost of using the battery, but not part of the bill.
3. **The objective**: what the optimizer minimizes. Weights live only here.

**Optimization weights never change a reported cost.** A weight changes what the optimizer
*prefers*, not how the bill is calculated. This is enforced by tests.

### 3.1 The bill (scenario settings)

```
energy charge  = sum_t( tariff_inr_per_kwh[t] * grid[t] * dt )                      [INR]
demand charge  = billing.demand_charge_inr_per_kw * peak                            [INR]
total billed   = energy charge + demand charge                                     [INR]
```

`billing.demand_charge_inr_per_kw` defaults to **15 INR per kW of the day's peak**. This is a
**simulation assumption**, a "daily-equivalent" demand charge, not a real utility tariff.
Real Indian tariffs usually bill demand **monthly**, often per kVA and with minimum-billing
rules. Shaving one day's peak is only worth money if every day's peak is shaved.

### 3.2 Battery wear (scenario setting)

`battery.wear_cost_inr_per_kwh` defaults to **3 INR per kWh cycled**. This is a **simulation
assumption, NOT a verified market price**. The convention:

```
wear cost = wear_cost_inr_per_kwh / 2 * (kWh charged + kWh discharged)               [INR]
```

- Half the rate is applied to every kWh drawn from the campus bus while charging, and half to
  every kWh delivered to the bus while discharging. A full cycle of 1 kWh in and 1 kWh out
  therefore costs exactly the rate (3 INR). No kWh is counted twice.
- It is applied **identically to the baseline and the optimized schedule**.
- It is part of the objective, because the optimizer should not wear the battery for gains
  smaller than the wear. It is reported as `battery_wear_cost_inr` and in
  `total_operating_cost_inr`, but **not** in the bill.
- Set it to 0 to model a battery whose wear you want to ignore.

### 3.3 The objective (request weights)

```
minimize   energy_cost_weight   * energy charge                                    (1)
         + demand_charge_weight * demand charge                                    (2)
         + carbon_price_inr_per_kg * sum_t( intensity[t] * grid[t] * dt )          (3)
         + wear cost                                                               (4)
         + 0.001 * sum_t( curtail[t] * dt )                                        (5) tie-breaker
```

| Weight (`weights.*`) | Default | Unit | Meaning |
|---|---|---|---|
| `energy_cost_weight` | 1.0 | dimensionless | how much the optimizer cares about the energy charge |
| `demand_charge_weight` | 1.0 | dimensionless | how much it cares about the demand charge |
| `carbon_price_inr_per_kg` | 2.0 | INR per kg CO2e | **objective-only assumption**: a shadow price that steers toward cleaner hours; never billed |

With the default weights (1, 1) the objective is exactly *bill + wear + carbon penalty*.
Wear is unweighted because it is a cost the campus actually incurs.

Term (5) is a tiny tie-breaker (0.001 INR per wasted kWh). Without it, in an hour where grid
power is free the solver could throw solar away for no reason. It is excluded from every
reported metric, because metrics are always recomputed from the schedule.

**Removed field.** `weights.peak_demand_charge_inr_per_kw` (Phase 3) mixed the demand-charge
*price* with its *weight*. Sending it now returns HTTP 422 with a message pointing to
`scenario.billing.demand_charge_inr_per_kw` and `weights.demand_charge_weight`.

### 3.4 When does the battery cycle?

For a lossless battery, buying a kWh at price `p_low` and using it at `p_high` pays off only
if `p_high - p_low > wear`. With efficiencies `eta_c` and `eta_d`, one kWh bought returns
`eta_c * eta_d` kWh, so it pays off only if

```
eta_c * eta_d * p_high - p_low  >  wear/2 * (1 + eta_c * eta_d)
```

Example (tested): 95 % / 95 % efficiency, prices 8 and 10 INR/kWh. The margin is
0.9025 x 10 - 8 = 1.025 INR, so arbitrage stops above a wear of 2 x 1.025 / 1.9025 =
1.08 INR/kWh. The default 3 INR wear removes all thin price arbitrage. The battery is then
used mainly where it saves more than 3 INR per kWh cycled, which in the default scenario
means peak shaving.

## 4. Constraints

For every hour `t = 0..23`:

1. **Energy balance** (what comes in equals what goes out; only *served* load is supplied):
   `grid[t] + (solar_available[t] - curtail[t]) + discharge[t] = (critical[t] - u_crit[t]) + (flexible[t] - u_flex[t]) + ev[t] + charge[t]`
   with `solar_available[t] = solar_forecast[t] x solar_multiplier[t]`. When load shedding is
   disabled `u_crit = u_flex = 0`, which is exactly the Phase 3.1 balance
   `grid + solar used + discharge = demand + ev + charge`.
2. **Battery state of charge** (with efficiencies `eta_c`, `eta_d`):
   `soc[t+1] = soc[t] + eta_c * charge[t] * dt - discharge[t] * dt / eta_d`
   Charging stores only `eta_c` of the energy; releasing 1 kWh to the bus drains
   `1 / eta_d` kWh from storage. This is what stops physically impossible "free energy".
3. **Battery capacity**: `min_soc <= soc[t] <= max_soc`, which is a fraction of the nameplate capacity.
4. **Battery power limits**: `charge[t] <= max_charge`, `discharge[t] <= max_discharge`.
5. **No simultaneous charging and discharging** (the binary `mode[t]`):
   `charge[t] <= max_charge * mode[t]` and `discharge[t] <= max_discharge * (1 - mode[t])`.
   If `mode = 1` the second line forces `discharge = 0`; if `mode = 0` the first forces `charge = 0`.
6. **EV power limit**: `0 <= ev[t] <= ev_max_power` for hours inside the EV window, and exactly 0 outside it.
7. **EV energy by the deadline**: `sum_t ev[t] * dt = required_energy`. Together with 6, all
   required energy is delivered inside the window, i.e. by the end of the hour before the deadline.
8. **Grid import limit**: `0 <= grid[t] <= max_import`.
9. **Peak definition**: `grid[t] <= peak` for every hour, so `peak` is at least the highest import;
   the objective pushes it down to exactly the highest import.
10. **Start and end of the day**: `soc[0]` equals the initial charge. If the scenario sets
    `end_of_day_soc_at_least_initial` (default true), `soc[24] >= floor`. See "Fair comparison" below.

**Grid outage**: in an hour with `grid.availability[t] = false` the upper bound of
`grid[t]` is 0, so grid import is exactly 0 kW. The schedule extraction also sets it to the
literal value 0.0, and the validator checks `grid == 0` with no tolerance.

There is **no grid export** (no net metering). Surplus solar that cannot be used or stored
is curtailed.

## 5. Baseline strategy

The baseline is a fixed, deterministic operating rulebook (no lookahead, no optimization):

- **EV fleet**: "plug in and charge". Full power from the arrival hour (08:00) until the
  required 240 kWh are delivered (hours 8-11).
- **Battery**, hour by hour:
  1. if solar exceeds the load, store the surplus (up to power and capacity limits);
  2. else, during the off-peak window (default hours 0-5) charge from the grid at full power
     until full, never above the grid import limit;
  3. else, during the evening peak window (default hours 18-21) discharge to cover the load,
     down to the end-of-day reserve (the initial charge).
- Everything else comes from the grid.

This is a sensible, commonly used "time-of-use" rule set, not a strawman: it already
captures most of the cheap-night / expensive-evening arbitrage. The windows are configurable
via `baseline_policy`.

The baseline obeys the same physics (efficiencies, limits) and pays the same wear cost
as the optimizer. It is *not forced* to respect the grid import limit; if its fixed rules
exceed it, the response sets `baseline_feasible: false`, lists `baseline_violations` and adds
a warning.

## 6. Optimization algorithm

1. Build the matrices of the MILP from the scenario (`build_problem`).
2. Call `scipy.optimize.milp`, which runs the **HiGHS** solver. HiGHS solves the problem with
   *branch and bound*: it solves the relaxed problem (binaries allowed to be fractional), then
   branches on fractional binaries until it can prove no better integer solution exists.
3. Clean the answer (`_extract_schedule`): solver values below 1e-7 are snapped to zero,
   values are clipped to their bounds, the binary mode is enforced, and the battery SOC and
   grid import are recomputed from the decision values with the same equations. These
   changes are numerical noise only (about 1e-6 kW).
4. **Validate independently** (`validate_schedule`): every constraint above is re-checked
   directly on the schedule numbers. A failure raises an error (HTTP 500); it is never hidden.
5. Compute metrics for the baseline and the optimized schedule with the same code.

If anything fails, no schedule is invented: the API returns an error instead.

### Fair comparison: end-of-day battery charge

If the optimizer could simply drain the battery, it would look cheaper without being
better. So it must finish the day with at least as much stored energy as it started with
**and** at least as much as the baseline finished with (`terminal_soc_floor_kwh` in the
response). In the default scenario both end at 400 kWh. If that floor were unreachable the
requirement falls back to the initial charge and the response says so in `warnings`.

## 7. Solver status

`solver.status` and `solver.proven_optimal` in the response:

| Status | `proven_optimal` | Meaning | HTTP |
|---|---|---|---|
| `optimal` | true | HiGHS proved this is the best schedule (within `mip_rel_gap`, default 1e-6) | 200 |
| `time_limit_feasible` | **false** | time limit hit; the schedule is feasible and independently validated but **not proven optimal** (warning added, gap reported) | 200 |
| `infeasible` | - | no schedule can satisfy all constraints | 422, `code: optimization_infeasible`, diagnostics |
| `time_limit_no_solution`, `unbounded`, `error` | - | the solver ended without a usable schedule | 500, `code: solver_failure`, `solver_status` |

- `optimal` is reported only when scipy returns status 0 **and** a solution vector. Status 0
  without a vector is treated as `error`.
- Any exception raised inside the solver call becomes status `error`; no schedule is invented.
- `solver.time_limit_seconds` defaults to **10 s and cannot exceed 10 s**. The default
  scenario solves in about 20 ms on the development machine.
- These non-optimal paths cannot be triggered naturally on a problem this small, so the tests
  (`tests/test_solver_safety.py`) replace the solver call with stand-ins for each status.

In resilience mode (`solver.method = "lexicographic"`) four MILPs are solved in sequence
(see section 10.4). Each one is listed in `solver.priority_stages` with its own status,
optimum and solve time. The overall status is `optimal`, and `proven_optimal` is true, only if
**every** stage was proven optimal. The 10-second limit covers all stages together. If time runs
out after an earlier stage, that stage's schedule is returned as `time_limit_feasible`: higher
priorities are met, but cost is not optimized.

Other fields: `solve_time_ms`, `num_variables`, `num_binary_variables`, `num_constraints`,
`terminal_soc_floor_kwh`; the top-level `execution_time_ms` covers model build + solve +
cleanup. Invalid input (wrong list length, negative values, NaN, contradictory battery or EV
settings, unknown or removed fields) is rejected with HTTP 422 and a `loc`/`msg` per problem.

## 8. Metrics

Computed from the hourly schedules with the same code for baseline and optimized.

**Energy**

| Field | Definition | Unit |
|---|---|---|
| `total_grid_import_kwh` | sum of grid import | kWh |
| `total_solar_generation_kwh` | sum of available solar | kWh |
| `solar_utilized_kwh` / `solar_curtailed_kwh` | solar used on site / thrown away | kWh |
| `renewable_self_consumption_ratio` | solar utilized / solar generated (null with no solar) | 0-1 |
| `solar_share_of_consumption` | solar utilized / (grid import + solar utilized): the share of all electricity the campus took in that came from its own solar. The denominator includes battery losses, so heavier cycling lowers it slightly. | 0-1 |
| `peak_grid_demand_kw` | highest hourly grid import | kW |

**Bill** (scenario tariff and billing settings only)

| Field | Definition | Unit |
|---|---|---|
| `energy_cost_inr` | sum of tariff x grid import | INR |
| `demand_charge_inr` | `billing.demand_charge_inr_per_kw` x peak | INR |
| `total_billed_cost_inr` | energy cost + demand charge | INR |
| `total_electricity_cost_inr` | same value as `total_billed_cost_inr`, kept for API compatibility | INR |

**Battery**

| Field | Definition | Unit |
|---|---|---|
| `battery_charged_kwh` / `battery_discharged_kwh` | energy into / out of the battery, at the campus bus | kWh |
| `battery_wear_cost_inr` | wear rate / 2 x (charged + discharged) | INR |
| `battery_equivalent_full_cycles` | (charged + discharged) / (2 x nameplate capacity) | cycles |
| `battery_initial_soc_kwh` / `battery_final_soc_kwh` | stored energy at the start of hour 0 / end of hour 23 | kWh |
| `total_operating_cost_inr` | total billed cost + battery wear cost | INR |

**Carbon and objective**

| Field | Definition | Unit |
|---|---|---|
| `carbon_emissions_kg` | sum of intensity x grid import (average intensity) | kg CO2e |
| `carbon_penalty_inr` | carbon price x emissions; objective-only, never billed | INR |
| `objective_value_inr` | the weighted objective of section 3.3 without the tie-breaker | INR |
| `ev_energy_delivered_kwh` | sum of EV charging | kWh |

Weights affect only `carbon_penalty_inr` and `objective_value_inr`.

**Response-level fields**
- `baseline_feasible` / `baseline_violations`: the baseline is checked against the same
  physical rules and the same end-of-day battery requirement as the optimizer. If it fails,
  the improvement figures compare against an infeasible reference, and a warning says they
  should not be presented as savings.
- `assumptions`: every non-verified input with its value, unit and kind
  (`billing_assumption`, `cost_assumption`, `objective_only`, `scenario_data`), so the frontend
  can label it.

**Comparisons.** Each entry in `improvement` reports `baseline`, `optimized`, `absolute_change`
(optimized - baseline), `improvement_percent` and a `verdict` (`improved`, `worsened`,
`unchanged`). `improvement_percent` is **positive when the optimized schedule is better and
negative when it is worse**, for both "lower is better" metrics (costs, carbon, peak, grid
import, wear) and "higher is better" metrics (solar used, self-consumption, solar share). It is
`null` when the baseline value is zero. Every metric that gets worse produces a plain-language
entry in `warnings`.

## 9. Example result (default scenario, measured)

Solver: HiGHS, status `optimal`, `proven_optimal` true, gap 0, 170 variables (24 binary),
121 constraints, about 17-22 ms per run on the development machine. Wear = 3 INR/kWh,
demand charge = 15 INR/kW, carbon price = 2 INR/kg (all assumptions). `baseline_feasible` is true.

| Metric | Baseline | Optimized | Change |
|---|---:|---:|---:|
| Peak grid demand (kW) | 467.8 | 352.9 | -24.6 % |
| Demand charge (INR) | 7,016.9 | 5,293.9 | -24.6 % |
| Energy cost (INR) | 56,162.4 | 56,002.3 | -0.3 % |
| Total billed cost (INR) | 63,179.3 | 61,296.2 | -3.0 % |
| Battery wear cost (INR) | 1,081.4 | 1,583.3 | **+46.4 % (worse)** |
| Total operating cost (INR) | 64,260.7 | 62,879.5 | -2.1 % |
| Carbon emissions (kg CO2e) | 5,161.7 | 5,169.1 | **+0.1 % (worse)** |
| Grid import (kWh) | 7,117.4 | 7,134.6 | **+0.2 % (worse)** |
| Battery equivalent full cycles | 0.45 | 0.66 | - |
| Solar share of consumption | 0.301 | 0.300 | -0.2 % (worse) |

**Effect of the 3 INR wear assumption** (same scenario, optimized schedule):

| | wear 0 | wear 3 |
|---|---:|---:|
| Peak grid demand (kW) | 376.5 | 352.9 |
| Battery charged (kWh) | 794.2 | 554.8 |
| Equivalent full cycles | 0.94 | 0.66 |
| Energy cost (INR) | 55,604.0 | 56,002.3 |
| Total billed cost (INR) | 61,251.5 | 61,296.2 |
| Total operating cost (INR) | 61,251.5 | 62,879.5 |
| Carbon (kg CO2e) | 5,153.1 | 5,169.1 |

Reading it honestly:
- With wear priced in, the optimizer stops thin price arbitrage, cycles 30 % less, and uses
  the battery for **peak shaving**. The peak falls further than without wear.
- **About 91 % of the bill saving (1,723 of 1,883 INR) comes from the assumed demand charge.**
  The energy-only saving is 0.3 %.
- Carbon is now very slightly worse than the baseline. The carbon price of 2 INR/kg is too
  small to outweigh peak shaving, and battery losses add grid energy. Do not claim a carbon
  reduction for this scenario.
- All solar is used in both schedules (self-consumption 100 %) because demand always
  exceeds solar output.

## 10. Resilience engine (Phase 3.2)

The question it answers: *what happens to the campus when the grid fails, solar output drops
and the battery is not enough, and how should the scarce energy be used?* Everything below is
the same MILP, extended. It is not a heuristic, and no outcome is hard-coded.

### 10.1 Inputs

| Input | Where | Default | Meaning |
|---|---|---|---|
| Grid availability | `grid.availability` (24 booleans) | all true | false = outage: grid import exactly 0 |
| Solar multiplier | `solar_multiplier` (24 values in [0, 1]) | all 1.0 | available solar = forecast x multiplier |
| Load shedding | `resilience.allow_load_shedding` | false | false: every kWh must be served (Phase 3.1 rules); true: unserved energy allowed, minimized in priority order |
| Critical share | `resilience.critical_load_fraction` | 0.35 | **assumption**: share of building demand that is critical, every hour |
| Critical penalty | `resilience.unserved_critical_penalty_inr_per_kwh` | 200 | **assumption, not a market price**: value of 1 kWh of critical load not served (reporting only) |
| Flexible penalty | `resilience.unserved_flexible_penalty_inr_per_kwh` | 20 | **assumption**: value of 1 kWh of flexible load or EV energy not served (reporting only) |

`critical[t] = fraction x demand[t]` and `flexible[t] = demand[t] - critical[t]`, so the two always
add up exactly to the building demand. All lists are validated for length (24) and range. The
critical penalty must be at least the flexible penalty.

### 10.2 Two modes

- **Load shedding disabled** (default). Demand, the EV requirement and the end-of-day battery
  requirement are hard constraints. The model, its size (170 variables, 121 constraints) and its
  results are identical to Phase 3.1. An outage that cannot be covered by solar and the battery
  makes the scenario **infeasible** (HTTP 422, `resilience_status: "infeasible"`), with
  diagnostics that suggest enabling load shedding.
- **Load shedding enabled** (resilience mode; all presets). The variables `u_crit`, `u_flex`,
  `ev_short` and `soc_short` exist, and the four-stage priority optimization of 10.4 is used. The
  model is then always feasible: in the worst case nothing is served, and that is reported.

### 10.3 EV and end-of-day battery under outages

Keeping the EV deadline and the end-of-day battery requirement as hard constraints during an
outage would be dangerous: the only way to satisfy them could be to **shed critical load**
(charge the EVs, or refill the battery, instead of keeping the labs running). In resilience mode
both therefore become explicit, reported shortfalls with lower priority than building load:

```
sum_t ev[t] * dt + ev_short = required EV energy        (ev_short is reported as ev_unserved_kwh)
soc[24] + soc_short >= end-of-day floor                 (soc_short is reported as terminal_soc_shortfall_kwh)
```

Nothing is relaxed silently. Each shortfall is minimized at its own priority level, appears in
the schedule, is checked by the validator, and produces a warning.

### 10.4 Priority: lexicographic optimization

Priority order: **critical building load > flexible building load and EV charging > end-of-day
battery > cost**. It is enforced by solving four MILPs in sequence, each keeping the previous
optima fixed:

```
stage 1  U1 = min  sum_t u_crit[t]*dt
stage 2  U2 = min  sum_t u_flex[t]*dt + ev_short          s.t. sum u_crit*dt <= U1 + 1e-6
stage 3  U3 = min  soc_short                              s.t. ... <= U1, ... <= U2 (+1e-6 each)
stage 4       min  economic objective of section 3.3      s.t. all three fixed
```

Why this is exact. Suppose the final schedule left critical load unserved while some energy
could have served it. For example, the same hour serves flexible load or EV charging, curtails
solar or leaves grid capacity unused, or battery energy went to flexible load earlier.
Re-directing that energy gives a feasible schedule with *less* critical unserved energy, which
contradicts stage 1. No penalty weight has to be "big enough", so there is no numerical
instability.

**Tolerance.** The fixed optima get an *absolute* slack of 1e-6 kWh. A relative slack was tried
first. The validator caught the economic stage exploiting it: it left about 0.002 kWh of flexible
load unserved to save money. Absolute slack removes that loophole.

**Cost.** Four solves take about 47-63 ms in-process on the development machine (about 18 ms
for the single stage) and about 117-139 ms of server-reported time in a live uvicorn run. The
API stays synchronous.

**Interpretation of the priority.** Stage 2 minimizes *total* non-critical energy unserved.
Flexible load and EV energy have equal weight, and loads are shed only when physically
necessary, never to save money (no economic demand response).

### 10.5 Baseline in an outage (backup mode)

The rule-based baseline has **no foresight**. In normal hours it follows the Phase 3.1 rules. In
an outage hour it acts like a typical backup controller: it uses solar plus the battery (down to
the minimum state of charge, within the power limit) and serves critical load, then flexible
load, then EV charging. Its EV charger resumes after an outage until the requirement is met or
the deadline passes. The optimizer, by contrast, knows the outage hours in advance (labelled as
the `perfect_foresight` assumption). It can pre-charge and *save* battery energy for critical
load later in the outage.

### 10.6 Validation

On top of the Phase 3.1 checks, `validate_schedule` independently verifies:
- grid import == 0 in every outage hour (exact)
- solar used + curtailed = forecast x multiplier
- served + unserved = demand, for critical and flexible load
- the energy balance with served loads only
- no unserved energy, EV shortfall or end-of-day shortfall when load shedding is disabled
- that the EV shortfall and end-of-day shortfall are reported exactly (neither hidden nor inflated)
- **priority rules**: in an hour where critical load is short, there is no flexible load served,
  no EV charging, no curtailed solar, no unused grid capacity, and no battery charging (with
  losses). Where flexible load is short there is no curtailed solar and no unused grid capacity.
  If the EV requirement is unmet, there is no unused grid capacity in its window.

The priority rules are necessary conditions. A violation proves the schedule is mis-prioritized.
They are applied to the baseline as well.

### 10.7 Resilience metrics and status

`resilience.scenario` (identical for both schedules):
- `outage_hours`, `grid_available_hours`, `outage_hour_indices`
- `solar_generation_forecast_kwh` and `solar_generation_available_kwh` (forecast x multiplier)
- `critical_demand_kwh`, `flexible_demand_kwh`, `ev_required_energy_kwh`
- `total_load_kwh` (critical + flexible + EV requirement)

`resilience.baseline` / `resilience.optimized`, measured from the schedule only:

| Field | Definition | Unit / denominator |
|---|---|---|
| `unserved_critical_energy_kwh` | sum of `u_crit` | kWh |
| `unserved_flexible_energy_kwh` | sum of `u_flex` | kWh |
| `ev_unserved_energy_kwh` | EV requirement - delivered | kWh |
| `critical_load_served_percentage` | 100 x served critical / critical demand | % of critical demand (null if none) |
| `flexible_load_served_percentage` | 100 x served flexible / flexible demand | % of flexible demand |
| `total_load_served_percentage` | 100 x (served building load + delivered EV) / total load | % of `total_load_kwh` |
| `critical_load_reliability` | hours with critical load fully served / hours with critical demand | 0-1 (null if none) |
| `critical_loss_of_load_hours` | hours with any critical load unserved | hours |
| `battery_energy_delivered_kwh` | battery discharge at the bus, whole day | kWh |
| `battery_energy_delivered_during_outages_kwh` / `solar_energy_used_during_outages_kwh` | same, outage hours only | kWh |
| `battery_final_soc_kwh`, `terminal_soc_shortfall_kwh` | state of charge at 24:00, shortfall vs requirement | kWh |
| `unserved_energy_penalty_inr` | critical penalty x critical unserved + flexible penalty x (flexible + EV unserved) | INR, **assumption-based**, never billed |

`resilience_status` comes from the **measured service**, never from the solver status:

| Status | Meaning |
|---|---|
| `fully_served` | all critical and flexible demand and the EV requirement served |
| `critical_load_protected` | all critical demand served; some flexible load or EV energy is not |
| `critical_load_at_risk` | some critical demand is not served |
| `infeasible` | load shedding disabled and no valid schedule exists (HTTP 422 only) |

Unserved amounts below 1e-4 kWh count as zero for the status. `critical_load_reliability`
depends on how the unserved energy is spread over hours. Stage 1 minimizes energy, not hours,
so among equally good schedules the hour count is whatever the solver returns.

### 10.8 Presets (deterministic, synthetic)

All are derived from the default campus day, run in resilience mode, and go through the same
optimization and validation. Nothing about their results is encoded.

| Preset (`preset` id) | Change from the default day |
|---|---|
| A `normal_day` | none |
| B `evening_grid_failure` | grid outage 18:00-21:00 (hours 18-20) |
| C `extended_grid_failure` | grid outage 14:00-22:00 (hours 14-21, 8 h) |
| D `solar_disruption` | solar multiplier 0.7 in hours 10-15 |
| E `combined_extreme_stress` | outage 10:00-18:00 (hours 10-17) + solar 0.6 all day + battery 400 kWh / 100 kW |

**Measured results** (live API run, HiGHS `optimal` and `proven_optimal` for every preset,
validation passed):

| Preset | Schedule | Status | Critical served | Total served | Unserved critical / flexible / EV (kWh) | Battery in outage (kWh) | Final SOC (kWh) |
|---|---|---|---:|---:|---|---:|---:|
| A | baseline | fully_served | 100 % | 100 % | 0 / 0 / 0 | 0 | 400.0 |
| A | optimized | fully_served | 100 % | 100 % | 0 / 0 / 0 | 0 | 400.0 |
| B | baseline | critical_load_protected | 100 % | 92.71 % | 0 / 740.0 / 0 | 600.0 | 128.4 |
| B | optimized | critical_load_protected | 100 % | 92.71 % | 0 / 740.0 / 0 | 600.0 | 400.0 |
| C | baseline | critical_load_at_risk | 80.42 % | 73.90 % | 678.8 / 1,969.1 / 0 | 646.0 | 80.0 |
| C | optimized | critical_load_at_risk | **96.29 %** | 73.90 % | **128.7** / 2,519.2 / 0 | 646.0 | 400.0 |
| D | baseline | fully_served | 100 % | 100 % | 0 / 0 / 0 | 0 | 400.0 |
| D | optimized | fully_served | 100 % | 100 % | 0 / 0 / 0 | 0 | 400.0 |
| E | baseline | critical_load_at_risk | 89.43 % | 67.39 % | 366.3 / 2,821.6 / 120.0 | 323.0 | 40.0 |
| E | optimized | critical_load_at_risk | **98.22 %** | 67.39 % | **61.8** / 3,126.1 / 120.0 | 323.0 | 200.0 |

How to read these honestly:
- **A** reproduces the Phase 3.1 optimum exactly (objective 73,217.59 INR), so resilience mode
  does not change a normal day.
- **B**: both schedules are limited by the battery's 200 kW power rating, so they shed the same
  flexible load. The optimizer's only gain is refilling the battery afterwards. Its bill is
  higher because of that, and a warning explains why.
- **C and E**: total energy served is identical. Both schedules use all the solar and battery
  energy they physically can. The optimizer **re-allocates** it, cutting critical unserved energy
  by 81 % (C) and 83 % (E), and serving less flexible load instead.
- **E**: 61.8 kWh of critical load is unserved, which **equals the physical lower bound**
  (61.83 kWh). In hours 16-17 the critical deficit exceeds solar plus the 100 kW battery power
  limit, so no schedule can do better. The 120 kWh EV shortfall is also physical: the outage
  starts at 10:00, leaving only 2 charging hours (2 x 60 kWh). It is equal in both schedules.
- **D**: 20 % less solar energy (3,064 to 2,437 kWh available) is covered by the grid; all load
  is served.

### 10.9 API

```
GET  /api/energy/presets                 list of presets A-E
GET  /api/energy/presets/{preset_id}     full scenario of a preset (404 if unknown)
POST /api/optimization/run               {"preset": "extended_grid_failure"}
POST /api/optimization/run               {"scenario": {..., "grid": {"availability": [...]},
                                           "solar_multiplier": [...],
                                           "resilience": {"allow_load_shedding": true}}}
```

`scenario` and `preset` cannot be combined (422). New response fields: `scenario` (the exact
input), `resilience` (10.7), `validation` (`optimized_schedule_valid`, `baseline_valid`,
`baseline_violations`, `tolerance`, `checks`), `solver.method` and `solver.priority_stages`.
New comparisons in `improvement`: `unserved_critical_energy_kwh`,
`unserved_flexible_energy_kwh`, `ev_unserved_energy_kwh`, `unserved_energy_penalty_inr`.
Schedules gain `critical_served_kw`, `flexible_served_kw`, `critical_unserved_kw`,
`flexible_unserved_kw`, `ev_unserved_kwh` and `terminal_soc_shortfall_kwh`.

## 11. Known limitations

- **Simulated data.** Solar, demand, tariff and carbon curves are synthetic. The demand charge,
  battery wear cost and carbon price are assumptions (listed in the response's `assumptions`).
- **Savings depend mostly on the demand-charge assumption.** See section 9.
- **No forecasting uncertainty.** The optimizer sees the whole day in advance (perfect
  foresight). Its flat, at-the-peak grid profile is fragile: in the Phase 3 audit (wear 0),
  a 20 % solar shortfall cut the peak reduction from 19.5 % to 4.7 %. This has not been
  re-measured with wear 3.
- **Wear is linear in throughput.** Real degradation also depends on depth of discharge,
  temperature, C-rate and calendar ageing.
- **Resilience: perfect foresight of the disruption.** The optimizer knows the outage hours
  and the solar reduction in advance (like a planned outage or a storm warning). An unplanned
  outage would make its advantage over the reactive baseline smaller.
- **Resilience: one critical share for every hour.** Real critical load is a list of specific
  circuits with their own profiles. There is no load priority within a tier and no
  minimum-run-time for loads.
- **Resilience: shedding is never economic.** Load is curtailed only when physically
  necessary; demand response for money is not modelled.
- **Resilience: hourly resolution.** Sub-hour events (switching transients, battery inrush,
  generator start-up) are not modelled, and there is no diesel generator or islanding control
  logic. Nothing here controls real equipment.
- **Fixed 24 x 1 h horizon, single day.** No overnight EV windows crossing midnight, no
  carry-over between days, no 15-minute resolution.
- **Single aggregated EV fleet and single battery**, 100 % charger efficiency, no vehicle-level
  constraints, no vehicle-to-grid.
- **No grid export or net metering.** Surplus solar is curtailed.
- **Demand charge is a daily-equivalent of the peak**, not a real monthly billing rule.
- **Only electricity is modelled**: no thermal loads, HVAC dynamics, or building load flexibility yet.
- **Baseline is one specific rulebook.** Savings are relative to it, so a different baseline
  gives different percentages.
- **Cost is linear.** Real tariffs can have slabs, power-factor terms and taxes.
- Nothing here controls real equipment.
