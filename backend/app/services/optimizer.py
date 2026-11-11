"""Mixed-integer linear program (MILP) that schedules the battery, EV charging and - in
resilience mode - which load is served when supply is short.

Solved with ``scipy.optimize.milp`` (HiGHS). See ``backend/docs/OPTIMIZATION.md`` for the
full formulation. This module knows nothing about how scenarios are produced and makes no
decisions with an LLM: every number comes out of the solver.

Decision variables (T = 24 hours; all continuous >= 0 unless noted)
-------------------------------------------------------------------
    grid[t]       grid import (0 in outage hours)     kW   t = 0..T-1
    charge[t]     battery charging power (from bus)   kW
    discharge[t]  battery discharging power (to bus)  kW
    soc[t]        battery stored energy               kWh  t = 0..T  (soc[0] is fixed)
    ev[t]         EV charging power                   kW
    curtail[t]    available solar that is thrown away kW
    mode[t]       BINARY: 1 = battery may charge, 0 = battery may discharge
    peak          highest grid import                 kW
  resilience mode only (scenario.resilience.allow_load_shedding = true):
    u_crit[t]     critical demand NOT served          kW   (<= critical demand)
    u_flex[t]     flexible demand NOT served          kW   (<= flexible demand)
    ev_short      EV energy NOT delivered             kWh  (<= EV requirement)
    soc_short     end-of-day battery shortfall        kWh

Energy balance (every hour, kW):
    grid + (solar_available - curtail) + discharge
        = (critical - u_crit) + (flexible - u_flex) + ev + charge

Objective
---------
Load shedding disabled - one solve ("single_stage"), u_* and the shortfalls do not exist:
    min  sum_t (w_energy*tariff[t] + carbon_price*intensity[t]) * grid[t] * dt
         + w_demand * demand_charge * peak
         + wear/2 * sum_t (charge[t] + discharge[t]) * dt
         + eps * sum_t curtail[t] * dt                      (tiny tie-breaker)

Load shedding enabled - strict priority by lexicographic optimization ("lexicographic"):
    stage 1  min sum_t u_crit[t]*dt                           (critical load first)
    stage 2  min sum_t u_flex[t]*dt + ev_short                (then flexible load and EVs)
    stage 3  min soc_short                                    (then end-of-day battery)
    stage 4  min the economic objective above                 (then cost)
Each stage adds "previous stage objective <= its optimum + tolerance" as a constraint, so a
later stage can never trade away a higher priority. No penalty weight is needed.
"""

import time
from dataclasses import dataclass, field

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp

from app.models.optimization import OptimizationWeights, SolverOptions
from app.models.results import HourlySchedule, SolverStatus
from app.models.scenario import HORIZON_HOURS, TIME_STEP_HOURS, CampusScenario

# INR per kWh of curtailed solar. Far smaller than any real price; it only stops the
# solver from throwing solar away for free when the grid price/carbon is exactly zero.
# It is excluded from every reported metric (metrics are recomputed from the schedule).
CURTAILMENT_TIEBREAK_INR_PER_KWH = 1e-3

# Solver values below this magnitude are numerical noise and are snapped to zero.
_NOISE = 1e-7

# Slack allowed when a stage optimum is fixed for the next stage (kWh). It is ABSOLUTE on
# purpose: a relative slack (e.g. 1e-6 x 2000 kWh) lets the later cost stage leave a few Wh
# unserved to save money, which the validator detects as a priority violation. 1e-6 kWh is
# below the validator tolerance (1e-5) and above HiGHS' feasibility tolerance (1e-7).
PRIORITY_TOLERANCE_KWH = 1e-6


class VariableLayout:
    """Position of each variable group inside the single solver vector ``x``."""

    def __init__(self, hours: int = HORIZON_HOURS, resilience: bool = False):
        t = hours
        self.hours = t
        self.resilience = resilience
        self.grid = 0
        self.charge = t
        self.discharge = 2 * t
        self.soc = 3 * t  # t + 1 entries
        self.ev = 4 * t + 1
        self.curtail = 5 * t + 1
        self.mode = 6 * t + 1
        self.peak = 7 * t + 1
        size = 7 * t + 2
        self.crit_unserved = self.flex_unserved = self.ev_shortfall = self.soc_shortfall = None
        if resilience:
            self.crit_unserved = size
            self.flex_unserved = size + t
            self.ev_shortfall = size + 2 * t
            self.soc_shortfall = size + 2 * t + 1
            size += 2 * t + 2
        self.size = size

    def span(self, start: int, count: int | None = None) -> slice:
        return slice(start, start + (self.hours if count is None else count))


