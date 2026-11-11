"""Tests of the MILP optimizer: constraints on the real solver output + analytic optima."""

import numpy as np
import pytest

from app.models.optimization import OptimizationRunRequest, OptimizationWeights, SolverOptions
from app.services.errors import InfeasibleScenarioError
from app.services.optimization_service import run_optimization
from app.services.optimizer import CURTAILMENT_TIEBREAK_INR_PER_KWH, optimize_schedule
from app.services.validation import validate_schedule
from scenario_helpers import IDEAL_BATTERY, IDLE_BATTERY, build_scenario, flat_scenario

TOL = 1e-6  # numerical tolerance for floating-point comparisons (kW / kWh)
EXACT = SolverOptions(mip_rel_gap=0.0)
PRICE_ONLY = OptimizationWeights(carbon_price_inr_per_kg=0.0, demand_charge_weight=0.0)


def run(scenario, weights=None):
    request = OptimizationRunRequest(
        scenario=scenario, weights=weights or OptimizationWeights(), solver=EXACT
    )
    return run_optimization(request)


def arrays(schedule):
    return {name: np.array(values) for name, values in schedule.model_dump().items()}


# ---- the default campus scenario: every constraint, checked on the real solver output --------

def test_default_scenario_solves_to_proven_optimality(default_run):
    assert default_run.solver.status == "optimal"
    assert default_run.solver.mip_gap == pytest.approx(0.0, abs=1e-9)
    assert "optimal" in default_run.solver.message.lower()


def test_optimized_schedule_is_feasible_by_independent_validation(default_scenario, default_run):
    problems = validate_schedule(
        default_scenario, default_run.optimized_schedule,
        terminal_soc_floor_kwh=default_run.solver.terminal_soc_floor_kwh, tol=TOL,
    )
    assert problems == []


def test_problem_size_matches_the_formulation(default_run):
    # Variables: grid, charge, discharge, EV, curtailment, mode (6 x 24) + 25 SOC values
    # + 1 peak = 170, of which 24 are binary. Constraints: balance, SOC dynamics, two
    # charge/discharge exclusion rows and peak (5 x 24) + 1 EV energy row = 121.
    assert default_run.solver.num_variables == 170
    assert default_run.solver.num_binary_variables == 24
    assert default_run.solver.num_constraints == 121


def test_battery_capacity_and_soc_limits_are_respected(default_scenario, default_run):
    bat = default_scenario.battery
    soc = arrays(default_run.optimized_schedule)["battery_soc_kwh"]
    assert (soc <= bat.capacity_kwh + TOL).all()
    assert (soc <= bat.max_soc_kwh + TOL).all()
    assert (soc >= bat.min_soc_kwh - TOL).all()


def test_battery_soc_follows_the_charge_discharge_dynamics(default_scenario, default_run):
    bat, s = default_scenario.battery, arrays(default_run.optimized_schedule)
    level = bat.initial_soc_kwh
    for t in range(24):
        level += bat.charge_efficiency * s["battery_charge_kw"][t]
        level -= s["battery_discharge_kw"][t] / bat.discharge_efficiency
        assert s["battery_soc_kwh"][t] == pytest.approx(level, abs=TOL)


def test_battery_power_limits_and_no_simultaneous_charge_discharge(default_scenario, default_run):
    bat, s = default_scenario.battery, arrays(default_run.optimized_schedule)
    assert (s["battery_charge_kw"] <= bat.max_charge_kw + TOL).all()
    assert (s["battery_discharge_kw"] <= bat.max_discharge_kw + TOL).all()
    assert (np.minimum(s["battery_charge_kw"], s["battery_discharge_kw"]) <= TOL).all()
    assert s["battery_charge_kw"].sum() > 0 and s["battery_discharge_kw"].sum() > 0  # it is used


def test_energy_balance_holds_in_every_hour(default_scenario, default_run):
    s = arrays(default_run.optimized_schedule)
    demand = np.array(default_scenario.building_demand_kw)
    supply = s["grid_import_kw"] + s["solar_used_kw"] + s["battery_discharge_kw"]
    use = demand + s["ev_charge_kw"] + s["battery_charge_kw"]
    np.testing.assert_allclose(supply, use, atol=TOL)
    solar = np.array(default_scenario.solar_generation_kw)
    np.testing.assert_allclose(s["solar_used_kw"] + s["solar_curtailed_kw"], solar, atol=TOL)
    assert (s["solar_used_kw"] >= -TOL).all() and (s["solar_curtailed_kw"] >= -TOL).all()


