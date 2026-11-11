import numpy as np

from app.models.scenario import CampusScenario
from app.services.scenario_generator import build_default_scenario


def test_scenario_has_24_hours_of_every_series(default_scenario):
    assert len(default_scenario.solar_generation_kw) == 24
    assert len(default_scenario.building_demand_kw) == 24
    assert len(default_scenario.tariff_inr_per_kwh) == 24
    assert len(default_scenario.grid_carbon_kg_per_kwh) == 24


def test_solar_is_nonnegative_zero_at_night_and_peaks_at_midday(default_scenario):
    solar = np.array(default_scenario.solar_generation_kw)
    assert (solar >= 0).all()
    assert (solar[:6] == 0).all() and (solar[18:] == 0).all()
    assert int(solar.argmax()) in (11, 12)
    assert solar.max() > 300  # a real midday peak, not a flat line


def test_demand_is_positive_and_follows_a_working_day(default_scenario):
    demand = np.array(default_scenario.building_demand_kw)
    assert (demand > 0).all()
    night = demand[0:5].mean()
    assert demand[10:16].mean() > 2.5 * night  # working-hours plateau
    assert demand[18:22].mean() > 1.5 * night  # evening demand stays meaningful


def test_tariff_and_carbon_vary_by_hour_and_evening_is_most_expensive(default_scenario):
    tariff = np.array(default_scenario.tariff_inr_per_kwh)
    carbon = np.array(default_scenario.grid_carbon_kg_per_kwh)
    assert len(set(tariff)) > 2 and len(set(carbon)) > 2
    assert tariff.argmax() in range(18, 22)
    assert carbon.argmax() in range(18, 22)
    assert carbon[11:15].mean() < carbon[18:22].mean()  # midday grid is cleaner


def test_battery_and_ev_defaults_are_physically_sensible(default_scenario):
    bat, ev = default_scenario.battery, default_scenario.ev
    assert bat.min_soc_kwh < bat.initial_soc_kwh < bat.max_soc_kwh <= bat.capacity_kwh
    assert ev.required_energy_kwh <= ev.window_hours * ev.max_charge_kw


def test_scenario_is_deterministic():
    assert build_default_scenario() == build_default_scenario()
    assert build_default_scenario().model_dump() == build_default_scenario().model_dump()


def test_scenario_survives_a_json_round_trip(default_scenario):
    restored = CampusScenario.model_validate_json(default_scenario.model_dump_json())
    assert restored == default_scenario
