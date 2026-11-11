"""Orchestration: baseline -> MILP -> validation -> metrics -> comparison."""

import logging

import numpy as np

from app.models.optimization import OptimizationRunRequest, OptimizationWeights
from app.models.results import Assumption, OptimizationRunResponse, SolverInfo
from app.models.scenario import TIME_STEP_HOURS, CampusScenario
from app.services.baseline import simulate_baseline
from app.services.errors import (
    InfeasibleScenarioError,
    ScheduleValidationError,
    SolverFailureError,
)
from app.services.metrics import (
    compare_metrics,
    compute_metrics,
    worsened_metric_warnings,
)
from app.services.optimizer import OptimizerOutcome, optimize_schedule
from app.services.scenario_generator import build_default_scenario
from app.services.validation import validate_schedule

logger = logging.getLogger(__name__)


def diagnose_infeasibility(scenario: CampusScenario) -> list[str]:
    """Cheap, human-readable hints about *why* a scenario may have no feasible schedule.

    These are necessary-condition checks only; the solver's verdict is authoritative.
    """
    hints = []
    dt = TIME_STEP_HOURS
    demand = np.asarray(scenario.building_demand_kw)
    solar = np.asarray(scenario.solar_generation_kw)
    best_case_discharge = scenario.battery.max_discharge_kw
    shortfall = demand - solar - best_case_discharge - scenario.grid.max_import_kw
    for hour in np.flatnonzero(shortfall > 1e-9):
        hints.append(
            f"Hour {hour}: building demand ({demand[hour]:g} kW) minus solar "
            f"({solar[hour]:g} kW) exceeds the grid import limit "
            f"({scenario.grid.max_import_kw:g} kW) even with full battery discharge "
            f"({best_case_discharge:g} kW)."
        )
    ev = scenario.ev
    hints.append(
        f"EV requirement: {ev.required_energy_kwh:g} kWh must be delivered in hours "
        f"{ev.available_from_hour}-{ev.deadline_hour - 1} "
        f"(up to {ev.window_hours * ev.max_charge_kw * dt:g} kWh at {ev.max_charge_kw:g} kW); "
        "it adds to the load in those hours."
    )
    hints.append(
        "Try raising grid.max_import_kw, lowering the EV energy requirement or building "
        "demand, or disabling battery.end_of_day_soc_at_least_initial."
    )
    return hints


def build_assumptions(
    scenario: CampusScenario, weights: OptimizationWeights, default_scenario: bool
) -> list[Assumption]:
    """Every modelling input that is an assumption rather than a verified fact."""
    return [
        Assumption(
            name="demand_charge_inr_per_kw",
            value=scenario.billing.demand_charge_inr_per_kw,
            unit="INR per kW of the day's peak grid import (daily-equivalent)",
            kind="billing_assumption",
            description=(
                "Simulation assumption, not a real utility tariff. Real Indian tariffs usually "
                "bill demand monthly, often per kVA. Included in the bill of both schedules."
            ),
        ),
        Assumption(
            name="battery_wear_cost_inr_per_kwh",
            value=scenario.battery.wear_cost_inr_per_kwh,
            unit="INR per kWh cycled (half per kWh charged, half per kWh discharged)",
            kind="cost_assumption",
            description=(
                "Simulation assumption, NOT a verified market price. Applied to both schedules "
                "and to the optimizer objective; reported in total_operating_cost, not in the bill."
            ),
        ),
        Assumption(
            name="carbon_price_inr_per_kg",
            value=weights.carbon_price_inr_per_kg,
            unit="INR per kg CO2e",
            kind="objective_only",
            description="Steers the optimizer toward lower-carbon hours. Never billed.",
        ),
        Assumption(
            name="scenario_data",
            value=None,
            unit="-",
            kind="scenario_data",
            description=(
                "Default synthetic, deterministic scenario: the solar, demand, tariff and carbon "
                "profiles are illustrative, not measurements."
                if default_scenario
                else "User-provided scenario; its data are not verified by GridWise."
            )
            + " Carbon uses hourly average grid intensity; marginal emission factors are not "
            "modelled.",
        ),
    ]


