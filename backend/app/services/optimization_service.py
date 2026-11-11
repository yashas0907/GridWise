"""Orchestration: baseline -> MILP -> validation -> metrics -> comparison."""

import logging

import numpy as np

from app.models.optimization import OptimizationRunRequest, OptimizationWeights
from app.models.results import (
    Assumption,
    OptimizationRunResponse,
    PriorityStage,
    ResilienceReport,
    SolverInfo,
    ValidationReport,
)
from app.models.scenario import TIME_STEP_HOURS, CampusScenario
from app.services.baseline import baseline_terminal_floor_kwh, simulate_baseline
from app.services.errors import (
    InfeasibleScenarioError,
    ScheduleValidationError,
    SolverFailureError,
)
from app.services.metrics import (
    SERVICE_TOLERANCE_KWH,
    compare_metrics,
    compute_metrics,
    compute_resilience_metrics,
    summarize_resilience_scenario,
    worsened_metric_warnings,
)
from app.services.optimizer import OptimizerOutcome, optimize_schedule
from app.services.scenario_generator import build_default_scenario
from app.services.scenario_presets import build_preset
from app.services.validation import CHECKS, DEFAULT_TOLERANCE, validate_schedule

logger = logging.getLogger(__name__)


def diagnose_infeasibility(scenario: CampusScenario) -> list[str]:
    """Cheap, human-readable hints about *why* a scenario may have no feasible schedule.

    These are necessary-condition checks only; the solver's verdict is authoritative.
    """
    hints = []
    dt = TIME_STEP_HOURS
    demand = np.asarray(scenario.building_demand_kw)
    solar = np.asarray(scenario.available_solar_kw)
    grid_up = np.asarray(scenario.grid.availability, dtype=bool)
    best_case_discharge = scenario.battery.max_discharge_kw
    grid_limit = np.where(grid_up, scenario.grid.max_import_kw, 0.0)
    shortfall = demand - solar - best_case_discharge - grid_limit
    for hour in np.flatnonzero(shortfall > 1e-9):
        if grid_up[hour]:
            hints.append(
                f"Hour {hour}: building demand ({demand[hour]:g} kW) minus solar "
                f"({solar[hour]:g} kW) exceeds the grid import limit "
                f"({scenario.grid.max_import_kw:g} kW) even with full battery discharge "
                f"({best_case_discharge:g} kW)."
            )
        else:
            hints.append(
                f"Hour {hour}: grid outage. Building demand ({demand[hour]:g} kW) minus "
                f"available solar ({solar[hour]:g} kW) exceeds full battery discharge "
                f"({best_case_discharge:g} kW)."
            )
    if not scenario.resilience.allow_load_shedding and scenario.grid.outage_hours:
        hints.append(
            "Load shedding is disabled, so every kWh of demand must be served even during the "
            "grid outage. Set scenario.resilience.allow_load_shedding = true to compute how much "
            "load would be left unserved (critical load first) instead of failing."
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


_SOURCE_TEXT = {
    "default": (
        "Default synthetic, deterministic scenario: the solar, demand, tariff and carbon "
        "profiles are illustrative, not measurements."
    ),
    "preset": (
        "Deterministic synthetic resilience preset derived from the default scenario: the "
        "outage, solar reduction and battery limits are illustrative, not measurements."
    ),
    "user": "User-provided scenario; its data are not verified by GridWise.",
}


def build_assumptions(
    scenario: CampusScenario, weights: OptimizationWeights, source: str
) -> list[Assumption]:
    """Every modelling input that is an assumption rather than a verified fact."""
    res = scenario.resilience
    items = [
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
            description=_SOURCE_TEXT[source]
            + " Carbon uses hourly average grid intensity; marginal emission factors are not "
            "modelled.",
        ),
        Assumption(
            name="critical_load_fraction",
            value=res.critical_load_fraction,
            unit="share of building demand (0-1), every hour",
            kind="resilience_assumption",
            description="Simulation assumption: how much of the campus demand is critical.",
        ),
    ]
    if res.allow_load_shedding:
        items += [
            Assumption(
                name="unserved_critical_penalty_inr_per_kwh",
                value=res.unserved_critical_penalty_inr_per_kwh,
                unit="INR per kWh of critical load not served",
                kind="resilience_assumption",
                description=(
                    "Simulation assumption, not a market price. Used only to value unserved "
                    "energy in unserved_energy_penalty_inr; load priority is set by "
                    "lexicographic optimization, not by this number."
                ),
            ),
            Assumption(
                name="unserved_flexible_penalty_inr_per_kwh",
                value=res.unserved_flexible_penalty_inr_per_kwh,
                unit="INR per kWh of flexible load or EV energy not served",
                kind="resilience_assumption",
                description="Simulation assumption, not a market price (reporting only).",
            ),
            Assumption(
                name="perfect_foresight",
                value=None,
                unit="-",
                kind="resilience_assumption",
                description=(
                    "The optimizer knows the whole day in advance, including the outage hours "
                    "and the solar reduction (e.g. a planned outage or a storm warning). The "
                    "baseline has no foresight and only reacts once the grid is down."
                ),
            ),
        ]
    return items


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
        method=outcome.method,
        priority_stages=[PriorityStage(**stage) for stage in outcome.stages],
    )