@dataclass
class OptimizerOutcome:
    status: SolverStatus
    message: str
    schedule: HourlySchedule | None
    objective_value: float | None
    mip_gap: float | None
    solve_time_seconds: float
    execution_time_seconds: float
    num_variables: int
    num_binary_variables: int
    num_constraints: int
    method: str = "single_stage"
    stages: list[dict] = field(default_factory=list)


@dataclass
class _Problem:
    c: np.ndarray
    lower: np.ndarray
    upper: np.ndarray
    integrality: np.ndarray
    matrix: np.ndarray
    row_lower: np.ndarray
    row_upper: np.ndarray
    layout: VariableLayout
    stage_objectives: list[tuple[str, np.ndarray]]


def build_problem(
    scenario: CampusScenario, weights: OptimizationWeights, terminal_soc_floor_kwh: float
) -> _Problem:
    """Translate the scenario into the matrices of the MILP.

    The matrix is built densely: it is about 120 x 220 numbers, so a sparse format would
    add complexity without a measurable benefit.
    """
    n_hours = HORIZON_HOURS
    dt = TIME_STEP_HOURS
    bat, ev, grid_spec = scenario.battery, scenario.ev, scenario.grid
    eta_c, eta_d = bat.charge_efficiency, bat.discharge_efficiency
    resilience = scenario.resilience.allow_load_shedding
    lay = VariableLayout(n_hours, resilience=resilience)

    tariff = np.asarray(scenario.tariff_inr_per_kwh, dtype=float)
    intensity = np.asarray(scenario.grid_carbon_kg_per_kwh, dtype=float)
    solar = np.asarray(scenario.available_solar_kw, dtype=float)
    demand = np.asarray(scenario.building_demand_kw, dtype=float)
    grid_up = np.asarray(grid_spec.availability, dtype=bool)
    floor = min(max(bat.min_soc_kwh, terminal_soc_floor_kwh), bat.max_soc_kwh)

    # ---- economic objective -------------------------------------------------------
    c = np.zeros(lay.size)
    c[lay.span(lay.grid)] = (
        weights.energy_cost_weight * tariff + weights.carbon_price_inr_per_kg * intensity
    ) * dt
    c[lay.span(lay.curtail)] = CURTAILMENT_TIEBREAK_INR_PER_KWH * dt
    c[lay.peak] = weights.demand_charge_weight * scenario.billing.demand_charge_inr_per_kw
    # Battery wear: half the per-kWh-cycled cost on charging, half on discharging.
    half_wear = 0.5 * bat.wear_cost_inr_per_kwh * dt
    c[lay.span(lay.charge)] += half_wear
    c[lay.span(lay.discharge)] += half_wear

    # ---- variable bounds ----------------------------------------------------------
    lower = np.zeros(lay.size)
    upper = np.full(lay.size, np.inf)
    # Grid outage: the upper bound is 0, so import is exactly zero in those hours.
    upper[lay.span(lay.grid)] = np.where(grid_up, grid_spec.max_import_kw, 0.0)
    upper[lay.span(lay.charge)] = bat.max_charge_kw
    upper[lay.span(lay.discharge)] = bat.max_discharge_kw

    soc_slice = lay.span(lay.soc, n_hours + 1)
    lower[soc_slice] = bat.min_soc_kwh
    upper[soc_slice] = bat.max_soc_kwh
    lower[lay.soc] = upper[lay.soc] = bat.initial_soc_kwh  # known starting state
    if not resilience:
        lower[lay.soc + n_hours] = floor  # hard end-of-day requirement (Phase 3.1)

    ev_upper = np.zeros(n_hours)
    ev_upper[ev.available_from_hour : ev.deadline_hour] = ev.max_charge_kw
    upper[lay.span(lay.ev)] = ev_upper
    upper[lay.span(lay.curtail)] = solar
    upper[lay.span(lay.mode)] = 1.0
    upper[lay.peak] = grid_spec.max_import_kw

    if resilience:
        upper[lay.span(lay.crit_unserved)] = scenario.critical_demand_kw
        upper[lay.span(lay.flex_unserved)] = scenario.flexible_demand_kw
        upper[lay.ev_shortfall] = ev.required_energy_kwh
        upper[lay.soc_shortfall] = floor - bat.min_soc_kwh

    integrality = np.zeros(lay.size)
    integrality[lay.span(lay.mode)] = 1  # the only integer (binary) variables

    # ---- linear constraints:  row_lower <= A x <= row_upper -----------------------
    n_rows = 5 * n_hours + 1 + (1 if resilience else 0)
    a = np.zeros((n_rows, lay.size))
    row_lower = np.zeros(n_rows)
    row_upper = np.zeros(n_rows)
    row = 0

    # (1) Energy balance each hour:
    #     grid + (solar - curtail) + discharge = (demand - u_crit - u_flex) + ev + charge
    for t in range(n_hours):
        a[row, lay.grid + t] = 1.0
        a[row, lay.curtail + t] = -1.0
        a[row, lay.discharge + t] = 1.0
        a[row, lay.ev + t] = -1.0
        a[row, lay.charge + t] = -1.0
        if resilience:
            a[row, lay.crit_unserved + t] = 1.0
            a[row, lay.flex_unserved + t] = 1.0
        row_lower[row] = row_upper[row] = demand[t] - solar[t]
        row += 1

    # (2) Battery state of charge:
    #     soc[t+1] = soc[t] + eta_c*charge[t]*dt - discharge[t]*dt/eta_d
    for t in range(n_hours):
        a[row, lay.soc + t + 1] = 1.0
        a[row, lay.soc + t] = -1.0
        a[row, lay.charge + t] = -eta_c * dt
        a[row, lay.discharge + t] = dt / eta_d
        row_lower[row] = row_upper[row] = 0.0
        row += 1

    # (3) No simultaneous charge/discharge (big-M with the binary mode variable):
    #     charge[t]    <= max_charge    * mode[t]
    #     discharge[t] <= max_discharge * (1 - mode[t])
    for t in range(n_hours):
        a[row, lay.charge + t] = 1.0
        a[row, lay.mode + t] = -bat.max_charge_kw
        row_lower[row], row_upper[row] = -np.inf, 0.0
        row += 1
    for t in range(n_hours):
        a[row, lay.discharge + t] = 1.0
        a[row, lay.mode + t] = bat.max_discharge_kw
        row_lower[row], row_upper[row] = -np.inf, bat.max_discharge_kw
        row += 1

    # (4) Peak demand:  grid[t] <= peak
    for t in range(n_hours):
        a[row, lay.grid + t] = 1.0
        a[row, lay.peak] = -1.0
        row_lower[row], row_upper[row] = -np.inf, 0.0
        row += 1

    # (5) EV energy inside the window (outside it, ev[t] = 0 through the bounds):
    #     sum_t ev[t]*dt (+ ev_short in resilience mode) = required
    a[row, lay.span(lay.ev)] = dt
    if resilience:
        a[row, lay.ev_shortfall] = 1.0
    row_lower[row] = row_upper[row] = ev.required_energy_kwh
    row += 1

    # (6) Resilience mode: soft end-of-day requirement  soc[T] + soc_short >= floor
    if resilience:
        a[row, lay.soc + n_hours] = 1.0
        a[row, lay.soc_shortfall] = 1.0
        row_lower[row], row_upper[row] = floor, np.inf
        row += 1

    stage_objectives: list[tuple[str, np.ndarray]] = []
    if resilience:
        crit = np.zeros(lay.size)
        crit[lay.span(lay.crit_unserved)] = dt
        non_crit = np.zeros(lay.size)
        non_crit[lay.span(lay.flex_unserved)] = dt
        non_crit[lay.ev_shortfall] = 1.0
        battery = np.zeros(lay.size)
        battery[lay.soc_shortfall] = 1.0
        stage_objectives = [
            ("critical_load", crit),
            ("non_critical_load", non_crit),
            ("end_of_day_battery", battery),
        ]
    stage_objectives.append(("economic", c))

    return _Problem(c, lower, upper, integrality, a, row_lower, row_upper, lay, stage_objectives)


