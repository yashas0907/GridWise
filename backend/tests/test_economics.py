"""Phase 3.1: billing is independent of objective weights; battery wear is costed consistently."""

import numpy as np
import pytest

from app.models.optimization import (
    BaselinePolicy,
    OptimizationRunRequest,
    OptimizationWeights,
    SolverOptions,
)
from app.services.baseline import simulate_baseline
from app.services.metrics import compute_metrics
from app.services.optimization_service import run_optimization
from scenario_helpers import IDEAL_BATTERY, IDLE_BATTERY, build_scenario, flat_scenario

TOL = 1e-6
EXACT = SolverOptions(mip_rel_gap=0.0)
# Only the energy price matters: no carbon steering, no peak steering.
ENERGY_ONLY = OptimizationWeights(carbon_price_inr_per_kg=0.0, demand_charge_weight=0.0)

BILL_AND_PHYSICAL_FIELDS = [
    "total_grid_import_kwh", "solar_utilized_kwh", "solar_share_of_consumption",
    "peak_grid_demand_kw", "energy_cost_inr", "demand_charge_inr", "total_billed_cost_inr",
    "total_electricity_cost_inr", "battery_charged_kwh", "battery_discharged_kwh",
    "battery_wear_cost_inr", "battery_equivalent_full_cycles", "total_operating_cost_inr",
    "carbon_emissions_kg",
]
WEIGHT_VARIANTS = [
    OptimizationWeights(),
    OptimizationWeights(energy_cost_weight=0.0, demand_charge_weight=0.0, carbon_price_inr_per_kg=0.0),
    OptimizationWeights(energy_cost_weight=7.0, demand_charge_weight=50.0, carbon_price_inr_per_kg=500.0),
]


def run(scenario=None, weights=None):
    return run_optimization(OptimizationRunRequest(
        scenario=scenario, weights=weights or OptimizationWeights(), solver=EXACT))


# ---- 1. billing never depends on objective weights ---------------------------------------------

def test_weights_do_not_change_any_bill_metric_for_a_fixed_schedule(default_scenario):
    schedule = simulate_baseline(default_scenario, BaselinePolicy())
    results = [compute_metrics(default_scenario, schedule, w) for w in WEIGHT_VARIANTS]
    for field in BILL_AND_PHYSICAL_FIELDS:
        values = [getattr(m, field) for m in results]
        assert values == pytest.approx([values[0]] * len(values)), field
    # Weights are allowed to change exactly these two fields.
    assert len({round(m.objective_value_inr, 6) for m in results}) == len(results)
    assert results[1].carbon_penalty_inr == 0.0


@pytest.mark.parametrize("weights", WEIGHT_VARIANTS, ids=["default", "all-zero", "extreme"])
def test_reported_bill_follows_the_billing_formula_whatever_the_weights(default_scenario, weights):
    result = run(None, weights)
    for schedule, metrics in ((result.baseline_schedule, result.baseline_metrics),
                              (result.optimized_schedule, result.optimized_metrics)):
        grid = np.array(schedule.grid_import_kw)
        tariff = np.array(default_scenario.tariff_inr_per_kwh)
        energy = float((tariff * grid).sum())
        demand = default_scenario.billing.demand_charge_inr_per_kw * grid.max()
        assert metrics.energy_cost_inr == pytest.approx(energy)
        assert metrics.demand_charge_inr == pytest.approx(demand)  # 15 INR/kW even at weight 0
        assert metrics.total_billed_cost_inr == pytest.approx(energy + demand)
        assert metrics.total_electricity_cost_inr == metrics.total_billed_cost_inr


def test_baseline_bill_is_identical_for_all_weights():
    bills = {round(run(None, w).baseline_metrics.total_billed_cost_inr, 6) for w in WEIGHT_VARIANTS}
    assert len(bills) == 1


