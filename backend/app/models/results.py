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
    """Totals computed from an HourlySchedule (never taken from the solver).

    Billing metrics use only the scenario's tariff and billing settings; objective
    weights never affect them. See backend/docs/OPTIMIZATION.md for every definition.
    """

    # --- energy -------------------------------------------------------------------------
    total_grid_import_kwh: float
    total_solar_generation_kwh: float
    solar_utilized_kwh: float
    solar_curtailed_kwh: float
    renewable_self_consumption_ratio: float | None = Field(
        description="solar_utilized / solar_generation, 0-1. Null when there is no solar generation."
    )
    solar_share_of_consumption: float | None = Field(
        description=(
            "solar_utilized / (grid_import + solar_utilized), 0-1: the share of all electricity "
            "the campus took in that came from its own solar. Null if the campus took in nothing."
        )
    )
    peak_grid_demand_kw: float

    # --- bill (scenario tariff + billing settings only) ----------------------------------
    energy_cost_inr: float = Field(description="Energy charge: sum of tariff x grid import.")
    demand_charge_inr: float = Field(
        description="Demand charge: billing.demand_charge_inr_per_kw x peak grid import."
    )
    total_billed_cost_inr: float = Field(description="energy_cost + demand_charge.")
    total_electricity_cost_inr: float = Field(
        description="Same value as total_billed_cost_inr (kept for API compatibility)."
    )

    # --- battery ------------------------------------------------------------------------
    battery_charged_kwh: float
    battery_discharged_kwh: float
    battery_wear_cost_inr: float = Field(
        description="wear_cost_inr_per_kwh / 2 x (charged + discharged kWh). Not part of the bill."
    )
    battery_equivalent_full_cycles: float = Field(
        description="(charged + discharged kWh) / (2 x nameplate capacity kWh)."
    )
    battery_initial_soc_kwh: float
    battery_final_soc_kwh: float
    total_operating_cost_inr: float = Field(description="total_billed_cost + battery_wear_cost.")

    # --- carbon and objective -----------------------------------------------------------
    carbon_emissions_kg: float
    carbon_penalty_inr: float = Field(
        description="carbon_price_inr_per_kg x emissions. Objective-only; never billed."
    )
    objective_value_inr: float = Field(
        description=(
            "energy_cost_weight x energy_cost + demand_charge_weight x demand_charge "
            "+ carbon_penalty + battery_wear_cost."
        )
    )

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
    solar_share_of_consumption: MetricComparison | None
    energy_cost_inr: MetricComparison
    demand_charge_inr: MetricComparison
    total_billed_cost_inr: MetricComparison
    total_electricity_cost_inr: MetricComparison
    battery_wear_cost_inr: MetricComparison
    total_operating_cost_inr: MetricComparison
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
    proven_optimal: bool = Field(
        description=(
            "True only when HiGHS reports optimality (status 'optimal'). A schedule returned "
            "after a time limit is feasible and validated, but NOT proven optimal."
        )
    )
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


AssumptionKind = Literal["billing_assumption", "cost_assumption", "objective_only", "scenario_data"]


class Assumption(BaseModel):
    """A modelling input that is NOT a verified fact. Shown so the frontend can label it."""

    name: str
    value: float | None
    unit: str
    kind: AssumptionKind
    description: str


class OptimizationRunResponse(BaseModel):
    scenario_name: str
    weights: OptimizationWeights
    baseline_schedule: HourlySchedule
    optimized_schedule: HourlySchedule
    baseline_metrics: ScheduleMetrics
    optimized_metrics: ScheduleMetrics
    improvement: ImprovementMetrics
    baseline_feasible: bool = Field(
        description=(
            "False if the rule-based baseline breaks a physical or grid constraint; then the "
            "improvement figures compare against an infeasible reference."
        )
    )
    baseline_violations: list[str]
    solver: SolverInfo
    execution_time_ms: float = Field(
        description="Total optimization time: model build + solve + post-processing."
    )
    assumptions: list[Assumption]
    warnings: list[str]