def test_ev_respects_power_limit_window_and_deadline(default_scenario, default_run):
    ev = default_scenario.ev
    power = arrays(default_run.optimized_schedule)["ev_charge_kw"]
    assert (power >= -TOL).all() and (power <= ev.max_charge_kw + TOL).all()
    assert np.abs(power[: ev.available_from_hour]).max() <= TOL  # nothing before arrival
    assert np.abs(power[ev.deadline_hour :]).max() <= TOL  # nothing after the deadline
    delivered_by_deadline = power[: ev.deadline_hour].sum()  # 1-hour steps: kW == kWh
    assert delivered_by_deadline == pytest.approx(ev.required_energy_kwh, abs=TOL)


def test_grid_import_is_within_limits(default_scenario, default_run):
    grid = arrays(default_run.optimized_schedule)["grid_import_kw"]
    assert (grid >= -TOL).all()
    assert (grid <= default_scenario.grid.max_import_kw + TOL).all()
    # The reported peak is the true maximum of the hourly imports.
    assert default_run.optimized_metrics.peak_grid_demand_kw == pytest.approx(grid.max(), abs=TOL)


def test_battery_ends_the_day_at_least_as_charged_as_it_started(default_scenario, default_run):
    final = default_run.optimized_schedule.battery_soc_kwh[-1]
    assert final >= default_scenario.battery.initial_soc_kwh - TOL
    assert final >= default_run.solver.terminal_soc_floor_kwh - TOL


def test_optimizer_is_never_worse_than_the_feasible_baseline_and_is_better_here(default_run):
    # The baseline is itself a feasible schedule, so a true optimum cannot be worse.
    b, o = default_run.baseline_metrics, default_run.optimized_metrics
    assert o.objective_value_inr <= b.objective_value_inr + 1e-4
    assert default_run.improvement.objective_value_inr.verdict == "improved"
    assert default_run.improvement.objective_value_inr.improvement_percent > 0


def test_solver_objective_matches_the_metrics_recomputed_from_the_schedule(default_run):
    curtailed = default_run.optimized_metrics.solar_curtailed_kwh
    expected = default_run.optimized_metrics.objective_value_inr
    expected += CURTAILMENT_TIEBREAK_INR_PER_KWH * curtailed
    assert default_run.solver.objective_value == pytest.approx(expected, rel=1e-6)


def test_metrics_are_computed_from_the_schedules(default_scenario, default_run):
    grid = np.array(default_run.optimized_schedule.grid_import_kw)
    tariff = np.array(default_scenario.tariff_inr_per_kwh)
    carbon = np.array(default_scenario.grid_carbon_kg_per_kwh)
    m = default_run.optimized_metrics
    assert m.total_grid_import_kwh == pytest.approx(grid.sum())
    assert m.energy_cost_inr == pytest.approx((grid * tariff).sum())
    assert m.carbon_emissions_kg == pytest.approx((grid * carbon).sum())
    assert m.ev_energy_delivered_kwh == pytest.approx(default_scenario.ev.required_energy_kwh)
    assert default_run.baseline_metrics.ev_energy_delivered_kwh == pytest.approx(
        default_scenario.ev.required_energy_kwh
    )


def test_every_worsened_metric_is_reported_as_a_warning(default_run):
    worsened = [n for n, c in default_run.improvement if c is not None and c.verdict == "worsened"]
    for name in worsened:
        assert any(f"'{name}'" in w for w in default_run.warnings), name
    improved = [n for n, c in default_run.improvement if c is not None and c.verdict != "worsened"]
    for name in improved:
        assert not any(f"'{name}'" in w for w in default_run.warnings), name


def test_the_run_is_deterministic(default_run):
    again = run_optimization()
    np.testing.assert_allclose(
        again.optimized_schedule.grid_import_kw, default_run.optimized_schedule.grid_import_kw, atol=TOL
    )
    assert again.optimized_metrics.objective_value_inr == pytest.approx(
        default_run.optimized_metrics.objective_value_inr
    )


