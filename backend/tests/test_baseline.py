import numpy as np
import pytest

from app.models.optimization import BaselinePolicy, HourWindow, OptimizationWeights
from app.services.baseline import simulate_baseline
from app.services.metrics import compare, compute_metrics
from app.services.validation import validate_schedule
from scenario_helpers import IDEAL_BATTERY, NO_EV, build_scenario, flat_scenario

WEIGHTS = OptimizationWeights()  # carbon 2 INR/kg, demand charge 15 INR/kW, cost weight 1


def test_baseline_metrics_match_hand_calculation():
    """Flat 100 kW load, no solar, idle battery, no EV: every number is checkable by hand."""
    scenario = flat_scenario()
    schedule = simulate_baseline(scenario, BaselinePolicy())
    m = compute_metrics(scenario, schedule, WEIGHTS)

    assert m.total_grid_import_kwh == pytest.approx(2400.0)  # 100 kW x 24 h
    assert m.total_solar_generation_kwh == 0.0
    assert m.solar_utilized_kwh == 0.0
    assert m.renewable_self_consumption_ratio is None  # undefined without solar
    assert m.energy_cost_inr == pytest.approx(24_000.0)  # 2400 kWh x 10 INR
    assert m.carbon_emissions_kg == pytest.approx(1_200.0)  # 2400 kWh x 0.5 kg
    assert m.peak_grid_demand_kw == pytest.approx(100.0)
    assert m.demand_charge_inr == pytest.approx(1_500.0)  # 100 kW x 15 INR/kW
    assert m.total_billed_cost_inr == pytest.approx(25_500.0)  # 24000 + 1500
    assert m.total_electricity_cost_inr == m.total_billed_cost_inr  # compatibility alias
    assert m.carbon_penalty_inr == pytest.approx(2_400.0)  # 1200 kg x 2 INR/kg
    assert m.objective_value_inr == pytest.approx(27_900.0)  # 24000 + 1500 + 2400 + 0 wear
    assert m.battery_charged_kwh == 0.0 and m.battery_discharged_kwh == 0.0
    assert m.battery_wear_cost_inr == 0.0 and m.battery_equivalent_full_cycles == 0.0
    assert m.total_operating_cost_inr == pytest.approx(25_500.0)
    assert m.solar_share_of_consumption == 0.0  # no solar at all
    assert m.ev_energy_delivered_kwh == 0.0


def test_baseline_solar_metrics_with_curtailment():
    """Solar surplus of 300 kW for 3 h: battery absorbs 200 kW, 100 kW is curtailed."""
    solar = [0.0] * 24
    for h in (10, 11, 12):
        solar[h] = 400.0
    scenario = build_scenario(
        solar_generation_kw=solar,
        building_demand_kw=[100.0] * 24,
        battery={
            **IDEAL_BATTERY,
            "capacity_kwh": 1000.0,
            "initial_soc_fraction": 0.0,
            "max_charge_kw": 200.0,
        },
        ev=NO_EV,
    )
    # Keep the grid-charging windows away from midday so the battery is empty when the sun shines.
    policy = BaselinePolicy(
        battery_discharge_window=HourWindow(start_hour=20, end_hour=22),
        battery_charge_window=HourWindow(start_hour=22, end_hour=24),
    )
    schedule = simulate_baseline(scenario, policy)
    m = compute_metrics(scenario, schedule, WEIGHTS)

    assert schedule.battery_charge_kw[10:13] == pytest.approx([200.0] * 3)
    assert schedule.solar_curtailed_kw[10:13] == pytest.approx([100.0] * 3)
    assert schedule.grid_import_kw[10:13] == pytest.approx([0.0] * 3)
    assert m.total_solar_generation_kwh == pytest.approx(1200.0)
    assert m.solar_utilized_kwh == pytest.approx(900.0)  # 300 of 400 kW each hour is used
    assert m.solar_curtailed_kwh == pytest.approx(300.0)
    assert m.renewable_self_consumption_ratio == pytest.approx(0.75)
    assert validate_schedule(scenario, schedule) == []


def test_baseline_follows_its_documented_rules(default_scenario):
    policy = BaselinePolicy()
    s = simulate_baseline(default_scenario, policy)
    bat = default_scenario.battery
    charge, discharge = np.array(s.battery_charge_kw), np.array(s.battery_discharge_kw)

    # EV: plug in at hour 8 and charge at full power until 240 kWh are delivered.
    assert s.ev_charge_kw[8:12] == pytest.approx([60.0] * 4)
    assert sum(s.ev_charge_kw) == pytest.approx(240.0)
    assert sum(s.ev_charge_kw[:8]) == 0 and sum(s.ev_charge_kw[12:]) == 0

    # Battery: grid-charges only in the off-peak window, discharges only in the evening window.
    assert (charge[6:] == 0).all() and charge[:6].sum() > 0
    assert (discharge[:18] == 0).all() and (discharge[22:] == 0).all() and discharge.sum() > 0
    assert charge.max() <= bat.max_charge_kw and discharge.max() <= bat.max_discharge_kw
    assert max(s.battery_soc_kwh) == pytest.approx(bat.max_soc_kwh)  # filled overnight
    assert s.battery_soc_kwh[-1] == pytest.approx(bat.initial_soc_kwh)  # back to its start level


def test_baseline_is_physically_valid_and_within_grid_limit(default_scenario):
    schedule = simulate_baseline(default_scenario, BaselinePolicy())
    assert validate_schedule(default_scenario, schedule) == []
    assert max(schedule.grid_import_kw) <= default_scenario.grid.max_import_kw


def test_baseline_grid_charging_is_limited_by_the_grid_import_limit():
    # Night load is 210 kW at hour 0, so only 90 kW of headroom is left for charging.
    scenario = build_scenario(grid={"max_import_kw": 300.0})
    schedule = simulate_baseline(scenario, BaselinePolicy())
    assert schedule.battery_charge_kw[0] == pytest.approx(90.0)
    assert max(schedule.grid_import_kw[:6]) <= 300.0 + 1e-9


# ---- percentage-improvement arithmetic -------------------------------------------------

def test_compare_lower_is_better():
    better = compare(100.0, 80.0, lower_is_better=True)
    assert better.improvement_percent == pytest.approx(20.0)
    assert better.absolute_change == pytest.approx(-20.0)
    assert better.verdict == "improved"

    worse = compare(100.0, 120.0, lower_is_better=True)
    assert worse.improvement_percent == pytest.approx(-20.0)  # negative = worse, reported honestly
    assert worse.verdict == "worsened"


def test_compare_higher_is_better():
    assert compare(0.5, 0.6, lower_is_better=False).improvement_percent == pytest.approx(20.0)
    assert compare(0.6, 0.5, lower_is_better=False).verdict == "worsened"


def test_compare_handles_zero_baseline_and_no_change():
    zero = compare(0.0, 5.0, lower_is_better=True)
    assert zero.improvement_percent is None  # a percentage of zero is undefined
    assert zero.absolute_change == 5.0 and zero.verdict == "worsened"

    same = compare(50.0, 50.0 + 1e-12, lower_is_better=True)
    assert same.verdict == "unchanged"
