"""Domain model for a one-day campus energy scenario.

Units used consistently across the whole backend
------------------------------------------------
* Power ............ kW
* Energy ........... kWh
* Electricity cost . INR (Indian rupees)
* Carbon ........... kg CO2e (kilograms of CO2-equivalent)
* Time ............. one-hour steps over a 24-hour horizon (hour index 0 = 00:00-01:00)

Because every step is exactly one hour, a power of P kW held for one step moves
P kWh of energy. The code still multiplies by ``TIME_STEP_HOURS`` so the units stay
explicit and a different step length could be introduced later.

All models reject unknown fields (``extra="forbid"``) so a misspelled field name
produces a clear error instead of being silently ignored.
"""

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, model_validator

HORIZON_HOURS = 24
TIME_STEP_HOURS = 1.0

# Generous upper bounds that only exist to keep the solver numerically well scaled.
_MAX_POWER_KW = 1_000_000.0
_MAX_ENERGY_KWH = 10_000_000.0

NonNegPower = Annotated[float, Field(ge=0, le=_MAX_POWER_KW, allow_inf_nan=False)]
PositivePower = Annotated[float, Field(gt=0, le=_MAX_POWER_KW, allow_inf_nan=False)]
NonNegPrice = Annotated[float, Field(ge=0, le=10_000.0, allow_inf_nan=False)]
NonNegIntensity = Annotated[float, Field(ge=0, le=100.0, allow_inf_nan=False)]

HourlyNonNegPower = Annotated[
    list[NonNegPower], Field(min_length=HORIZON_HOURS, max_length=HORIZON_HOURS)
]
HourlyPositivePower = Annotated[
    list[PositivePower], Field(min_length=HORIZON_HOURS, max_length=HORIZON_HOURS)
]
HourlyPrice = Annotated[
    list[NonNegPrice], Field(min_length=HORIZON_HOURS, max_length=HORIZON_HOURS)
]
HourlyIntensity = Annotated[
    list[NonNegIntensity], Field(min_length=HORIZON_HOURS, max_length=HORIZON_HOURS)
]
Fraction = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
HourlyFraction = Annotated[
    list[Fraction], Field(min_length=HORIZON_HOURS, max_length=HORIZON_HOURS)
]


class StrictModel(BaseModel):
    """Base class: unknown fields are errors."""

    model_config = ConfigDict(extra="forbid")


class BatterySpec(StrictModel):
    """Stationary battery storage.

    ``max_charge_kw`` is the power drawn from the campus bus while charging and
    ``max_discharge_kw`` is the power delivered to the campus bus while discharging.
    Efficiencies are applied to the energy stored/released:

        stored energy  += charge_efficiency * charged energy
        stored energy  -= discharged energy / discharge_efficiency

    Wear (degradation) cost convention: ``wear_cost_inr_per_kwh`` is the cost of cycling
    one kWh through the battery. Half of it is charged on every kWh drawn from the bus
    while charging and half on every kWh delivered to the bus while discharging:

        wear_cost = wear_cost_inr_per_kwh / 2 * (charged kWh + discharged kWh)

    Each kWh of charging and each kWh of discharging is counted exactly once.
    """

    capacity_kwh: float = Field(
        800.0, gt=0, le=_MAX_ENERGY_KWH, allow_inf_nan=False,
        description="Nameplate energy capacity in kWh.",
    )
    min_soc_fraction: float = Field(
        0.10, ge=0, lt=1, description="Lowest allowed state of charge, as a fraction of capacity."
    )
    max_soc_fraction: float = Field(
        0.95, gt=0, le=1, description="Highest allowed state of charge, as a fraction of capacity."
    )
    initial_soc_fraction: float = Field(
        0.50, ge=0, le=1, description="State of charge at the start of hour 0, as a fraction of capacity."
    )
    max_charge_kw: float = Field(
        200.0, ge=0, le=_MAX_POWER_KW, allow_inf_nan=False,
        description="Maximum charging power in kW (0 disables charging).",
    )
    max_discharge_kw: float = Field(
        200.0, ge=0, le=_MAX_POWER_KW, allow_inf_nan=False,
        description="Maximum discharging power in kW (0 disables discharging).",
    )
    charge_efficiency: float = Field(
        0.95, gt=0, le=1, description="Fraction of charged energy that is stored (0-1]."
    )
    discharge_efficiency: float = Field(
        0.95, gt=0, le=1, description="Fraction of stored energy that reaches the bus (0-1]."
    )
    end_of_day_soc_at_least_initial: bool = Field(
        True,
        description=(
            "If true, the battery must finish the day at least as charged as it started, "
            "so a schedule cannot look cheaper just by emptying the battery."
        ),
    )
    wear_cost_inr_per_kwh: float = Field(
        3.0, ge=0, le=1000, allow_inf_nan=False,
        description=(
            "SIMULATION ASSUMPTION, NOT a verified market price. Battery degradation cost "
            "in INR per kWh cycled: half is applied to each kWh charged and half to each kWh "
            "discharged (both measured at the campus bus). Set to 0 to ignore wear."
        ),
    )

    @model_validator(mode="after")
    def _check_soc_limits(self) -> "BatterySpec":
        if self.min_soc_fraction >= self.max_soc_fraction:
            raise ValueError("min_soc_fraction must be smaller than max_soc_fraction")
        if not (self.min_soc_fraction <= self.initial_soc_fraction <= self.max_soc_fraction):
            raise ValueError(
                "initial_soc_fraction must lie between min_soc_fraction and max_soc_fraction"
            )
        return self

    @property
    def min_soc_kwh(self) -> float:
        return self.capacity_kwh * self.min_soc_fraction

    @property
    def max_soc_kwh(self) -> float:
        return self.capacity_kwh * self.max_soc_fraction

    @property
    def initial_soc_kwh(self) -> float:
        return self.capacity_kwh * self.initial_soc_fraction