# ---- analytic optima: the answer is derived by hand, then the solver must reproduce it ---------

def test_battery_arbitrage_reaches_the_hand_derived_optimum():
    """Flat 100 kW load, price 2 INR/kWh in hours 0-5 and 10 INR/kWh afterwards, a lossless
    100 kWh battery that starts at 50 kWh and must end the day at >= 50 kWh.

    Best plan: buy 50 kWh extra at 2 INR (charge 50 -> 100 kWh), use it at 10 INR to return to
    50 kWh. Saving = 50 kWh x (10 - 2) = 400 INR on a 19,200 INR day -> 18,800 INR exactly.
    """
    scenario = flat_scenario(
        tariff_inr_per_kwh=[2.0] * 6 + [10.0] * 18, battery=IDEAL_BATTERY
    )
    result = run(scenario, PRICE_ONLY)
    assert result.solver.status == "optimal"
    assert result.optimized_metrics.energy_cost_inr == pytest.approx(18_800.0, abs=0.01)
    assert result.optimized_metrics.battery_final_soc_kwh == pytest.approx(50.0, abs=TOL)
    # The cheap energy is bought in the cheap hours (cost-neutral extra cycling later is allowed).
    charge = np.array(result.optimized_schedule.battery_charge_kw)
    assert charge[:6].sum() >= 50.0 - TOL


def test_dropping_the_end_of_day_requirement_changes_the_optimum():
    """Without the end-of-day rule the battery may be emptied: charge 50 -> 100 at 2 INR and
    discharge all 100 kWh at 10 INR: 19,200 + 50*2 - 100*10 = 18,300 INR, ending at 0 kWh."""
    scenario = flat_scenario(
        tariff_inr_per_kwh=[2.0] * 6 + [10.0] * 18,
        battery={**IDEAL_BATTERY, "end_of_day_soc_at_least_initial": False},
    )
    result = run(scenario, PRICE_ONLY)
    assert result.optimized_metrics.energy_cost_inr == pytest.approx(18_300.0, abs=0.01)
    assert result.optimized_metrics.battery_final_soc_kwh == pytest.approx(0.0, abs=TOL)


def test_peak_shaving_reaches_the_hand_derived_minimum_peak():
    """Flat 100 kW load with a 200 kW spike at noon and a flat price: the lowest possible peak
    is the day's average load, 2500 kWh / 24 h = 104.1667 kW (a perfectly flat grid profile)."""
    demand = [100.0] * 24
    demand[12] = 200.0
    scenario = flat_scenario(
        building_demand_kw=demand, tariff_inr_per_kwh=[5.0] * 24, battery=IDEAL_BATTERY
    )
    result = run(scenario)
    assert result.optimized_metrics.peak_grid_demand_kw == pytest.approx(2500.0 / 24.0, abs=1e-3)
    assert result.baseline_metrics.peak_grid_demand_kw == pytest.approx(200.0)
    assert result.improvement.peak_grid_demand_kw.improvement_percent == pytest.approx(
        (200.0 - 2500.0 / 24.0) / 200.0 * 100.0, abs=0.01
    )


def test_ev_charging_moves_to_the_cheapest_hours():
    """120 kWh at <= 60 kW within hours 8-17: the two cheapest hours (13 and 14) must be chosen."""
    tariff = [10.0] * 24
    tariff[13] = tariff[14] = 1.0
    scenario = flat_scenario(
        tariff_inr_per_kwh=tariff, ev={"required_energy_kwh": 120.0}, battery=IDLE_BATTERY
    )
    result = run(scenario, PRICE_ONLY)
    ev = np.array(result.optimized_schedule.ev_charge_kw)
    assert ev[13] == pytest.approx(60.0, abs=TOL) and ev[14] == pytest.approx(60.0, abs=TOL)
    assert np.delete(ev, [13, 14]).max() <= TOL
    assert result.optimized_metrics.energy_cost_inr == pytest.approx(22_320.0, abs=0.01)
    # The plug-in-and-charge baseline charges at hours 8-9 at full price.
    assert result.baseline_metrics.energy_cost_inr == pytest.approx(22_200.0 + 120.0 * 10.0)