def run_optimization(request: OptimizationRunRequest | None = None) -> OptimizationRunResponse:
    """Run baseline and optimization for one scenario and compare them.

    Raises:
        InfeasibleScenarioError: no schedule satisfies the constraints.
        SolverFailureError: the solver ended without a usable solution.
        ScheduleValidationError: the optimizer's schedule failed independent validation.
    """
    request = request or OptimizationRunRequest()
    if request.scenario is not None:
        source, scenario = "user", request.scenario
    elif request.preset is not None:
        source, scenario = "preset", build_preset(request.preset)
    else:
        source, scenario = "default", build_default_scenario()
    weights = request.weights
    battery = scenario.battery
    warnings: list[str] = []
    base_floor = baseline_terminal_floor_kwh(scenario)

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
    baseline_resilience = compute_resilience_metrics(scenario, baseline_schedule)
    optimized_resilience = compute_resilience_metrics(scenario, outcome.schedule)
    improvement = compare_metrics(
        baseline_metrics, optimized_metrics, baseline_resilience, optimized_resilience
    )
    warnings.extend(resilience_warnings(baseline_resilience, optimized_resilience, floor))
    warnings.extend(worsened_metric_warnings(improvement))

    return OptimizationRunResponse(
        scenario_name=scenario.name,
        scenario=scenario,
        weights=weights,
        baseline_schedule=baseline_schedule,
        optimized_schedule=outcome.schedule,
        baseline_metrics=baseline_metrics,
        optimized_metrics=optimized_metrics,
        improvement=improvement,
        baseline_feasible=not baseline_violations,
        baseline_violations=baseline_violations,
        resilience=ResilienceReport(
            scenario=summarize_resilience_scenario(scenario),
            baseline=baseline_resilience,
            optimized=optimized_resilience,
        ),
        validation=ValidationReport(
            optimized_schedule_valid=True,  # otherwise ScheduleValidationError was raised above
            baseline_valid=not baseline_violations,
            baseline_violations=baseline_violations,
            tolerance=DEFAULT_TOLERANCE,
            checks=CHECKS,
        ),
        solver=_solver_info(outcome, floor),
        execution_time_ms=total_seconds * 1000.0,
        assumptions=build_assumptions(scenario, weights, source),
        warnings=warnings,
    )


def resilience_warnings(baseline, optimized, floor_kwh: float) -> list[str]:
    """Plain-language warnings about unserved energy (measured, never inferred from the solver)."""
    tol = SERVICE_TOLERANCE_KWH
    out = []
    if optimized.unserved_critical_energy_kwh > tol:
        out.append(
            f"CRITICAL LOAD AT RISK: {optimized.unserved_critical_energy_kwh:.1f} kWh of critical "
            f"demand cannot be served in the optimized schedule "
            f"({optimized.critical_loss_of_load_hours} hours affected). This is the minimum "
            "possible for this scenario."
        )
    if optimized.unserved_flexible_energy_kwh > tol:
        out.append(
            f"{optimized.unserved_flexible_energy_kwh:.1f} kWh of flexible demand is curtailed "
            "in the optimized schedule."
        )
    if optimized.ev_unserved_energy_kwh > tol:
        out.append(
            f"EV requirement not met: {optimized.ev_unserved_energy_kwh:.1f} kWh will not be "
            "delivered by the deadline in the optimized schedule."
        )
    if optimized.terminal_soc_shortfall_kwh > tol:
        out.append(
            f"The battery ends the day {optimized.terminal_soc_shortfall_kwh:.1f} kWh below the "
            f"end-of-day requirement ({floor_kwh:.1f} kWh) because that energy was needed to "
            "serve load. Cost comparisons with the baseline are not like for like."
        )
    if baseline.terminal_soc_shortfall_kwh > tol:
        out.append(
            f"The baseline ends the day {baseline.terminal_soc_shortfall_kwh:.1f} kWh below its "
            "end-of-day battery requirement: it used stored energy without replacing it, so its "
            "bill looks lower than a like-for-like comparison would show."
        )
    served_gap = baseline.total_unserved_energy_kwh - optimized.total_unserved_energy_kwh
    if abs(served_gap) > tol:
        more_or_less = "more" if served_gap > 0 else "less"
        out.append(
            f"The optimized schedule serves {abs(served_gap):.1f} kWh {more_or_less} load than "
            "the baseline, so its bill covers a different amount of energy: compare costs "
            "together with the energy served."
        )
    return out