def _status_from_result(res) -> SolverStatus:
    """Map scipy's status code to ours. Only status 0 *with* a solution counts as optimal.

    scipy.optimize.milp: 0 optimal, 1 iteration/time limit, 2 infeasible, 3 unbounded, 4 other.
    """
    if res.status == 0:
        return "optimal" if res.x is not None else "error"
    if res.status == 1:
        return "time_limit_feasible" if res.x is not None else "time_limit_no_solution"
    if res.status == 2:
        return "infeasible"
    if res.status == 3:
        return "unbounded"
    return "error"


def _extract_schedule(
    x: np.ndarray, scenario: CampusScenario, lay: VariableLayout, terminal_soc_floor_kwh: float
) -> HourlySchedule:
    """Turn the raw solver vector into a clean schedule.

    HiGHS answers are exact only up to its tolerances (~1e-6). To make the schedule
    exactly self-consistent we (a) snap noise below 1e-7 to zero, (b) clip to bounds,
    (c) enforce the binary mode, then (d) *recompute* the battery SOC, the grid import and
    the EV/battery shortfalls from the decision values using the same physics. Grid import
    in outage hours is set to exactly 0. Changes are numerical noise only;
    ``validate_schedule`` then re-checks every constraint independently.
    """
    n = HORIZON_HOURS
    dt = TIME_STEP_HOURS
    bat, ev = scenario.battery, scenario.ev
    solar = np.asarray(scenario.available_solar_kw, dtype=float)
    crit_demand = np.asarray(scenario.critical_demand_kw, dtype=float)
    flex_demand = np.asarray(scenario.flexible_demand_kw, dtype=float)
    grid_up = np.asarray(scenario.grid.availability, dtype=bool)

    def clean(group: int, upper: np.ndarray | float) -> np.ndarray:
        values = np.clip(x[lay.span(group)], 0.0, upper)
        values[values < _NOISE] = 0.0
        return values

    charge = clean(lay.charge, bat.max_charge_kw)
    discharge = clean(lay.discharge, bat.max_discharge_kw)
    ev_power = clean(lay.ev, ev.max_charge_kw)
    curtail = clean(lay.curtail, solar)
    if lay.resilience:
        u_crit = clean(lay.crit_unserved, crit_demand)
        u_flex = clean(lay.flex_unserved, flex_demand)
    else:
        u_crit = np.zeros(n)
        u_flex = np.zeros(n)

    charging_mode = x[lay.span(lay.mode)] > 0.5
    discharge = np.where(charging_mode, 0.0, discharge)
    charge = np.where(charging_mode, charge, 0.0)

    soc = np.empty(n)
    level = bat.initial_soc_kwh
    for t in range(n):
        level = level + bat.charge_efficiency * charge[t] * dt - discharge[t] * dt / bat.discharge_efficiency
        soc[t] = level

    # Grid import that exactly closes the energy balance.
    served = (crit_demand - u_crit) + (flex_demand - u_flex)
    needed = served + ev_power + charge - discharge - solar + curtail
    grid = np.where(grid_up, np.maximum(needed, 0.0), 0.0)
    # Surplus (needed < 0, only ~1e-7 noise) is absorbed as extra curtailment.
    surplus = np.maximum(-needed, 0.0)
    curtail = np.minimum(curtail + surplus, solar)
    if lay.resilience:
        # Outage hours with a tiny deficit: record it as unserved flexible, then critical, load.
        deficit = np.where(grid_up, 0.0, np.maximum(needed, 0.0))
        extra_flex = np.minimum(deficit, flex_demand - u_flex)
        u_flex = u_flex + extra_flex
        u_crit = np.minimum(u_crit + (deficit - extra_flex), crit_demand)

    ev_short = max(0.0, ev.required_energy_kwh - float(ev_power.sum() * dt))
    soc_short = max(0.0, terminal_soc_floor_kwh - soc[-1])

    return HourlySchedule(
        grid_import_kw=grid.tolist(),
        solar_used_kw=(solar - curtail).tolist(),
        solar_curtailed_kw=curtail.tolist(),
        battery_charge_kw=charge.tolist(),
        battery_discharge_kw=discharge.tolist(),
        battery_soc_kwh=soc.tolist(),
        ev_charge_kw=ev_power.tolist(),
        critical_served_kw=(crit_demand - u_crit).tolist(),
        flexible_served_kw=(flex_demand - u_flex).tolist(),
        critical_unserved_kw=u_crit.tolist(),
        flexible_unserved_kw=u_flex.tolist(),
        ev_unserved_kwh=ev_short if ev_short > _NOISE else 0.0,
        terminal_soc_shortfall_kwh=soc_short if soc_short > _NOISE else 0.0,
    )


