"""Deterministic synthetic campus scenario (simulation data only).

This module contains *data*, not optimization logic. Nothing here is random, so
tests and demonstrations are exactly reproducible. All numbers are illustrative
assumptions for a mid-sized Indian university campus - they are not measurements
and not a real utility tariff.
"""

import math

from app.models.scenario import (
    HORIZON_HOURS,
    BatterySpec,
    BillingSpec,
    CampusScenario,
    EVChargingSpec,
    GridSpec,
)

SOLAR_PEAK_KW = 400.0
SUNRISE_HOUR = 6.0
DAYLIGHT_HOURS = 12.0

# Building demand [kW] for hours 0..23: low at night, ramping up at 07:00-10:00,
# plateau during working hours, a meaningful evening shoulder (hostels, labs, lighting).
BUILDING_DEMAND_KW: tuple[float, ...] = (
    210.0, 200.0, 195.0, 190.0, 195.0, 215.0,   # 00-05 night
    260.0, 340.0, 440.0, 540.0, 610.0, 650.0,   # 06-11 morning ramp
    640.0, 630.0, 640.0, 620.0, 580.0, 520.0,   # 12-17 working hours
    470.0, 450.0, 420.0, 360.0, 290.0, 240.0,   # 18-23 evening
)

# Time-of-use tariff [INR/kWh]: off-peak night, normal day with a midday solar-hour
# rebate, and an evening peak.
TARIFF_INR_PER_KWH: tuple[float, ...] = (
    *(6.00,) * 6,    # 00-05 off-peak
    *(8.00,) * 3,    # 06-08 normal
    *(8.50,) * 2,    # 09-10 daytime
    *(7.20,) * 5,    # 11-15 solar-hour rebate
    *(8.50,) * 2,    # 16-17 daytime
    *(10.50,) * 4,   # 18-21 evening peak
    *(7.00,) * 2,    # 22-23 shoulder
)

# Grid carbon intensity [kg CO2e/kWh]: lower at midday (more grid solar), highest in
# the evening peak when fossil peaking plants run.
GRID_CARBON_KG_PER_KWH: tuple[float, ...] = (
    0.72, 0.72, 0.71, 0.71, 0.72, 0.73,
    0.75, 0.76, 0.72, 0.68, 0.65, 0.62,
    0.60, 0.60, 0.62, 0.65, 0.70, 0.78,
    0.84, 0.86, 0.85, 0.82, 0.78, 0.74,
)


def solar_profile_kw(peak_kw: float = SOLAR_PEAK_KW) -> list[float]:
    """Clear-sky half-sine PV profile between 06:00 and 18:00, peaking at midday."""
    profile = []
    for hour in range(HORIZON_HOURS):
        x = (hour + 0.5 - SUNRISE_HOUR) / DAYLIGHT_HOURS  # 0 at sunrise, 1 at sunset
        profile.append(round(peak_kw * math.sin(math.pi * x), 2) if 0.0 < x < 1.0 else 0.0)
    return profile


def build_default_scenario() -> CampusScenario:
    """Return the default deterministic campus scenario (a fresh object on every call)."""
    return CampusScenario(
        name="Default campus day",
        description=(
            "Synthetic, deterministic 24-hour campus scenario: 400 kW solar peak, "
            "~650 kW peak building demand, 800 kWh battery, 240 kWh EV fleet requirement. "
            "Illustrative data only. Assumed: demand charge 15 INR/kW (daily-equivalent) and "
            "battery wear 3 INR per kWh cycled - neither is a verified price."
        ),
        solar_generation_kw=solar_profile_kw(),
        building_demand_kw=list(BUILDING_DEMAND_KW),
        tariff_inr_per_kwh=list(TARIFF_INR_PER_KWH),
        grid_carbon_kg_per_kwh=list(GRID_CARBON_KG_PER_KWH),
        battery=BatterySpec(),
        ev=EVChargingSpec(),
        grid=GridSpec(),
        billing=BillingSpec(),
    )
