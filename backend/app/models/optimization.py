"""Request-side models: objective weights, solver options, baseline policy."""

from pydantic import Field, model_validator

from app.models.scenario import HORIZON_HOURS, CampusScenario, StrictModel


class OptimizationWeights(StrictModel):
    """Weights of the three objective terms. All terms end up in INR.

    objective = energy_cost_weight   * sum_h( tariff[h]    * grid[h] * dt )     [INR]
              + carbon_price         * sum_h( intensity[h] * grid[h] * dt )     [INR]
              + peak_demand_charge   * max_h( grid[h] )                          [INR]

    The carbon price and the demand charge are *modelling assumptions*, not real tariffs.
    """

    energy_cost_weight: float = Field(
        1.0, ge=0, le=1000, allow_inf_nan=False,
        description="Dimensionless multiplier on the electricity purchase cost.",
    )
    carbon_price_inr_per_kg: float = Field(
        2.0, ge=0, le=1000, allow_inf_nan=False,
        description="Internal carbon price: INR charged per kg CO2e emitted.",
    )
    peak_demand_charge_inr_per_kw: float = Field(
        15.0, ge=0, le=100_000, allow_inf_nan=False,
        description=(
            "Daily-equivalent demand charge: INR charged per kW of the highest hourly "
            "grid import over the 24-hour horizon."
        ),
    )


class SolverOptions(StrictModel):
    time_limit_seconds: float = Field(
        30.0, gt=0, le=120, allow_inf_nan=False,
        description="Wall-clock limit for the HiGHS solver.",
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


class OptimizationRunRequest(StrictModel):
    """Body of ``POST /api/optimization/run``. Every field is optional."""

    scenario: CampusScenario | None = Field(
        None, description="Scenario to run. Omit to use the default deterministic campus day."
    )
    weights: OptimizationWeights = Field(default_factory=OptimizationWeights)
    solver: SolverOptions = Field(default_factory=SolverOptions)
    baseline_policy: BaselinePolicy = Field(default_factory=BaselinePolicy)