def _run_milp(problem: _Problem, objective: np.ndarray, fixed: list, time_limit: float,
              mip_rel_gap: float):
    constraints = [LinearConstraint(problem.matrix, problem.row_lower, problem.row_upper)]
    for vector, upper_bound in fixed:
        constraints.append(LinearConstraint(vector.reshape(1, -1), -np.inf, upper_bound))
    return milp(
        c=objective,
        integrality=problem.integrality,
        bounds=Bounds(problem.lower, problem.upper),
        constraints=constraints,
        options={"time_limit": time_limit, "mip_rel_gap": mip_rel_gap, "disp": False},
    )


def optimize_schedule(
    scenario: CampusScenario,
    weights: OptimizationWeights,
    options: SolverOptions,
    terminal_soc_floor_kwh: float,
) -> OptimizerOutcome:
    """Build and solve the MILP (one stage, or four lexicographic stages in resilience mode).

    Never fabricates a schedule: on failure ``schedule`` is None. The overall status is
    'optimal' only if every stage was solved to proven optimality. The time limit applies to
    all stages together.
    """
    started = time.perf_counter()
    deadline = started + options.time_limit_seconds
    problem = build_problem(scenario, weights, terminal_soc_floor_kwh)
    n_binary = int(problem.integrality.sum())
    n_rows = problem.matrix.shape[0] + max(0, len(problem.stage_objectives) - 1)
    method = "lexicographic" if problem.layout.resilience else "single_stage"

    def outcome(status, message, x, gap, solve_seconds, stages):
        schedule = None
        objective = None
        if x is not None:
            schedule = _extract_schedule(x, scenario, problem.layout, terminal_soc_floor_kwh)
            objective = float(problem.c @ x)
        return OptimizerOutcome(
            status=status, message=message, schedule=schedule, objective_value=objective,
            mip_gap=gap, solve_time_seconds=solve_seconds,
            execution_time_seconds=time.perf_counter() - started,
            num_variables=problem.layout.size, num_binary_variables=n_binary,
            num_constraints=n_rows, method=method, stages=stages,
        )

    fixed: list[tuple[np.ndarray, float]] = []
    stages: list[dict] = []
    best_x = None
    overall: SolverStatus = "optimal"
    message = ""
    gap = None
    solve_seconds = 0.0

    for name, objective in problem.stage_objectives:
        remaining = deadline - time.perf_counter()
        if remaining <= 0:
            if best_x is None:
                return outcome("time_limit_no_solution", "Time limit reached before solving.",
                               None, None, solve_seconds, stages)
            overall = "time_limit_feasible"
            message = f"Time limit reached before stage '{name}'; earlier priorities are met."
            break

        stage_started = time.perf_counter()
        try:
            result = _run_milp(problem, objective, fixed, remaining, options.mip_rel_gap)
        except Exception as exc:  # malformed problem data or an internal solver failure
            solve_seconds += time.perf_counter() - stage_started
            return outcome("error", f"Solver failed: {type(exc).__name__}: {exc}",
                           None, None, solve_seconds, stages)
        stage_seconds = time.perf_counter() - stage_started
        solve_seconds += stage_seconds

        status = _status_from_result(result)
        stage_gap = getattr(result, "mip_gap", None)
        stage_value = float(objective @ result.x) if result.x is not None else None
        stages.append({"name": name, "status": status, "objective_value": stage_value,
                       "solve_time_ms": stage_seconds * 1000.0})
        message = str(result.message)
        gap = float(stage_gap) if stage_gap is not None else None

        if status not in ("optimal", "time_limit_feasible"):
            if status == "time_limit_no_solution" and best_x is not None:
                overall = "time_limit_feasible"
                message = f"Stage '{name}' found no solution in time; earlier priorities are met."
                break
            return outcome(status, message, None, gap, solve_seconds, stages)

        best_x = np.asarray(result.x, dtype=float)
        if status == "time_limit_feasible":
            overall = "time_limit_feasible"
        if name != "economic":
            fixed.append((objective, stage_value + PRIORITY_TOLERANCE_KWH))

    return outcome(overall, message, best_x, gap, solve_seconds, stages)
