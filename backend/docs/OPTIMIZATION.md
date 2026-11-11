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
| Metrics and comparison | `services/metrics.py` |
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
| Carbon price (modelling assumption) | INR per kg CO2e |
| Demand charge (modelling assumption) | INR per kW of daily peak |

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

That is 170 variables, 24 of them binary. Because some variables must be whole
numbers (0 or 1) the problem is a **mixed-integer linear program (MILP)**.

## 3. Objective

Minimize the total weighted "cost" of the day, in INR:

```
minimize   w_cost   * sum_t( tariff[t]    * grid[t] * dt )     (1) electricity purchase
         + c_carbon * sum_t( intensity[t] * grid[t] * dt )     (2) carbon penalty
         + c_peak   * peak                                      (3) peak-demand penalty
         + 0.001    * sum_t( curtail[t] * dt )                  (4) tie-breaker, see below
```

The weights are configurable per request (`weights` in the request body):

| Weight | Field | Default | Meaning |
|---|---|---|---|
| `w_cost` | `energy_cost_weight` | 1.0 | multiplier on purchase cost (dimensionless) |
| `c_carbon` | `carbon_price_inr_per_kg` | 2.0 | INR charged per kg CO2e |
| `c_peak` | `peak_demand_charge_inr_per_kw` | 15.0 | INR charged per kW of the day's highest import |

The defaults are **illustrative assumptions, not a real utility tariff or a market
carbon price**. Change them to explore trade-offs (for example, a very high
`carbon_price_inr_per_kg` produces a cleanest-hours schedule).

Term (4) is a tiny tie-breaker (0.001 INR per wasted kWh). Without it, in an hour where
grid power is free the solver could throw solar away for no reason. It is excluded from
every reported metric: metrics are always recomputed from the schedule.

## 4. Constraints

For every hour `t = 0..23`:

1. **Energy balance** (what comes in equals what goes out):
   `grid[t] + (solar[t] - curtail[t]) + discharge[t] = demand[t] + ev[t] + charge[t]`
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

The baseline obeys the same physics (efficiencies, limits) as the optimizer. It is
*not forced* to respect the grid import limit; if its fixed rules exceed it, the response
carries a warning.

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

`solver.status` in the response:

| Status | Meaning | HTTP |
|---|---|---|
| `optimal` | proven best schedule (`mip_gap` about 0) | 200 |
| `time_limit_feasible` | time limit hit; a valid schedule exists but may not be optimal (warning added, gap reported) | 200 |
| `infeasible` | no schedule can satisfy all constraints (for example, grid limit lower than the demand) | 422 with `code: optimization_infeasible` and diagnostics |
| `time_limit_no_solution`, `unbounded`, `error` | solver ended without a schedule | 500 with `code: solver_failure` |

Other fields: `solve_time_ms`, `num_variables`, `num_binary_variables`, `num_constraints`,
`terminal_soc_floor_kwh`; the top-level `execution_time_ms` covers model build + solve +
cleanup. Invalid input (wrong list length, negative values, NaN, contradictory battery or EV
settings, unknown fields) is rejected with HTTP 422 and a `loc`/`msg` for each problem.

## 8. Metrics

Computed from the hourly schedules, identically for baseline and optimized:

- total grid import (kWh), total solar generation (kWh), solar utilized (kWh), solar curtailed (kWh)
- renewable self-consumption ratio = solar utilized / solar generated (null when there is no solar)
- energy cost = sum(tariff x grid) (INR); demand charge = `c_peak` x peak (INR);
  total electricity cost = energy cost + demand charge (INR)
- carbon emissions = sum(intensity x grid) (kg CO2e); carbon penalty = `c_carbon` x emissions (INR)
- peak grid demand (kW)
- battery charged / discharged (kWh) and initial / final state of charge (kWh)
- EV energy delivered (kWh)
- objective value = `w_cost` x energy cost + demand charge + carbon penalty (INR)

Every comparison reports `baseline`, `optimized`, `absolute_change` (optimized - baseline),
`improvement_percent` and a `verdict` (`improved`, `worsened`, `unchanged`).
`improvement_percent` is **positive when the optimized schedule is better and negative when it
is worse**, for both "lower is better" metrics (cost, carbon, peak, grid import) and "higher
is better" metrics (solar used, self-consumption). It is `null` when the baseline value is
zero (a percentage of zero is undefined). Every metric that gets worse produces a plain-language
entry in `warnings`.

## 9. Example result (default scenario, measured)

Solver: HiGHS, status `optimal`, 170 variables (24 binary), 121 constraints, about 25-55 ms.

| Metric | Baseline | Optimized | Change |
|---|---:|---:|---:|
| Peak grid demand (kW) | 467.8 | 376.5 | -19.5 % |
| Demand charge (INR) | 7,016.9 | 5,647.5 | -19.5 % |
| Energy cost (INR) | 56,162.4 | 55,604.0 | -1.0 % |
| Total electricity cost (INR) | 63,179.3 | 61,251.5 | -3.1 % |
| Carbon emissions (kg CO2e) | 5,161.7 | 5,153.1 | -0.2 % |
| Weighted objective (INR) | 73,502.6 | 71,557.8 | -2.6 % |
| Grid import (kWh) | 7,117.4 | 7,157.9 | **+0.6 % (worse)** |

Reading it honestly: the main gain is peak shaving. Grid import is slightly *higher*
because the optimizer cycles the battery much more (794 kWh charged vs 379 kWh for the
baseline), and each cycle loses energy to efficiency. In this scenario campus demand always
exceeds solar output, so all solar is already used in both schedules (self-consumption is 100 %
either way).

## 10. Known limitations

- **Simulated data.** Solar, demand, tariff and carbon curves are synthetic. The carbon price
  and demand charge are assumptions.
- **No forecasting uncertainty.** The optimizer sees the whole day in advance (perfect
  foresight). Real operation would use forecasts and re-optimize; savings would be smaller.
- **No battery degradation cost.** Extra cycling is free in the objective, which is why the
  optimized schedule cycles the battery about twice as much as the baseline. A wear cost per kWh
  of throughput should be added before presenting battery savings as realistic.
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