def test_changing_the_billing_setting_changes_the_bill():
    cheap = run(build_scenario(billing={"demand_charge_inr_per_kw": 15.0}))
    pricey = run(build_scenario(billing={"demand_charge_inr_per_kw": 30.0}))
    # The baseline schedule ignores prices, so its demand charge doubles exactly.
    assert pricey.baseline_metrics.demand_charge_inr == pytest.approx(
        2 * cheap.baseline_metrics.demand_charge_inr)
    assert pricey.baseline_metrics.energy_cost_inr == pytest.approx(cheap.baseline_metrics.energy_cost_inr)


def test_the_removed_weight_field_gets_a_helpful_error(client):
    response = client.post("/api/optimization/run",
                           json={"weights": {"peak_demand_charge_inr_per_kw": 15}})
    assert response.status_code == 422
    message = response.json()["detail"][0]["msg"]
    assert "scenario.billing.demand_charge_inr_per_kw" in message
    assert "demand_charge_weight" in message


# ---- 2. battery wear: same convention for both schedules ----------------------------------------

def test_wear_is_charged_to_both_schedules_with_the_half_and_half_convention(default_run):
    rate = 3.0  # default assumption, INR per kWh cycled
    for m in (default_run.baseline_metrics, default_run.optimized_metrics):
        assert m.battery_charged_kwh > 0 and m.battery_discharged_kwh > 0
        expected = rate / 2 * (m.battery_charged_kwh + m.battery_discharged_kwh)
        assert m.battery_wear_cost_inr == pytest.approx(expected)
        assert m.total_operating_cost_inr == pytest.approx(m.total_billed_cost_inr + expected)
        # Default weights are all 1: objective = bill + carbon penalty + wear.
        assert m.objective_value_inr == pytest.approx(
            m.energy_cost_inr + m.demand_charge_inr + m.carbon_penalty_inr + expected)
    assert default_run.improvement.battery_wear_cost_inr.baseline == pytest.approx(
        default_run.baseline_metrics.battery_wear_cost_inr)


def test_baseline_wear_and_cycles_match_hand_calculation(default_scenario):
    """Baseline fills 400 -> 760 kWh overnight (charge = 360/0.95 kWh at the bus) and returns
    to 400 kWh in the evening (discharge = 360 x 0.95 = 342 kWh at the bus)."""
    m = compute_metrics(default_scenario, simulate_baseline(default_scenario, BaselinePolicy()),
                        OptimizationWeights())
    charged, discharged = 360 / 0.95, 360 * 0.95
    assert m.battery_charged_kwh == pytest.approx(charged)
    assert m.battery_discharged_kwh == pytest.approx(discharged)
    assert m.battery_wear_cost_inr == pytest.approx(1.5 * (charged + discharged))  # ~1081.42 INR
    assert m.battery_equivalent_full_cycles == pytest.approx((charged + discharged) / 1600)


def test_wear_is_never_billed():
    no_wear = run(build_scenario(battery={"wear_cost_inr_per_kwh": 0.0}))
    with_wear = run(build_scenario(battery={"wear_cost_inr_per_kwh": 3.0}))
    # Same baseline schedule, so the bill is identical; only the operating cost differs.
    assert with_wear.baseline_metrics.total_billed_cost_inr == pytest.approx(
        no_wear.baseline_metrics.total_billed_cost_inr)
    assert with_wear.baseline_metrics.total_operating_cost_inr > (
        no_wear.baseline_metrics.total_operating_cost_inr)


# ---- 3. arbitrage only when the price spread covers losses + wear (hand-derived) ---------------

def lossless_arbitrage(wear: float):
    """Price 8 INR/kWh in hours 0-5 and 10 afterwards (spread 2), lossless 100 kWh battery
    starting at 50 kWh: moving 50 kWh saves 50 x 2 = 100 INR and costs 50 x wear."""
    return run(flat_scenario(tariff_inr_per_kwh=[8.0] * 6 + [10.0] * 18,
                             battery={**IDEAL_BATTERY, "wear_cost_inr_per_kwh": wear}),
               ENERGY_ONLY)