class EVChargingSpec(StrictModel):
    """Aggregate charging requirement of the campus electric-vehicle fleet.

    The fleet may charge only during hours ``available_from_hour <= h < deadline_hour``
    and must receive exactly ``required_energy_kwh`` by the end of hour
    ``deadline_hour - 1``. Charger and vehicle losses are not modelled, so the energy
    drawn from the campus bus equals the energy delivered to the vehicles.
    """

    required_energy_kwh: float = Field(
        240.0, ge=0, le=_MAX_ENERGY_KWH, allow_inf_nan=False,
        description="Total energy that must be delivered to the fleet, in kWh.",
    )
    max_charge_kw: float = Field(
        60.0, gt=0, le=_MAX_POWER_KW, allow_inf_nan=False,
        description="Maximum aggregate charging power in kW.",
    )
    available_from_hour: int = Field(
        8, ge=0, le=HORIZON_HOURS - 1, description="First hour (0-23) in which vehicles are plugged in."
    )
    deadline_hour: int = Field(
        18, ge=1, le=HORIZON_HOURS,
        description="Charging must be finished before this hour starts (1-24, exclusive end).",
    )

    @model_validator(mode="after")
    def _check_window(self) -> "EVChargingSpec":
        if self.deadline_hour <= self.available_from_hour:
            raise ValueError("deadline_hour must be greater than available_from_hour")
        max_deliverable = self.window_hours * self.max_charge_kw * TIME_STEP_HOURS
        if self.required_energy_kwh > max_deliverable + 1e-9:
            raise ValueError(
                f"required_energy_kwh ({self.required_energy_kwh:g} kWh) cannot be delivered "
                f"in the charging window: {self.window_hours} h x {self.max_charge_kw:g} kW "
                f"= {max_deliverable:g} kWh"
            )
        return self

    @property
    def window_hours(self) -> int:
        return self.deadline_hour - self.available_from_hour


def _all_hours_available() -> list[bool]:
    return [True] * HORIZON_HOURS


class GridSpec(StrictModel):
    """Utility connection. Only import is modelled (no export or net metering)."""

    max_import_kw: float = Field(
        800.0, gt=0, le=_MAX_POWER_KW, allow_inf_nan=False,
        description="Maximum power that may be imported from the grid in any hour, in kW.",
    )
    availability: Annotated[
        list[bool], Field(min_length=HORIZON_HOURS, max_length=HORIZON_HOURS)
    ] = Field(
        default_factory=_all_hours_available,
        description=(
            "24 booleans. true = grid available (import up to max_import_kw); "
            "false = grid outage (import is exactly 0 kW in that hour)."
        ),
    )

    @property
    def outage_hours(self) -> list[int]:
        return [hour for hour, up in enumerate(self.availability) if not up]


