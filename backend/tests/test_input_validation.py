"""Invalid inputs are rejected with useful messages (model level and HTTP level)."""

import copy
import json

import pytest
from pydantic import ValidationError

from app.models.optimization import HourWindow, OptimizationWeights, SolverOptions
from app.models.scenario import BatterySpec, CampusScenario, EVChargingSpec, GridSpec
from app.services.scenario_generator import build_default_scenario


def scenario_dict() -> dict:
    return copy.deepcopy(build_default_scenario().model_dump())


def with_change(path: list[str], value) -> dict:
    data = scenario_dict()
    target = data
    for key in path[:-1]:
        target = target[key]
    target[path[-1]] = value
    return data


INVALID_SCENARIOS = {
    "23 solar values": with_change(["solar_generation_kw"], [0.0] * 23),
    "25 demand values": with_change(["building_demand_kw"], [100.0] * 25),
    "negative solar": with_change(["solar_generation_kw"], [-1.0] + [0.0] * 23),
    "zero demand": with_change(["building_demand_kw"], [0.0] + [100.0] * 23),
    "negative tariff": with_change(["tariff_inr_per_kwh"], [-1.0] + [5.0] * 23),
    "NaN tariff": with_change(["tariff_inr_per_kwh"], [float("nan")] + [5.0] * 23),
    "infinite carbon": with_change(["grid_carbon_kg_per_kwh"], [float("inf")] + [0.5] * 23),
    "unknown field": {**scenario_dict(), "solar_generation": [0.0] * 24},
    "min soc above max soc": with_change(["battery", "min_soc_fraction"], 0.96),
    "initial soc above max soc": with_change(["battery", "initial_soc_fraction"], 0.99),
    "charge efficiency above 1": with_change(["battery", "charge_efficiency"], 1.2),
    "zero discharge efficiency": with_change(["battery", "discharge_efficiency"], 0.0),
    "negative battery power": with_change(["battery", "max_charge_kw"], -1.0),
    "zero battery capacity": with_change(["battery", "capacity_kwh"], 0.0),
    "EV deadline before arrival": with_change(["ev", "deadline_hour"], 8),
    "EV energy cannot fit window": with_change(["ev", "required_energy_kwh"], 601.0),
    "EV arrival hour 24": with_change(["ev", "available_from_hour"], 24),
    "zero grid limit": with_change(["grid", "max_import_kw"], 0.0),
    "negative demand charge": with_change(["billing", "demand_charge_inr_per_kw"], -1.0),
    "negative battery wear cost": with_change(["battery", "wear_cost_inr_per_kwh"], -0.5),
    "NaN battery wear cost": with_change(["battery", "wear_cost_inr_per_kwh"], float("nan")),
}


@pytest.mark.parametrize("name", INVALID_SCENARIOS)
def test_invalid_scenario_is_rejected_by_the_model(name):
    with pytest.raises(ValidationError):
        CampusScenario.model_validate(INVALID_SCENARIOS[name])


def test_ev_infeasibility_message_names_the_numbers():
    with pytest.raises(ValidationError, match=r"cannot be delivered"):
        EVChargingSpec(required_energy_kwh=700.0, max_charge_kw=60.0,
                       available_from_hour=8, deadline_hour=18)


def test_battery_soc_message_is_helpful():
    with pytest.raises(ValidationError, match="min_soc_fraction must be smaller"):
        BatterySpec(min_soc_fraction=0.9, max_soc_fraction=0.5)


def test_other_models_reject_bad_values():
    for bad in (
        lambda: GridSpec(max_import_kw=-5),
        lambda: OptimizationWeights(carbon_price_inr_per_kg=-1),
        lambda: OptimizationWeights(demand_charge_weight=float("nan")),
        lambda: OptimizationWeights(demand_charge_weight=-1),
        lambda: SolverOptions(time_limit_seconds=0),
        lambda: SolverOptions(time_limit_seconds=10.5),  # capped at 10 s
        lambda: HourWindow(start_hour=10, end_hour=10),
        lambda: HourWindow(start_hour=0, end_hour=25),
    ):
        with pytest.raises(ValidationError):
            bad()


# ---- through the HTTP API ---------------------------------------------------------------

@pytest.mark.parametrize("name", ["23 solar values", "negative solar", "min soc above max soc",
                                  "EV deadline before arrival", "unknown field"])
def test_api_returns_422_with_field_location(client, name):
    response = client.post("/api/optimization/run", json={"scenario": INVALID_SCENARIOS[name]})
    assert response.status_code == 422
    errors = response.json()["detail"]
    assert errors and all("loc" in e and "msg" in e for e in errors)
    assert errors[0]["loc"][:2] == ["body", "scenario"]


def test_api_rejects_nan_in_json_body(client):
    body = '{"scenario": ' + json.dumps(INVALID_SCENARIOS["NaN tariff"]) + "}"
    response = client.post("/api/optimization/run", content=body,
                           headers={"Content-Type": "application/json"})
    assert response.status_code == 422


def test_api_rejects_bad_weights_and_unknown_top_level_fields(client):
    assert client.post("/api/optimization/run",
                       json={"weights": {"carbon_price_inr_per_kg": -3}}).status_code == 422
    assert client.post("/api/optimization/run", json={"senario": {}}).status_code == 422


def test_api_rejects_malformed_json(client):
    response = client.post("/api/optimization/run", content="{not json",
                           headers={"Content-Type": "application/json"})
    assert response.status_code == 422