def test_lossless_arbitrage_happens_when_spread_exceeds_wear():
    r = lossless_arbitrage(1.9)
    m = r.optimized_metrics
    assert m.battery_charged_kwh == pytest.approx(50.0, abs=TOL)
    assert m.battery_discharged_kwh == pytest.approx(50.0, abs=TOL)
    assert m.energy_cost_inr == pytest.approx(22_800.0 - 100.0, abs=0.01)
    assert m.battery_wear_cost_inr == pytest.approx(0.95 * 100.0)  # 1.9/2 x (50 + 50)
    assert m.battery_equivalent_full_cycles == pytest.approx(0.5)  # 100 kWh / (2 x 100 kWh)
    assert m.objective_value_inr == pytest.approx(22_700.0 + 95.0, abs=0.01)


def test_lossless_arbitrage_disappears_when_wear_exceeds_spread():
    m = lossless_arbitrage(2.1).optimized_metrics
    assert m.battery_charged_kwh <= TOL and m.battery_discharged_kwh <= TOL
    assert m.energy_cost_inr == pytest.approx(22_800.0, abs=0.01)
    assert m.battery_wear_cost_inr == pytest.approx(0.0, abs=1e-5)


def lossy_arbitrage(wear: float):
    """Same prices, 95% charge and discharge efficiency. Per kWh bought at 8 INR the battery
    returns 0.9025 kWh worth 10 INR: margin 9.025 - 8 = 1.025 INR, and wear costs
    wear/2 x (1 + 0.9025). Break-even wear = 2 x 1.025 / 1.9025 = 1.0775 INR/kWh."""
    battery = {**IDEAL_BATTERY, "charge_efficiency": 0.95, "discharge_efficiency": 0.95,
               "wear_cost_inr_per_kwh": wear}
    return run(flat_scenario(tariff_inr_per_kwh=[8.0] * 6 + [10.0] * 18, battery=battery),
               ENERGY_ONLY)


def test_lossy_arbitrage_happens_just_below_the_break_even_wear():
    m = lossy_arbitrage(1.0).optimized_metrics
    # Fill 50 -> 100 kWh: 50/0.95 kWh bought; 50 x 0.95 kWh delivered when returning to 50.
    assert m.battery_charged_kwh == pytest.approx(50 / 0.95, abs=1e-4)
    assert m.battery_discharged_kwh == pytest.approx(50 * 0.95, abs=1e-4)


@pytest.mark.parametrize("wear", [1.2, 3.0])
def test_lossy_arbitrage_disappears_above_the_break_even_wear(wear):
    m = lossy_arbitrage(wear).optimized_metrics
    assert m.battery_charged_kwh <= TOL and m.battery_discharged_kwh <= TOL


def test_lossy_arbitrage_is_unprofitable_even_without_wear_if_spread_is_too_small():
    """Spread 8 -> 8.8: 0.9025 x 8.8 = 7.94 < 8, so losses alone kill the arbitrage."""
    battery = {**IDEAL_BATTERY, "charge_efficiency": 0.95, "discharge_efficiency": 0.95}
    r = run(flat_scenario(tariff_inr_per_kwh=[8.0] * 6 + [8.8] * 18, battery=battery), ENERGY_ONLY)
    assert r.optimized_metrics.battery_charged_kwh <= TOL


# ---- 4. throughput falls as wear rises ------------------------------------------------------------

def test_battery_throughput_never_increases_with_wear_cost():
    """For exact optima, raising the price of throughput cannot raise throughput
    ((w2 - w1)(T1 - T2) >= 0). Checked on the default campus scenario."""
    throughput = []
    for wear in (0.0, 1.0, 2.0, 3.0, 5.0, 8.0, 20.0):
        m = run(build_scenario(battery={"wear_cost_inr_per_kwh": wear})).optimized_metrics
        throughput.append(m.battery_charged_kwh + m.battery_discharged_kwh)
    for higher_wear, lower_wear in zip(throughput[1:], throughput[:-1]):
        assert higher_wear <= lower_wear + 0.5  # kWh; slack for solver tolerances
    assert throughput[-1] < throughput[0]


# ---- 5. baseline feasibility flag -----------------------------------------------------------------