class ResilienceSpec(StrictModel):
    """Load priorities and the rules for what may be left unserved.

    Building demand is split every hour into a critical part (labs, servers, medical,
    safety lighting, water pumping) and a flexible part:

        critical[h] = critical_load_fraction * building_demand[h]
        flexible[h] = building_demand[h] - critical[h]

    With ``allow_load_shedding = false`` (default, identical to Phase 3.1) every load and
    the EV requirement must be fully served, otherwise the scenario is infeasible. With
    ``true`` the optimizer may leave load unserved, strictly in priority order
    (critical first), and reports exactly how much.
    """

    allow_load_shedding: bool = Field(
        False,
        description=(
            "Resilience mode. false: all demand, the EV requirement and the end-of-day "
            "battery requirement are hard constraints. true: unserved energy is allowed "
            "but minimized in strict priority order and reported explicitly."
        ),
    )
    critical_load_fraction: float = Field(
        0.35, ge=0, le=1, allow_inf_nan=False,
        description=(
            "SIMULATION ASSUMPTION. Share of building demand that is critical, applied "
            "to every hour."
        ),
    )
    unserved_critical_penalty_inr_per_kwh: float = Field(
        200.0, ge=0, le=100_000, allow_inf_nan=False,
        description=(
            "SIMULATION ASSUMPTION, not a market price: economic value of one kWh of "
            "critical load left unserved. Used to report unserved_energy_penalty_inr; "
            "the optimizer's priority does not depend on it."
        ),
    )
    unserved_flexible_penalty_inr_per_kwh: float = Field(
        20.0, ge=0, le=100_000, allow_inf_nan=False,
        description=(
            "SIMULATION ASSUMPTION, not a market price: economic value of one kWh of "
            "flexible load or EV charging left unserved (reporting only)."
        ),
    )

    @model_validator(mode="after")
    def _check_penalty_order(self) -> "ResilienceSpec":
        if self.unserved_critical_penalty_inr_per_kwh < self.unserved_flexible_penalty_inr_per_kwh:
            raise ValueError(
                "unserved_critical_penalty_inr_per_kwh must be at least "
                "unserved_flexible_penalty_inr_per_kwh (critical load is worth more)"
            )
        return self


class BillingSpec(StrictModel):
    """How the utility bill is calculated (used for every reported cost metric).

    The bill for the day is:

        energy charge  = sum_h( tariff_inr_per_kwh[h] * grid_import[h] * dt )
        demand charge  = demand_charge_inr_per_kw * max_h( grid_import[h] )
        total billed   = energy charge + demand charge

    Optimization weights never change this formula; they only change what the
    optimizer prioritizes.
    """

    demand_charge_inr_per_kw: float = Field(
        15.0, ge=0, le=100_000, allow_inf_nan=False,
        description=(
            "SIMULATION ASSUMPTION, not a real utility tariff. Daily-equivalent demand "
            "charge: INR per kW of the highest hourly grid import in the 24-hour horizon. "
            "Real Indian tariffs usually bill demand monthly (often per kVA)."
        ),
    )


class CampusScenario(StrictModel):
    """A complete, self-contained 24-hour campus energy scenario.

    Every list has exactly 24 entries; entry ``h`` is the average over hour ``h``.
    The energy tariff (``tariff_inr_per_kwh``) and ``billing`` together define the bill.
    """

    name: str = Field("Default campus day", min_length=1, max_length=100)
    description: str | None = Field(None, max_length=1000)
    solar_generation_kw: HourlyNonNegPower = Field(
        description="Forecast solar PV power per hour, in kW (>= 0)."
    )
    solar_multiplier: HourlyFraction = Field(
        default_factory=lambda: [1.0] * HORIZON_HOURS,
        description=(
            "24 values in [0, 1]: actual available solar = forecast x multiplier "
            "(0.7 = 70 % of the forecast). Default 1.0 in every hour."
        ),
    )
    building_demand_kw: HourlyPositivePower = Field(
        description="Building electricity demand per hour, in kW (> 0), excluding EV and battery."
    )
    tariff_inr_per_kwh: HourlyPrice = Field(
        description="Grid electricity price per hour, in INR per kWh (>= 0)."
    )
    grid_carbon_kg_per_kwh: HourlyIntensity = Field(
        description="Grid carbon intensity per hour, in kg CO2e per kWh (>= 0)."
    )
    battery: BatterySpec = Field(default_factory=BatterySpec)
    ev: EVChargingSpec = Field(default_factory=EVChargingSpec)
    grid: GridSpec = Field(default_factory=GridSpec)
    billing: BillingSpec = Field(default_factory=BillingSpec)
    resilience: ResilienceSpec = Field(default_factory=ResilienceSpec)

    # ---- derived hourly series (not serialized) -----------------------------------------
    @property
    def available_solar_kw(self) -> list[float]:
        """Solar that can actually be used: forecast x multiplier (kW)."""
        return [f * m for f, m in zip(self.solar_generation_kw, self.solar_multiplier)]

    @property
    def critical_demand_kw(self) -> list[float]:
        fraction = self.resilience.critical_load_fraction
        return [fraction * d for d in self.building_demand_kw]

    @property
    def flexible_demand_kw(self) -> list[float]:
        """building demand - critical demand, so the two always add up exactly."""
        return [d - c for d, c in zip(self.building_demand_kw, self.critical_demand_kw)]
