"""Scenario builders shared by the optimization tests."""

import copy
from typing import Any

from app.models.scenario import CampusScenario
from app.services.scenario_generator import build_default_scenario


def _deep_update(base: dict[str, Any], changes: dict[str, Any]) -> dict[str, Any]:
    for key, value in changes.items():
        if isinstance(value, dict) and isinstance(base.get(key), dict):
            _deep_update(base[key], value)
        else:
            base[key] = value
    return base


def build_scenario(**changes: Any) -> CampusScenario:
    """Default scenario with (possibly nested) fields overridden and re-validated."""
    data = build_default_scenario().model_dump()
    return CampusScenario.model_validate(_deep_update(data, changes))


# A battery that is exactly 100 kWh, lossless, wear-free, fully usable, starting half full.
# Wear is zero so the hand-derived optima below stay simple; wear has its own tests.
IDEAL_BATTERY = {
    "capacity_kwh": 100.0,
    "min_soc_fraction": 0.0,
    "max_soc_fraction": 1.0,
    "initial_soc_fraction": 0.5,
    "max_charge_kw": 100.0,
    "max_discharge_kw": 100.0,
    "charge_efficiency": 1.0,
    "discharge_efficiency": 1.0,
    "wear_cost_inr_per_kwh": 0.0,
}
IDLE_BATTERY = {**IDEAL_BATTERY, "max_charge_kw": 0.0, "max_discharge_kw": 0.0}
NO_EV = {"required_energy_kwh": 0.0}


def flat_scenario(**changes: Any) -> CampusScenario:
    """Simple hand-checkable day: 100 kW constant demand, no solar, flat price 10 INR/kWh,
    flat carbon 0.5 kg/kWh, an idle battery and no EV requirement."""
    base: dict[str, Any] = {
        "solar_generation_kw": [0.0] * 24,
        "building_demand_kw": [100.0] * 24,
        "tariff_inr_per_kwh": [10.0] * 24,
        "grid_carbon_kg_per_kwh": [0.5] * 24,
        "battery": copy.deepcopy(IDLE_BATTERY),  # copies: the merge below mutates `base`
        "ev": copy.deepcopy(NO_EV),
    }
    return build_scenario(**_deep_update(base, changes))
