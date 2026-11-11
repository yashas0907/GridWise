"""Mixed-integer linear program (MILP) that schedules the battery and EV charging.

Solved with ``scipy.optimize.milp`` (HiGHS). See ``backend/docs/OPTIMIZATION.md`` for
the full formulation. This module knows nothing about how scenarios are produced and
makes no decisions with an LLM: every number comes out of the solver.

Decision variables (T = 24 hours; all continuous >= 0 unless noted)
-------------------------------------------------------------------
    grid[t]       grid import                         kW   t = 0..T-1
    charge[t]     battery charging power (from bus)   kW
    discharge[t]  battery discharging power (to bus)  kW
    soc[t]        battery stored energy               kWh  t = 0..T  (soc[0] is fixed)
    ev[t]         EV charging power                   kW
    curtail[t]    solar power that is thrown away     kW
    mode[t]       BINARY: 1 = battery may charge, 0 = battery may discharge
    peak          highest grid import                 kW

Objective (INR)
---------------
    min  sum_t (w_energy*tariff[t] + carbon_price*intensity[t]) * grid[t] * dt
         + w_demand * demand_charge * peak
         + wear/2 * sum_t (charge[t] + discharge[t]) * dt   (battery wear, unweighted)
         + eps * sum_t curtail[t] * dt                       (tiny tie-breaker, see below)

``tariff`` and ``demand_charge`` are the scenario's billing settings; the weights only
scale them inside the objective, so they never change the reported bill.

Constraints: energy balance, battery dynamics with efficiencies, SOC limits,
charge/discharge power limits, no simultaneous charge+discharge (via ``mode``),
EV energy delivered inside its window, grid import limit, peak >= grid[t].
"""

import time
from dataclasses import dataclass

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


class VariableLayout:
    """Position of each variable group inside the single solver vector ``x``."""

    def __init__(self, hours: int = HORIZON_HOURS):
        t = hours
        self.hours = t
        self.grid = 0
        self.charge = t
        self.discharge = 2 * t
        self.soc = 3 * t  # t + 1 entries
        self.ev = 4 * t + 1
        self.curtail = 5 * t + 1
        self.mode = 6 * t + 1
        self.peak = 7 * t + 1
        self.size = 7 * t + 2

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