def test_default_baseline_is_reported_feasible(default_run):
    assert default_run.baseline_feasible is True
    assert default_run.baseline_violations == []


def test_baseline_that_breaks_the_grid_limit_is_reported_infeasible():
    # The fixed rules import 467.8 kW at hour 17; a 450 kW limit is broken by the baseline only.
    r = run(build_scenario(grid={"max_import_kw": 450.0}))
    assert r.baseline_feasible is False
    assert any("grid limit" in v for v in r.baseline_violations)
    assert any("infeasible reference" in w for w in r.warnings)
    assert r.solver.status == "optimal"  # the optimizer still finds a schedule that respects it
    assert r.optimized_metrics.peak_grid_demand_kw <= 450.0 + TOL


def test_baseline_feasibility_is_in_the_api_response(client):
    data = client.post("/api/optimization/run").json()
    assert data["baseline_feasible"] is True and data["baseline_violations"] == []


# ---- 6. new metric definitions ---------------------------------------------------------------------

def test_solar_share_of_consumption_definition():
    """Constant 50 kW solar against a 100 kW load: the grid supplies the other 50 kW."""
    scenario = flat_scenario(solar_generation_kw=[50.0] * 24, battery=IDLE_BATTERY)
    m = run(scenario).baseline_metrics
    assert m.solar_utilized_kwh == pytest.approx(1200.0)
    assert m.total_grid_import_kwh == pytest.approx(1200.0)
    assert m.solar_share_of_consumption == pytest.approx(0.5)  # 1200 / (1200 + 1200)
    assert m.renewable_self_consumption_ratio == pytest.approx(1.0)


def test_solar_share_counts_battery_losses_in_the_denominator(default_run):
    for m in (default_run.baseline_metrics, default_run.optimized_metrics):
        assert m.solar_share_of_consumption == pytest.approx(
            m.solar_utilized_kwh / (m.solar_utilized_kwh + m.total_grid_import_kwh))
        assert 0.0 <= m.solar_share_of_consumption <= 1.0


def test_equivalent_full_cycles_use_nameplate_capacity(default_run, default_scenario):
    capacity = default_scenario.battery.capacity_kwh
    for m in (default_run.baseline_metrics, default_run.optimized_metrics):
        assert m.battery_equivalent_full_cycles == pytest.approx(
            (m.battery_charged_kwh + m.battery_discharged_kwh) / (2 * capacity))


# ---- 7. assumptions are labelled for the frontend ---------------------------------------------------

def test_assumptions_are_listed_and_labelled(default_run):
    by_name = {a.name: a for a in default_run.assumptions}
    assert by_name["demand_charge_inr_per_kw"].value == 15.0
    assert by_name["demand_charge_inr_per_kw"].kind == "billing_assumption"
    wear = by_name["battery_wear_cost_inr_per_kwh"]
    assert wear.value == 3.0 and wear.kind == "cost_assumption"
    assert "NOT a verified market price" in wear.description
    assert by_name["carbon_price_inr_per_kg"].kind == "objective_only"
    assert "synthetic" in by_name["scenario_data"].description


def test_user_scenario_is_not_described_as_the_synthetic_default():
    r = run(build_scenario(name="My campus"))
    data = {a.name: a for a in r.assumptions}["scenario_data"]
    assert "User-provided" in data.description


def test_openapi_labels_the_assumptions(client):
    schemas = client.get("/openapi.json").json()["components"]["schemas"]

    def description(model: str, field: str) -> str:
        # FastAPI may split a model into "<Name>-Input" / "<Name>-Output" schemas.
        matches = [s for name, s in schemas.items() if name.split("-")[0] == model]
        assert matches, model
        return matches[0]["properties"][field]["description"]

    assert "SIMULATION ASSUMPTION" in description("BillingSpec", "demand_charge_inr_per_kw")
    assert "NOT a verified market price" in description("BatterySpec", "wear_cost_inr_per_kwh")
    assert "OBJECTIVE-ONLY" in description("OptimizationWeights", "carbon_price_inr_per_kg")