def test_optimizer_follows_the_weights():
    """The same feasible set, different objectives: each specialised optimum beats the default.

    Wear is set to zero here: it is an unweighted cost, so leaving it on would add a second
    objective term and break the exact "specialised optimum is no worse" argument.
    """
    scenario = build_scenario(battery={"wear_cost_inr_per_kwh": 0.0})
    default = run(scenario)
    carbon_only = run(scenario, OptimizationWeights(
        energy_cost_weight=0.0, carbon_price_inr_per_kg=100.0, demand_charge_weight=0.0))
    peak_only = run(scenario, OptimizationWeights(
        energy_cost_weight=0.0, carbon_price_inr_per_kg=0.0, demand_charge_weight=100.0))

    assert carbon_only.optimized_metrics.carbon_emissions_kg <= (
        default.optimized_metrics.carbon_emissions_kg + 1e-6)
    assert peak_only.optimized_metrics.peak_grid_demand_kw <= (
        default.optimized_metrics.peak_grid_demand_kw + 1e-6)
    assert peak_only.optimized_metrics.peak_grid_demand_kw < (
        default.baseline_metrics.peak_grid_demand_kw)


def test_solar_is_used_rather_than_curtailed_when_it_is_free_to_do_so():
    """With zero prices and carbon the only incentive is the tiny curtailment tie-breaker; the
    optimizer must still use every kWh of solar that the load can absorb."""
    scenario = build_scenario(
        tariff_inr_per_kwh=[0.0] * 24, grid_carbon_kg_per_kwh=[0.0] * 24,
    )
    result = run(scenario, PRICE_ONLY)
    assert result.optimized_metrics.solar_curtailed_kwh == pytest.approx(0.0, abs=1e-4)


# ---- infeasible scenarios are reported, never faked ---------------------------------------------

def test_infeasible_scenario_returns_no_schedule():
    scenario = build_scenario(grid={"max_import_kw": 100.0})
    outcome = optimize_schedule(scenario, OptimizationWeights(), EXACT, terminal_soc_floor_kwh=400.0)
    assert outcome.status == "infeasible"
    assert outcome.schedule is None and outcome.objective_value is None


def test_infeasible_scenario_raises_with_useful_diagnostics():
    scenario = build_scenario(grid={"max_import_kw": 100.0})
    with pytest.raises(InfeasibleScenarioError) as info:
        run_optimization(OptimizationRunRequest(scenario=scenario))
    assert "infeasible" in info.value.message.lower()
    assert any("Hour 17" in hint and "grid import limit" in hint for hint in info.value.diagnostics)


def test_unreachable_terminal_charge_is_relaxed_with_a_visible_warning(monkeypatch):
    """Orchestration logic: if the baseline's final charge cannot be matched, the requirement
    falls back to the initial charge and the response says so. The first solve is forced to
    report 'infeasible' (a stand-in); the second solve is the real solver."""
    from app.models.optimization import BaselinePolicy, HourWindow
    from app.services import optimization_service as service
    from app.services.optimizer import OptimizerOutcome

    real_optimize = service.optimize_schedule
    floors: list[float] = []

    def first_call_infeasible(scenario, weights, options, floor):
        floors.append(floor)
        if len(floors) == 1:
            return OptimizerOutcome("infeasible", "forced for test", None, None, None,
                                    0.0, 0.0, 170, 24, 121)
        return real_optimize(scenario, weights, options, floor)

    monkeypatch.setattr(service, "optimize_schedule", first_call_infeasible)
    # A one-hour discharge window leaves the baseline above its initial charge (~549 kWh).
    request = OptimizationRunRequest(
        baseline_policy=BaselinePolicy(
            battery_discharge_window=HourWindow(start_hour=18, end_hour=19))
    )
    result = service.run_optimization(request)

    assert floors[0] > floors[1] == pytest.approx(400.0)  # relaxed to the initial charge
    assert result.solver.status == "optimal"
    assert result.solver.terminal_soc_floor_kwh == pytest.approx(400.0)
    assert any("relaxed" in w for w in result.warnings)