def build_problem(
    scenario: CampusScenario, weights: OptimizationWeights, terminal_soc_floor_kwh: float
) -> _Problem:
    """Translate the scenario into the matrices of the MILP."""
    n_hours = HORIZON_HOURS
    dt = TIME_STEP_HOURS
    bat, ev, grid_spec = scenario.battery, scenario.ev, scenario.grid
    eta_c, eta_d = bat.charge_efficiency, bat.discharge_efficiency
    lay = VariableLayout(n_hours)

    tariff = np.asarray(scenario.tariff_inr_per_kwh, dtype=float)
    intensity = np.asarray(scenario.grid_carbon_kg_per_kwh, dtype=float)
    solar = np.asarray(scenario.solar_generation_kw, dtype=float)
    demand = np.asarray(scenario.building_demand_kw, dtype=float)

    # ---- objective --------------------------------------------------------------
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

    # ---- variable bounds --------------------------------------------------------
    lower = np.zeros(lay.size)
    upper = np.full(lay.size, np.inf)
    upper[lay.span(lay.grid)] = grid_spec.max_import_kw
    upper[lay.span(lay.charge)] = bat.max_charge_kw
    upper[lay.span(lay.discharge)] = bat.max_discharge_kw

    soc_slice = lay.span(lay.soc, n_hours + 1)
    lower[soc_slice] = bat.min_soc_kwh
    upper[soc_slice] = bat.max_soc_kwh
    lower[lay.soc] = upper[lay.soc] = bat.initial_soc_kwh  # known starting state
    lower[lay.soc + n_hours] = min(max(bat.min_soc_kwh, terminal_soc_floor_kwh), bat.max_soc_kwh)

    ev_upper = np.zeros(n_hours)
    ev_upper[ev.available_from_hour : ev.deadline_hour] = ev.max_charge_kw
    upper[lay.span(lay.ev)] = ev_upper
    upper[lay.span(lay.curtail)] = solar
    upper[lay.span(lay.mode)] = 1.0
    upper[lay.peak] = grid_spec.max_import_kw

    integrality = np.zeros(lay.size)
    integrality[lay.span(lay.mode)] = 1  # the only integer (binary) variables

    # ---- linear constraints:  row_lower <= A x <= row_upper ---------------------
    n_rows = 5 * n_hours + 1
    a = np.zeros((n_rows, lay.size))
    row_lower = np.zeros(n_rows)
    row_upper = np.zeros(n_rows)
    row = 0

    # (1) Energy balance each hour:
    #     grid + (solar - curtail) + discharge = demand + ev + charge
    for t in range(n_hours):
        a[row, lay.grid + t] = 1.0
        a[row, lay.curtail + t] = -1.0
        a[row, lay.discharge + t] = 1.0
        a[row, lay.ev + t] = -1.0
        a[row, lay.charge + t] = -1.0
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

    # (5) EV needs exactly its required energy inside the window (outside it, ev[t] = 0
    #     through the variable bounds above):  sum_t ev[t]*dt = required
    a[row, lay.span(lay.ev)] = dt
    row_lower[row] = row_upper[row] = ev.required_energy_kwh
    row += 1

    return _Problem(c, lower, upper, integrality, a, row_lower, row_upper, lay)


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
    x: np.ndarray, scenario: CampusScenario, lay: VariableLayout
) -> HourlySchedule:
    """Turn the raw solver vector into a clean schedule.

    HiGHS answers are exact only up to its tolerances (~1e-6). To make the schedule
    exactly self-consistent we (a) snap noise below 1e-7 to zero, (b) clip to bounds,
    (c) enforce the binary mode, then (d) *recompute* the battery SOC and the grid
    import from the decision values using the same physics. Changes are numerical
    noise only; ``validate_schedule`` then re-checks every constraint independently.
    """
    n = HORIZON_HOURS
    dt = TIME_STEP_HOURS
    bat = scenario.battery
    solar = np.asarray(scenario.solar_generation_kw, dtype=float)
    demand = np.asarray(scenario.building_demand_kw, dtype=float)

    def clean(group: int, upper: np.ndarray | float) -> np.ndarray:
        values = np.clip(x[lay.span(group)], 0.0, upper)
        values[values < _NOISE] = 0.0
        return values

    charge = clean(lay.charge, bat.max_charge_kw)
    discharge = clean(lay.discharge, bat.max_discharge_kw)
    ev_power = clean(lay.ev, scenario.ev.max_charge_kw)
    curtail = clean(lay.curtail, solar)

    charging_mode = x[lay.span(lay.mode)] > 0.5
    discharge = np.where(charging_mode, 0.0, discharge)
    charge = np.where(charging_mode, charge, 0.0)

    soc = np.empty(n)
    level = bat.initial_soc_kwh
    for t in range(n):
        level = level + bat.charge_efficiency * charge[t] * dt - discharge[t] * dt / bat.discharge_efficiency
        soc[t] = level

    # Grid import that exactly closes the energy balance.
    grid = demand + ev_power + charge - discharge - solar + curtail
    negative = grid < 0.0  # only possible through ~1e-7 noise; absorb it as extra curtailment
    curtail = np.where(negative, np.minimum(curtail - grid, solar), curtail)
    grid = np.where(negative, 0.0, grid)

    return HourlySchedule(
        grid_import_kw=grid.tolist(),
        solar_used_kw=(solar - curtail).tolist(),
        solar_curtailed_kw=curtail.tolist(),
        battery_charge_kw=charge.tolist(),
        battery_discharge_kw=discharge.tolist(),
        battery_soc_kwh=soc.tolist(),
        ev_charge_kw=ev_power.tolist(),
    )


def optimize_schedule(
    scenario: CampusScenario,
    weights: OptimizationWeights,
    options: SolverOptions,
    terminal_soc_floor_kwh: float,
) -> OptimizerOutcome:
    """Build and solve the MILP. Never fabricates a schedule: on failure ``schedule`` is None."""
    started = time.perf_counter()
    problem = build_problem(scenario, weights, terminal_soc_floor_kwh)
    n_binary = int(problem.integrality.sum())
    n_rows = problem.matrix.shape[0]

    solve_started = time.perf_counter()
    try:
        result = milp(
            c=problem.c,
            integrality=problem.integrality,
            bounds=Bounds(problem.lower, problem.upper),
            constraints=LinearConstraint(problem.matrix, problem.row_lower, problem.row_upper),
            options={
                "time_limit": options.time_limit_seconds,
                "mip_rel_gap": options.mip_rel_gap,
                "disp": False,
            },
        )
    except Exception as exc:  # malformed problem data or an internal solver failure
        now = time.perf_counter()
        return OptimizerOutcome(
            "error", f"Solver failed: {type(exc).__name__}: {exc}", None, None, None,
            now - solve_started, now - started, problem.layout.size, n_binary, n_rows,
        )
    solve_seconds = time.perf_counter() - solve_started

    status = _status_from_result(result)
    schedule = None
    if result.x is not None and status in ("optimal", "time_limit_feasible"):
        schedule = _extract_schedule(np.asarray(result.x, dtype=float), scenario, problem.layout)

    mip_gap = getattr(result, "mip_gap", None)
    return OptimizerOutcome(
        status=status,
        message=str(result.message),
        schedule=schedule,
        objective_value=float(result.fun) if schedule is not None and result.fun is not None else None,
        mip_gap=float(mip_gap) if mip_gap is not None else None,
        solve_time_seconds=solve_seconds,
        execution_time_seconds=time.perf_counter() - started,
        num_variables=problem.layout.size,
        num_binary_variables=n_binary,
        num_constraints=n_rows,
    )
