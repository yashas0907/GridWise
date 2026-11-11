"""Request-side models: objective weights, solver options, baseline policy."""

from typing import Any, Literal

from pydantic import Field, model_validator

from app.models.scenario import HORIZON_HOURS, CampusScenario, StrictModel

MAX_SOLVER_TIME_LIMIT_SECONDS = 10.0


class OptimizationWeights(StrictModel):
    """How much the optimizer cares about each term. Weights steer the optimizer only:
    they never change the bill or any other reported cost metric.

    objective = energy_cost_weight   * energy charge                                   [INR]
              + demand_charge_weight * demand charge                                   [INR]
              + carbon_price_inr_per_kg * sum_h( intensity[h] * grid[h] * dt )         [INR]
              + battery wear cost                                                      [INR]

    The energy and demand charges come from the scenario's billing settings. The battery
    wear cost comes from ``scenario.battery.wear_cost_inr_per_kwh`` and is unweighted
    because it is a cost the campus actually incurs. The carbon price is objective-only:
    it is never billed.
    """

    energy_cost_weight: float = Field(
        1.0, ge=0, le=1000, allow_inf_nan=False,
        description="Dimensionless multiplier on the billed energy charge in the objective.",
    )
    demand_charge_weight: float = Field(
        1.0, ge=0, le=1000, allow_inf_nan=False,
        description="Dimensionless multiplier on the billed demand charge in the objective.",
    )
    carbon_price_inr_per_kg: float = Field(
        2.0, ge=0, le=1000, allow_inf_nan=False,
        description=(
            "OBJECTIVE-ONLY ASSUMPTION: internal carbon price in INR per kg CO2e. Steers the "
            "optimizer toward cleaner hours; never added to the bill."
        ),
    )

    @model_validator(mode="before")
    @classmethod
    def _reject_moved_field(cls, data: Any) -> Any:
        if isinstance(data, dict) and "peak_demand_charge_inr_per_kw" in data:
            raise ValueError(
                "weights.peak_demand_charge_inr_per_kw was removed: the demand charge is a "
                "billing setting now. Set the price in scenario.billing.demand_charge_inr_per_kw "
                "and its importance to the optimizer in weights.demand_charge_weight."
            )
        return data


class SolverOptions(StrictModel):
    time_limit_seconds: float = Field(
        MAX_SOLVER_TIME_LIMIT_SECONDS, gt=0, le=MAX_SOLVER_TIME_LIMIT_SECONDS,
        allow_inf_nan=False,
        description="Wall-clock limit for the HiGHS solver, at most 10 seconds.",
    )
    mip_rel_gap: float = Field(
        1e-6, ge=0, le=0.1, allow_inf_nan=False,
        description="Relative optimality gap at which the solver may stop.",
    )


class HourWindow(StrictModel):
    """Hours ``start_hour <= h < end_hour`` of the day."""

    start_hour: int = Field(ge=0, le=HORIZON_HOURS - 1)
    end_hour: int = Field(ge=1, le=HORIZON_HOURS)

    @model_validator(mode="after")
    def _check_order(self) -> "HourWindow":
        if self.end_hour <= self.start_hour:
            raise ValueError("end_hour must be greater than start_hour")
        return self

    def contains(self, hour: int) -> bool:
        return self.start_hour <= hour < self.end_hour


def _default_charge_window() -> HourWindow:
    return HourWindow(start_hour=0, end_hour=6)


def _default_discharge_window() -> HourWindow:
    return HourWindow(start_hour=18, end_hour=22)


class BaselinePolicy(StrictModel):
    """Fixed operating rules used for the baseline schedule.

    * EV fleet: plug-in-and-charge - charge at full power from the arrival hour until done.
    * Battery: (1) absorb any solar surplus, (2) charge from the grid during
      ``battery_charge_window`` (off-peak), (3) discharge during
      ``battery_discharge_window`` (evening peak) down to the end-of-day reserve.
    """

    battery_charge_window: HourWindow = Field(default_factory=_default_charge_window)
    battery_discharge_window: HourWindow = Field(default_factory=_default_discharge_window)


PresetId = Literal[
    "normal_day",
    "evening_grid_failure",
    "extended_grid_failure",
    "solar_disruption",
    "combined_extreme_stress",
]


class OptimizationRunRequest(StrictModel):
    """Body of ``POST /api/optimization/run``. Every field is optional."""

    scenario: CampusScenario | None = Field(
        None, description="Scenario to run. Omit to use the default deterministic campus day."
    )
    preset: PresetId | None = Field(
        None,
        description=(
            "Run one of the deterministic resilience presets instead of a custom scenario "
            "(see GET /api/energy/presets). Cannot be combined with 'scenario'."
        ),
    )
    weights: OptimizationWeights = Field(default_factory=OptimizationWeights)
    solver: SolverOptions = Field(default_factory=SolverOptions)
    baseline_policy: BaselinePolicy = Field(default_factory=BaselinePolicy)

    @model_validator(mode="after")
    def _one_scenario_source(self) -> "OptimizationRunRequest":
        if self.scenario is not None and self.preset is not None:
            raise ValueError("give either 'scenario' or 'preset', not both")
        return self
