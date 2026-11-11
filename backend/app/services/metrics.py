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
    """All metrics for one schedule.

    Bill: only ``scenario.tariff_inr_per_kwh`` and ``scenario.billing``. Wear: only
    ``scenario.battery.wear_cost_inr_per_kwh``. ``weights`` are used for exactly two
    fields - ``carbon_penalty_inr`` and ``objective_value_inr`` - and nothing else.
    """
    dt = TIME_STEP_HOURS
    battery = scenario.battery
    grid = np.asarray(schedule.grid_import_kw, dtype=float)
    solar = np.asarray(scenario.solar_generation_kw, dtype=float)
    solar_used = np.asarray(schedule.solar_used_kw, dtype=float)
    tariff = np.asarray(scenario.tariff_inr_per_kwh, dtype=float)
    intensity = np.asarray(scenario.grid_carbon_kg_per_kwh, dtype=float)

    # Energy.
    grid_import = float(grid.sum() * dt)
    total_solar = float(solar.sum() * dt)
    solar_utilized = float(solar_used.sum() * dt)
    intake = grid_import + solar_utilized  # all electricity the campus took in
    peak = float(grid.max())

    # Bill (billing settings only).
    energy_cost = float((tariff * grid).sum() * dt)
    demand_charge = scenario.billing.demand_charge_inr_per_kw * peak
    billed = energy_cost + demand_charge

    # Battery.
    charged = float(np.sum(schedule.battery_charge_kw) * dt)
    discharged = float(np.sum(schedule.battery_discharge_kw) * dt)
    wear_cost = 0.5 * battery.wear_cost_inr_per_kwh * (charged + discharged)
    cycles = (charged + discharged) / (2.0 * battery.capacity_kwh)

    # Carbon and objective (the only place weights appear).
    emissions = float((intensity * grid).sum() * dt)
    carbon_penalty = weights.carbon_price_inr_per_kg * emissions
    objective = (
        weights.energy_cost_weight * energy_cost
        + weights.demand_charge_weight * demand_charge
        + carbon_penalty
        + wear_cost
    )

    return ScheduleMetrics(
        total_grid_import_kwh=grid_import,
        total_solar_generation_kwh=total_solar,
        solar_utilized_kwh=solar_utilized,
        solar_curtailed_kwh=float(np.sum(schedule.solar_curtailed_kw) * dt),
        renewable_self_consumption_ratio=(solar_utilized / total_solar) if total_solar > 0 else None,
        solar_share_of_consumption=(solar_utilized / intake) if intake > 1e-9 else None,
        peak_grid_demand_kw=peak,
        energy_cost_inr=energy_cost,
        demand_charge_inr=demand_charge,
        total_billed_cost_inr=billed,
        total_electricity_cost_inr=billed,
        battery_charged_kwh=charged,
        battery_discharged_kwh=discharged,
        battery_wear_cost_inr=wear_cost,
        battery_equivalent_full_cycles=cycles,
        battery_initial_soc_kwh=battery.initial_soc_kwh,
        battery_final_soc_kwh=float(schedule.battery_soc_kwh[-1]),
        total_operating_cost_inr=billed + wear_cost,
        carbon_emissions_kg=emissions,
        carbon_penalty_inr=carbon_penalty,
        objective_value_inr=objective,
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


def _optional_compare(
    baseline: float | None, optimized: float | None, lower_is_better: bool
) -> MetricComparison | None:
    if baseline is None or optimized is None:
        return None
    return compare(baseline, optimized, lower_is_better)


def compare_metrics(baseline: ScheduleMetrics, optimized: ScheduleMetrics) -> ImprovementMetrics:
    def lower(name: str) -> MetricComparison:
        return compare(getattr(baseline, name), getattr(optimized, name), lower_is_better=True)

    return ImprovementMetrics(
        grid_import_kwh=lower("total_grid_import_kwh"),
        solar_utilized_kwh=compare(baseline.solar_utilized_kwh, optimized.solar_utilized_kwh, False),
        renewable_self_consumption_ratio=_optional_compare(
            baseline.renewable_self_consumption_ratio,
            optimized.renewable_self_consumption_ratio,
            lower_is_better=False,
        ),
        solar_share_of_consumption=_optional_compare(
            baseline.solar_share_of_consumption,
            optimized.solar_share_of_consumption,
            lower_is_better=False,
        ),
        energy_cost_inr=lower("energy_cost_inr"),
        demand_charge_inr=lower("demand_charge_inr"),
        total_billed_cost_inr=lower("total_billed_cost_inr"),
        total_electricity_cost_inr=lower("total_electricity_cost_inr"),
        battery_wear_cost_inr=lower("battery_wear_cost_inr"),
        total_operating_cost_inr=lower("total_operating_cost_inr"),
        carbon_emissions_kg=lower("carbon_emissions_kg"),
        peak_grid_demand_kw=lower("peak_grid_demand_kw"),
        objective_value_inr=lower("objective_value_inr"),
    )


def worsened_metric_warnings(improvement: ImprovementMetrics) -> list[str]:
    """One plain-language warning for every metric where the optimized schedule is worse."""
    warnings = []
    for name, comparison in improvement:
        if comparison is None or comparison.verdict != "worsened":
            continue
        if name == "total_electricity_cost_inr":  # alias of total_billed_cost_inr
            continue
        pct = comparison.improvement_percent
        pct_text = f"{abs(pct):.2f}% worse" if pct is not None else "worse"
        warnings.append(
            f"The optimized schedule is {pct_text} than the baseline on '{name}' "
            f"(baseline {comparison.baseline:.4g}, optimized {comparison.optimized:.4g}). "
            "The optimizer minimizes the weighted objective, not every individual metric."
        )
    return warnings
