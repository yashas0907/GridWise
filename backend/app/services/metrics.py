"""Metric calculation and baseline-vs-optimized comparison.

Every number is computed from the hourly schedule itself (the same code for the
baseline and the optimized schedule), never copied from the solver, so the two are
always compared like for like.
"""

import math

import numpy as np

from app.models.optimization import OptimizationWeights
from app.models.results import (
    HourlySchedule,
    ImprovementMetrics,
    MetricComparison,
    ScheduleMetrics,
)
from app.models.scenario import TIME_STEP_HOURS, CampusScenario


def compute_metrics(
    scenario: CampusScenario, schedule: HourlySchedule, weights: OptimizationWeights
) -> ScheduleMetrics:
    dt = TIME_STEP_HOURS
    grid = np.asarray(schedule.grid_import_kw, dtype=float)
    solar = np.asarray(scenario.solar_generation_kw, dtype=float)
    solar_used = np.asarray(schedule.solar_used_kw, dtype=float)
    tariff = np.asarray(scenario.tariff_inr_per_kwh, dtype=float)
    intensity = np.asarray(scenario.grid_carbon_kg_per_kwh, dtype=float)

    total_solar = float(solar.sum() * dt)
    solar_utilized = float(solar_used.sum() * dt)
    energy_cost = float((tariff * grid).sum() * dt)
    peak = float(grid.max())
    demand_charge = weights.peak_demand_charge_inr_per_kw * peak
    emissions = float((intensity * grid).sum() * dt)
    carbon_penalty = weights.carbon_price_inr_per_kg * emissions

    return ScheduleMetrics(
        total_grid_import_kwh=float(grid.sum() * dt),
        total_solar_generation_kwh=total_solar,
        solar_utilized_kwh=solar_utilized,
        solar_curtailed_kwh=float(np.sum(schedule.solar_curtailed_kw) * dt),
        renewable_self_consumption_ratio=(solar_utilized / total_solar) if total_solar > 0 else None,
        energy_cost_inr=energy_cost,
        demand_charge_inr=demand_charge,
        total_electricity_cost_inr=energy_cost + demand_charge,
        carbon_emissions_kg=emissions,
        carbon_penalty_inr=carbon_penalty,
        objective_value_inr=weights.energy_cost_weight * energy_cost + demand_charge + carbon_penalty,
        peak_grid_demand_kw=peak,
        battery_charged_kwh=float(np.sum(schedule.battery_charge_kw) * dt),
        battery_discharged_kwh=float(np.sum(schedule.battery_discharge_kw) * dt),
        battery_initial_soc_kwh=scenario.battery.initial_soc_kwh,
        battery_final_soc_kwh=float(schedule.battery_soc_kwh[-1]),
        ev_energy_delivered_kwh=float(np.sum(schedule.ev_charge_kw) * dt),
    )


def compare(baseline: float, optimized: float, lower_is_better: bool) -> MetricComparison:
    """Compare one metric. Positive ``improvement_percent`` always means "better"."""
    change = optimized - baseline
    if math.isclose(baseline, optimized, rel_tol=1e-9, abs_tol=1e-9):
        verdict = "unchanged"
    elif (optimized < baseline) == lower_is_better:
        verdict = "improved"
    else:
        verdict = "worsened"

    if abs(baseline) < 1e-12:
        percent = None  # a percentage of zero is undefined; the absolute change is still reported
    else:
        gain = -change if lower_is_better else change
        percent = gain / abs(baseline) * 100.0

    return MetricComparison(
        baseline=baseline,
        optimized=optimized,
        absolute_change=change,
        improvement_percent=percent,
        verdict=verdict,
    )


def compare_metrics(baseline: ScheduleMetrics, optimized: ScheduleMetrics) -> ImprovementMetrics:
    ratio = None
    if (
        baseline.renewable_self_consumption_ratio is not None
        and optimized.renewable_self_consumption_ratio is not None
    ):
        ratio = compare(
            baseline.renewable_self_consumption_ratio,
            optimized.renewable_self_consumption_ratio,
            lower_is_better=False,
        )
    return ImprovementMetrics(
        grid_import_kwh=compare(
            baseline.total_grid_import_kwh, optimized.total_grid_import_kwh, True
        ),
        solar_utilized_kwh=compare(baseline.solar_utilized_kwh, optimized.solar_utilized_kwh, False),
        renewable_self_consumption_ratio=ratio,
        energy_cost_inr=compare(baseline.energy_cost_inr, optimized.energy_cost_inr, True),
        demand_charge_inr=compare(baseline.demand_charge_inr, optimized.demand_charge_inr, True),
        total_electricity_cost_inr=compare(
            baseline.total_electricity_cost_inr, optimized.total_electricity_cost_inr, True
        ),
        carbon_emissions_kg=compare(
            baseline.carbon_emissions_kg, optimized.carbon_emissions_kg, True
        ),
        peak_grid_demand_kw=compare(
            baseline.peak_grid_demand_kw, optimized.peak_grid_demand_kw, True
        ),
        objective_value_inr=compare(baseline.objective_value_inr, optimized.objective_value_inr, True),
    )


def worsened_metric_warnings(improvement: ImprovementMetrics) -> list[str]:
    """One plain-language warning for every metric where the optimized schedule is worse."""
    warnings = []
    for name, comparison in improvement:
        if comparison is None or comparison.verdict != "worsened":
            continue
        pct = comparison.improvement_percent
        pct_text = f"{abs(pct):.2f}% worse" if pct is not None else "worse"
        warnings.append(
            f"The optimized schedule is {pct_text} than the baseline on '{name}' "
            f"(baseline {comparison.baseline:.4g}, optimized {comparison.optimized:.4g}). "
            "The optimizer minimizes the weighted objective, not every individual metric."
        )
    return warnings