def _solver_info(outcome: OptimizerOutcome, floor_kwh: float) -> SolverInfo:
    return SolverInfo(
        status=outcome.status,
        proven_optimal=outcome.status == "optimal" and outcome.schedule is not None,
        message=outcome.message,
        objective_value=outcome.objective_value,
        mip_gap=outcome.mip_gap,
        solve_time_ms=outcome.solve_time_seconds * 1000.0,
        num_variables=outcome.num_variables,
        num_binary_variables=outcome.num_binary_variables,
        num_constraints=outcome.num_constraints,
        terminal_soc_floor_kwh=floor_kwh,
    )


def run_optimization(request: OptimizationRunRequest | None = None) -> OptimizationRunResponse:
    """Run baseline and optimization for one scenario and compare them.

    Raises:
        InfeasibleScenarioError: no schedule satisfies the constraints.
        SolverFailureError: the solver ended without a usable solution.
        ScheduleValidationError: the optimizer's schedule failed independent validation.
    """
    request = request or OptimizationRunRequest()
    default_scenario = request.scenario is None
    scenario = request.scenario or build_default_scenario()
    weights = request.weights
    battery = scenario.battery
    warnings: list[str] = []
    base_floor = (
        battery.initial_soc_kwh if battery.end_of_day_soc_at_least_initial else battery.min_soc_kwh
    )

    # 1. Baseline (fixed rules), checked against the same rules as the optimizer.
    baseline_schedule = simulate_baseline(scenario, request.baseline_policy)
    baseline_violations = validate_schedule(
        scenario, baseline_schedule, terminal_soc_floor_kwh=base_floor
    )
    for problem in baseline_violations:
        warnings.append(f"Baseline schedule: {problem}.")
    if baseline_violations:
        warnings.append(
            "The baseline breaks at least one constraint, so the improvement figures compare "
            "against an infeasible reference and should not be presented as savings."
        )
    baseline_metrics = compute_metrics(scenario, baseline_schedule, weights)

    # 2. Terminal state-of-charge requirement. The optimizer must finish the day at
    #    least as charged as the baseline did (and as it started, when required), so it
    #    cannot "win" by emptying the battery.
    if battery.end_of_day_soc_at_least_initial:
        floor = max(base_floor, baseline_metrics.battery_final_soc_kwh)
    else:
        floor = base_floor

    # 3. Solve the MILP.
    outcome = optimize_schedule(scenario, weights, request.solver, floor)
    total_seconds = outcome.execution_time_seconds
    if outcome.status == "infeasible" and floor > base_floor + 1e-9:
        warnings.append(
            f"No schedule could end the day with {floor:.1f} kWh (the baseline's final charge); "
            f"the end-of-day requirement was relaxed to {base_floor:.1f} kWh."
        )
        floor = base_floor
        outcome = optimize_schedule(scenario, weights, request.solver, floor)
        total_seconds += outcome.execution_time_seconds

    if outcome.status == "infeasible":
        raise InfeasibleScenarioError(
            "The scenario is infeasible: no schedule satisfies all physical constraints.",
            solver_message=outcome.message,
            diagnostics=diagnose_infeasibility(scenario),
        )
    if outcome.schedule is None:
        raise SolverFailureError(outcome.status, outcome.message)
    if outcome.status == "time_limit_feasible":
        gap = f"{outcome.mip_gap:.3g}" if outcome.mip_gap is not None else "unknown"
        warnings.append(
            "The solver hit its time limit: the schedule is feasible and validated but NOT "
            f"proven optimal (relative gap {gap})."
        )

    # 4. Independent validation of the optimized schedule. A failure is a bug: never hide it.
    violations = validate_schedule(scenario, outcome.schedule, terminal_soc_floor_kwh=floor)
    if violations:
        logger.error("Optimized schedule failed validation: %s", violations)
        raise ScheduleValidationError(violations)

    # 5. Metrics and honest comparison.
    optimized_metrics = compute_metrics(scenario, outcome.schedule, weights)
    improvement = compare_metrics(baseline_metrics, optimized_metrics)
    warnings.extend(worsened_metric_warnings(improvement))

    return OptimizationRunResponse(
        scenario_name=scenario.name,
        weights=weights,
        baseline_schedule=baseline_schedule,
        optimized_schedule=outcome.schedule,
        baseline_metrics=baseline_metrics,
        optimized_metrics=optimized_metrics,
        improvement=improvement,
        baseline_feasible=not baseline_violations,
        baseline_violations=baseline_violations,
        solver=_solver_info(outcome, floor),
        execution_time_ms=total_seconds * 1000.0,
        assumptions=build_assumptions(scenario, weights, default_scenario),
        warnings=warnings,
    )
