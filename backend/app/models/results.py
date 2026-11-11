"""Result-side models: schedules, metrics, comparisons, solver info, API response.

All arrays are indexed by hour (index 0 = 00:00-01:00, ..., index 23 = 23:00-24:00).
Units: power kW, energy kWh, cost INR, carbon kg CO2e.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.models.optimization import OptimizationWeights
from app.models.scenario import HORIZON_HOURS, CampusScenario

Hourly = Annotated[list[float], Field(min_length=HORIZON_HOURS, max_length=HORIZON_HOURS)]


class HourlySchedule(BaseModel):
    """What every device does in every hour.

    Energy balance in each hour (all kW):
        grid_import + solar_used + battery_discharge
            = critical_served + flexible_served + ev_charge + battery_charge
    with  critical_served + critical_unserved = critical demand,
          flexible_served + flexible_unserved = flexible demand,
          solar_used + solar_curtailed = available solar (forecast x multiplier).
    Unserved demand is never counted as supplied electricity.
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
    critical_served_kw: Hourly
    flexible_served_kw: Hourly
    critical_unserved_kw: Hourly
    flexible_unserved_kw: Hourly
    ev_unserved_kwh: float = Field(
        description="EV energy requirement that was NOT delivered by the deadline (kWh)."
    )
    terminal_soc_shortfall_kwh: float = Field(
        description=(
            "How far the final state of charge is below the end-of-day requirement (kWh). "
            "Non-zero only in resilience mode, when meeting it would have meant shedding load."
        )
    )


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
    unserved_critical_energy_kwh: MetricComparison
    unserved_flexible_energy_kwh: MetricComparison
    ev_unserved_energy_kwh: MetricComparison
    unserved_energy_penalty_inr: MetricComparison


SolverStatus = Literal[
    "optimal",
    "time_limit_feasible",
    "time_limit_no_solution",
    "infeasible",
    "unbounded",
    "error",
]


class PriorityStage(BaseModel):
    """One solve of the lexicographic (strict priority) optimization."""

    name: Literal["critical_load", "non_critical_load", "end_of_day_battery", "economic"]
    status: SolverStatus
    objective_value: float | None = Field(
        description="Optimum of this stage (kWh for the first three stages, INR for 'economic')."
    )
    solve_time_ms: float


class SolverInfo(BaseModel):
    status: SolverStatus
    method: Literal["single_stage", "lexicographic"] = Field(
        description=(
            "single_stage: one economic MILP (load shedding disabled). lexicographic: "
            "critical load, then non-critical load, then end-of-day battery, then cost, "
            "each stage holding the previous optima fixed."
        )
    )
    priority_stages: list[PriorityStage]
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


AssumptionKind = Literal[
    "billing_assumption", "cost_assumption", "objective_only", "scenario_data", "resilience_assumption"
]

ResilienceStatus = Literal[
    "fully_served", "critical_load_protected", "critical_load_at_risk", "infeasible"
]


class ResilienceScenarioSummary(BaseModel):
    """Facts about the disruption itself (identical for both schedules)."""

    load_shedding_allowed: bool
    outage_hours: int = Field(description="Number of hours with the grid unavailable.")
    grid_available_hours: int
    outage_hour_indices: list[int]
    solar_generation_forecast_kwh: float
    solar_generation_available_kwh: float = Field(description="sum of forecast x multiplier.")
    critical_load_fraction: float
    critical_demand_kwh: float
    flexible_demand_kwh: float
    ev_required_energy_kwh: float
    total_load_kwh: float = Field(description="critical + flexible building demand + EV requirement.")


class ResilienceMetrics(BaseModel):
    """How well one schedule kept the campus supplied. Measured from the schedule only;
    the solver status plays no part."""

    resilience_status: ResilienceStatus
    unserved_critical_energy_kwh: float
    unserved_flexible_energy_kwh: float
    ev_unserved_energy_kwh: float
    total_unserved_energy_kwh: float
    critical_load_served_percentage: float | None = Field(
        description="100 x served critical kWh / critical demand kWh (null if no critical demand)."
    )
    flexible_load_served_percentage: float | None
    total_load_served_percentage: float = Field(
        description="100 x (served building load + delivered EV energy) / total_load_kwh."
    )
    critical_load_reliability: float | None = Field(
        description=(
            "Share (0-1) of the hours with critical demand in which the critical load was "
            "fully served."
        )
    )
    critical_loss_of_load_hours: int = Field(
        description="Hours in which some critical demand was not served."
    )
    battery_energy_delivered_kwh: float = Field(description="Battery discharge at the bus, whole day.")
    battery_energy_delivered_during_outages_kwh: float
    solar_energy_used_during_outages_kwh: float
    battery_final_soc_kwh: float
    terminal_soc_shortfall_kwh: float
    unserved_energy_penalty_inr: float = Field(
        description=(
            "critical penalty x critical unserved + flexible penalty x (flexible unserved "
            "+ EV unserved). Valuation assumption; not billed."
        )
    )


class ResilienceReport(BaseModel):
    scenario: ResilienceScenarioSummary
    baseline: ResilienceMetrics
    optimized: ResilienceMetrics


class ValidationReport(BaseModel):
    """Result of the independent physics check (it does not trust the solver)."""

    optimized_schedule_valid: bool
    baseline_valid: bool
    baseline_violations: list[str]
    tolerance: float = Field(description="Absolute tolerance in kW / kWh.")
    checks: list[str]


class Assumption(BaseModel):
    """A modelling input that is NOT a verified fact. Shown so the frontend can label it."""

    name: str
    value: float | None
    unit: str
    kind: AssumptionKind
    description: str


class OptimizationRunResponse(BaseModel):
    scenario_name: str
    scenario: CampusScenario = Field(description="The exact input scenario that was run.")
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
    resilience: ResilienceReport
    validation: ValidationReport
    solver: SolverInfo
    execution_time_ms: float = Field(
        description="Total optimization time: model build + solve + post-processing."
    )
    assumptions: list[Assumption]
    warnings: list[str]
