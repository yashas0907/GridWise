"""Result-side models: schedules, metrics, comparisons, solver info, API response.

All arrays are indexed by hour (index 0 = 00:00-01:00, ..., index 23 = 23:00-24:00).
Units: power kW, energy kWh, cost INR, carbon kg CO2e.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.models.optimization import OptimizationWeights
from app.models.scenario import HORIZON_HOURS

Hourly = Annotated[list[float], Field(min_length=HORIZON_HOURS, max_length=HORIZON_HOURS)]


class HourlySchedule(BaseModel):
    """What every device does in every hour.

    Energy balance in each hour (all kW):
        grid_import + solar_used + battery_discharge
            = building_demand + ev_charge + battery_charge
    and  solar_used + solar_curtailed = solar available.
    """

    grid_import_kw: Hourly
    solar_used_kw: Hourly
    solar_curtailed_kw: Hourly
    battery_charge_kw: Hourly
    battery_discharge_kw: Hourly
    battery_soc_kwh: Hourly = Field(
        description="Battery state of charge at the END of each hour (kWh)."
    )
    ev_charge_kw: Hourly


class ScheduleMetrics(BaseModel):
    """Totals computed from an HourlySchedule (never taken from the solver)."""

    total_grid_import_kwh: float
    total_solar_generation_kwh: float
    solar_utilized_kwh: float
    solar_curtailed_kwh: float
    renewable_self_consumption_ratio: float | None = Field(
        description="solar_utilized / solar_generation, 0-1. Null when there is no solar generation."
    )
    energy_cost_inr: float = Field(description="Sum of tariff x grid import (before weights).")
    demand_charge_inr: float = Field(description="Peak demand charge x peak grid import.")
    total_electricity_cost_inr: float = Field(description="energy_cost + demand_charge.")
    carbon_emissions_kg: float
    carbon_penalty_inr: float = Field(description="Carbon price x emissions.")
    objective_value_inr: float = Field(
        description="Weighted objective: energy_cost_weight*energy_cost + demand_charge + carbon_penalty."
    )
    peak_grid_demand_kw: float
    battery_charged_kwh: float
    battery_discharged_kwh: float
    battery_initial_soc_kwh: float
    battery_final_soc_kwh: float
    ev_energy_delivered_kwh: float


Verdict = Literal["improved", "worsened", "unchanged"]


class MetricComparison(BaseModel):
    """Baseline vs optimized for one metric.

    ``improvement_percent`` is positive when the optimized schedule is better and
    negative when it is worse. It is null when the baseline value is zero.
    """

    baseline: float
    optimized: float
    absolute_change: float = Field(description="optimized - baseline, in the metric's own unit.")
    improvement_percent: float | None
    verdict: Verdict


class ImprovementMetrics(BaseModel):
    grid_import_kwh: MetricComparison
    solar_utilized_kwh: MetricComparison
    renewable_self_consumption_ratio: MetricComparison | None
    energy_cost_inr: MetricComparison
    demand_charge_inr: MetricComparison
    total_electricity_cost_inr: MetricComparison
    carbon_emissions_kg: MetricComparison
    peak_grid_demand_kw: MetricComparison
    objective_value_inr: MetricComparison


SolverStatus = Literal[
    "optimal",
    "time_limit_feasible",
    "time_limit_no_solution",
    "infeasible",
    "unbounded",
    "error",
]


class SolverInfo(BaseModel):
    status: SolverStatus
    message: str = Field(description="Raw message from the HiGHS solver.")
    objective_value: float | None = Field(
        description="Objective reported by the solver (includes a tiny curtailment tie-breaker)."
    )
    mip_gap: float | None
    solve_time_ms: float = Field(description="Time spent inside the HiGHS solve call.")
    num_variables: int
    num_binary_variables: int
    num_constraints: int
    terminal_soc_floor_kwh: float = Field(
        description="Minimum battery state of charge required at the end of hour 23."
    )


class OptimizationRunResponse(BaseModel):
    scenario_name: str
    weights: OptimizationWeights
    baseline_schedule: HourlySchedule
    optimized_schedule: HourlySchedule
    baseline_metrics: ScheduleMetrics
    optimized_metrics: ScheduleMetrics
    improvement: ImprovementMetrics
    solver: SolverInfo
    execution_time_ms: float = Field(
        description="Total optimization time: model build + solve + post-processing."
    )
    warnings: list[str]
