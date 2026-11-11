"""Phase 3.2: resilience engine - outages, solar disruption, load priority, unserved energy.

Analytic tests derive the exact answer by hand; preset tests check properties that must hold
for ANY correct solution (never a hard-coded result).
"""

import numpy as np
import pytest
from pydantic import ValidationError

from app.models.optimization import OptimizationRunRequest, OptimizationWeights, SolverOptions
from app.models.scenario import CampusScenario
from app.services.baseline import simulate_baseline
from app.models.optimization import BaselinePolicy
from app.services.optimization_service import run_optimization
from app.services.scenario_presets import PRESETS, build_preset
from app.services.validation import validate_schedule
from scenario_helpers import IDEAL_BATTERY, IDLE_BATTERY, build_scenario, flat_scenario

TOL = 1e-6
EXACT = SolverOptions(mip_rel_gap=0.0)
PRESET_IDS = list(PRESETS)


def outage(*hours: int) -> list[bool]:
    return [h not in hours for h in range(24)]


def resilient_flat(outage_hours=(), **changes):
    """Flat day: 100 kW building demand split 50 kW critical / 50 kW flexible, no solar,
    price 10 INR/kWh, load shedding allowed."""
    base = {
        "grid": {"availability": outage(*outage_hours)},
        "resilience": {"allow_load_shedding": True, "critical_load_fraction": 0.5},
    }
    base.update(changes)
    return flat_scenario(**base)


def run(scenario=None, preset=None, weights=None):
    return run_optimization(OptimizationRunRequest(
        scenario=scenario, preset=preset, weights=weights or OptimizationWeights(), solver=EXACT))


@pytest.fixture(scope="module")
def preset_runs():
    return {pid: run(preset=pid) for pid in PRESET_IDS}


def arr(schedule, name):
    return np.array(getattr(schedule, name))


# ---- 1-2. grid availability ----------------------------------------------------------------------

def test_grid_import_is_exactly_zero_in_every_outage_hour(preset_runs):
    for pid, r in preset_runs.items():
        down = r.resilience.scenario.outage_hour_indices
        for schedule in (r.baseline_schedule, r.optimized_schedule):
            grid = arr(schedule, "grid_import_kw")
            assert all(grid[h] == 0.0 for h in down), pid  # exactly, not approximately


def test_grid_import_still_works_in_available_hours():
    r = run(resilient_flat(outage_hours=(20, 21, 22, 23), battery=IDEAL_BATTERY))
    grid = arr(r.optimized_schedule, "grid_import_kw")
    # Before the outage the grid carries the 100 kW load (plus any battery pre-charging).
    assert grid[:20].min() >= 100.0 - TOL
    assert (grid[20:] == 0.0).all()
    assert r.resilience.scenario.outage_hours == 4
    assert r.resilience.scenario.grid_available_hours == 20


# ---- 3-6. priority and unserved energy (analytic) -------------------------------------------------

def test_critical_priority_with_a_lossless_battery_matches_hand_calculation():
    """4-hour outage (hours 20-23) of a 50 kW critical + 50 kW flexible load. The 100 kWh
    battery can be full when the outage starts, so at most 100 kWh can be supplied:
      critical unserved = 4 x 50 - 100 = 100 kWh, flexible unserved = 4 x 50 = 200 kWh,
    and the battery ends empty (50 kWh short of its end-of-day requirement) because serving
    critical load ranks above refilling the battery."""
    r = run(resilient_flat(outage_hours=(20, 21, 22, 23), battery=IDEAL_BATTERY))
    o = r.resilience.optimized
    s = r.optimized_schedule
    assert r.solver.status == "optimal" and r.solver.method == "lexicographic"
    assert o.unserved_critical_energy_kwh == pytest.approx(100.0, abs=1e-4)
    assert o.unserved_flexible_energy_kwh == pytest.approx(200.0, abs=1e-4)
    assert arr(s, "flexible_served_kw")[20:].max() <= TOL  # no flexible load before critical
    assert o.battery_energy_delivered_during_outages_kwh == pytest.approx(100.0, abs=1e-4)
    assert o.battery_final_soc_kwh == pytest.approx(0.0, abs=1e-4)
    assert o.terminal_soc_shortfall_kwh == pytest.approx(50.0, abs=1e-4)
    assert o.resilience_status == "critical_load_at_risk"
    # Stage optima are the hand-derived numbers.
    stage = {st.name: st.objective_value for st in r.solver.priority_stages}
    assert stage["critical_load"] == pytest.approx(100.0, abs=1e-4)
    assert stage["non_critical_load"] == pytest.approx(200.0, abs=1e-4)
    assert stage["end_of_day_battery"] == pytest.approx(50.0, abs=1e-4)


def test_battery_efficiency_limits_what_reaches_the_load():
    """Same outage, 95 % / 95 % efficiency: a full 100 kWh battery delivers 95 kWh, so
    critical unserved = 200 - 95 = 105 kWh."""
    battery = {**IDEAL_BATTERY, "charge_efficiency": 0.95, "discharge_efficiency": 0.95}
    r = run(resilient_flat(outage_hours=(20, 21, 22, 23), battery=battery))
    assert r.resilience.optimized.unserved_critical_energy_kwh == pytest.approx(105.0, abs=1e-4)
    assert r.resilience.optimized.battery_energy_delivered_during_outages_kwh == pytest.approx(95.0, abs=1e-4)


def test_reactive_baseline_matches_hand_calculation_and_loses_more_critical_load():
    """Baseline: fills to 100 kWh overnight, discharges 50 kWh at 18:00 (normal evening rule,
    down to its 50 kWh reserve), then backs up the outage with the remaining 50 kWh:
    critical unserved = 200 - 50 = 150 kWh. Foresight lets the optimizer save 50 kWh more."""
    r = run(resilient_flat(outage_hours=(20, 21, 22, 23), battery=IDEAL_BATTERY))
    b = r.resilience.baseline
    assert b.unserved_critical_energy_kwh == pytest.approx(150.0, abs=1e-4)
    assert b.unserved_flexible_energy_kwh == pytest.approx(200.0, abs=1e-4)
    assert r.baseline_feasible
    assert r.improvement.unserved_critical_energy_kwh.verdict == "improved"


def test_flexible_load_is_curtailed_so_that_critical_load_is_protected():
    """2-hour outage: the full 100 kWh battery covers exactly the 2 x 50 kWh critical load;
    all 100 kWh of flexible load in those hours is curtailed."""
    r = run(resilient_flat(outage_hours=(20, 21), battery=IDEAL_BATTERY))
    o = r.resilience.optimized
    assert o.unserved_critical_energy_kwh == pytest.approx(0.0, abs=1e-4)
    assert o.unserved_flexible_energy_kwh == pytest.approx(100.0, abs=1e-4)
    assert o.resilience_status == "critical_load_protected"
    assert arr(r.optimized_schedule, "critical_served_kw")[20:22] == pytest.approx([50.0, 50.0], abs=1e-4)
    # The grid comes back at 22:00, so the battery is refilled to its end-of-day requirement.
    assert o.terminal_soc_shortfall_kwh == pytest.approx(0.0, abs=1e-4)


def test_unserved_energy_metrics_have_the_documented_denominators():
    r = run(resilient_flat(outage_hours=(20, 21, 22, 23), battery=IDEAL_BATTERY))
    o, summary = r.resilience.optimized, r.resilience.scenario
    assert summary.critical_demand_kwh == pytest.approx(1200.0)  # 24 h x 50 kW
    assert summary.flexible_demand_kwh == pytest.approx(1200.0)
    assert summary.total_load_kwh == pytest.approx(2400.0)  # no EV requirement
    assert o.critical_load_served_percentage == pytest.approx(100 * 1100 / 1200, abs=1e-5)
    assert o.flexible_load_served_percentage == pytest.approx(100 * 1000 / 1200, abs=1e-5)
    assert o.total_load_served_percentage == pytest.approx(100 * 2100 / 2400, abs=1e-5)
    assert o.total_unserved_energy_kwh == pytest.approx(300.0, abs=1e-4)
    # 200 INR/kWh x 100 kWh critical + 20 INR/kWh x 200 kWh flexible (assumptions)
    assert o.unserved_energy_penalty_inr == pytest.approx(24_000.0, abs=0.05)
    hours_lost = int((arr(r.optimized_schedule, "critical_unserved_kw") > 1e-4).sum())
    assert o.critical_loss_of_load_hours == hours_lost
    assert o.critical_load_reliability == pytest.approx((24 - hours_lost) / 24)


def test_served_plus_unserved_always_equals_demand(preset_runs):
    for pid, r in preset_runs.items():
        scenario = r.scenario
        for s in (r.baseline_schedule, r.optimized_schedule):
            np.testing.assert_allclose(arr(s, "critical_served_kw") + arr(s, "critical_unserved_kw"),
                                       scenario.critical_demand_kw, atol=1e-6, err_msg=pid)
            np.testing.assert_allclose(arr(s, "flexible_served_kw") + arr(s, "flexible_unserved_kw"),
                                       scenario.flexible_demand_kw, atol=1e-6, err_msg=pid)
        np.testing.assert_allclose(
            np.array(scenario.critical_demand_kw) + np.array(scenario.flexible_demand_kw),
            scenario.building_demand_kw, atol=1e-9)


# ---- 7. energy balance ---------------------------------------------------------------------------

def test_energy_balance_uses_served_load_only(preset_runs):
    for pid, r in preset_runs.items():
        for s in (r.baseline_schedule, r.optimized_schedule):
            supply = arr(s, "grid_import_kw") + arr(s, "solar_used_kw") + arr(s, "battery_discharge_kw")
            use = (arr(s, "critical_served_kw") + arr(s, "flexible_served_kw")
                   + arr(s, "ev_charge_kw") + arr(s, "battery_charge_kw"))
            np.testing.assert_allclose(supply, use, atol=1e-6, err_msg=pid)


# ---- 8. solar multiplier -------------------------------------------------------------------------

def test_solar_multiplier_reduces_the_solar_the_optimizer_may_use():
    multiplier = [1.0] * 24
    multiplier[11], multiplier[12] = 0.5, 0.0
    scenario = build_scenario(solar_multiplier=multiplier)
    r = run(scenario)
    forecast = np.array(scenario.solar_generation_kw)
    available = forecast * np.array(multiplier)
    s = r.optimized_schedule
    assert s.solar_used_kw[12] == 0.0 and s.solar_curtailed_kw[12] == 0.0
    np.testing.assert_allclose(arr(s, "solar_used_kw") + arr(s, "solar_curtailed_kw"), available, atol=1e-6)
    assert r.resilience.scenario.solar_generation_available_kwh == pytest.approx(available.sum())
    assert r.resilience.scenario.solar_generation_forecast_kwh == pytest.approx(forecast.sum())
    assert r.optimized_metrics.total_solar_generation_kwh == pytest.approx(available.sum())


def test_solar_disruption_preset_is_fully_served_but_buys_more_grid_energy(preset_runs):
    normal, disrupted = preset_runs["normal_day"], preset_runs["solar_disruption"]
    summary = disrupted.resilience.scenario
    assert summary.solar_generation_available_kwh < summary.solar_generation_forecast_kwh
    assert disrupted.resilience.optimized.resilience_status == "fully_served"
    assert disrupted.optimized_metrics.total_grid_import_kwh > normal.optimized_metrics.total_grid_import_kwh
    assert disrupted.optimized_metrics.total_billed_cost_inr > normal.optimized_metrics.total_billed_cost_inr


# ---- 9-11. battery under outages -------------------------------------------------------------------

def test_battery_soc_stays_within_limits_during_outages(preset_runs):
    for pid, r in preset_runs.items():
        bat = r.scenario.battery
        for s in (r.baseline_schedule, r.optimized_schedule):
            soc = arr(s, "battery_soc_kwh")
            assert soc.min() >= bat.min_soc_kwh - 1e-6 and soc.max() <= bat.max_soc_kwh + 1e-6, pid
            assert (np.minimum(arr(s, "battery_charge_kw"), arr(s, "battery_discharge_kw")) <= 1e-6).all()


def test_battery_wear_is_charged_for_both_schedules_in_outage_presets(preset_runs):
    for pid in ("extended_grid_failure", "combined_extreme_stress"):
        r = preset_runs[pid]
        rate = r.scenario.battery.wear_cost_inr_per_kwh
        for m in (r.baseline_metrics, r.optimized_metrics):
            assert m.battery_wear_cost_inr == pytest.approx(
                rate / 2 * (m.battery_charged_kwh + m.battery_discharged_kwh))


# ---- 12. EV honesty -----------------------------------------------------------------------------

def test_ev_shortfall_is_reported_when_an_outage_covers_the_whole_ev_window():
    """No battery, no solar, outage over the whole EV window (hours 8-17): nothing can be
    delivered, and the response says so instead of pretending."""
    r = run(resilient_flat(outage_hours=tuple(range(8, 18)), ev={"required_energy_kwh": 120.0}))
    o = r.resilience.optimized
    assert o.ev_unserved_energy_kwh == pytest.approx(120.0, abs=1e-4)
    assert sum(r.optimized_schedule.ev_charge_kw) <= TOL
    assert o.unserved_critical_energy_kwh == pytest.approx(10 * 50.0, abs=1e-4)
    assert any("EV requirement not met" in w for w in r.warnings)


def test_ev_charges_before_the_outage_when_that_is_possible():
    """Outage 10-17: the EV can still take 2 x 60 = 120 kWh at 08:00-10:00."""
    r = run(resilient_flat(outage_hours=tuple(range(10, 18)), ev={"required_energy_kwh": 120.0}))
    assert r.resilience.optimized.ev_unserved_energy_kwh == pytest.approx(0.0, abs=1e-4)
    assert r.optimized_schedule.ev_charge_kw[8:10] == pytest.approx([60.0, 60.0], abs=1e-4)


def test_ev_is_never_served_at_the_expense_of_critical_load():
    """Outage 8-9 with the battery full (100 kWh): exactly enough for the 2 x 50 kWh critical
    load. A hard EV deadline would have forced critical load to be shed; the EV is
    non-critical, so it is the EV that goes short."""
    ev = {"required_energy_kwh": 100.0, "max_charge_kw": 50.0, "available_from_hour": 8, "deadline_hour": 10}
    r = run(resilient_flat(outage_hours=(8, 9), battery=IDEAL_BATTERY, ev=ev))
    o = r.resilience.optimized
    assert o.unserved_critical_energy_kwh == pytest.approx(0.0, abs=1e-4)
    assert o.ev_unserved_energy_kwh == pytest.approx(100.0, abs=1e-4)
    assert o.resilience_status == "critical_load_protected"


def test_ev_shortfall_is_impossible_when_load_shedding_is_disabled(client):
    """Shedding disabled = Phase 3.1 rules: an outage that makes the EV requirement (and the
    load) impossible is reported as infeasible, not silently relaxed."""
    scenario = build_scenario(grid={"availability": outage(*range(8, 18))}, battery=IDLE_BATTERY)
    response = client.post("/api/optimization/run", json={"scenario": scenario.model_dump(mode="json")})
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "optimization_infeasible"


# ---- 13-16. presets --------------------------------------------------------------------------------

def test_every_preset_solves_optimally_and_passes_independent_validation(preset_runs):
    for pid, r in preset_runs.items():
        assert r.solver.status == "optimal" and r.solver.proven_optimal, pid
        assert r.solver.method == "lexicographic"
        assert [st.name for st in r.solver.priority_stages] == [
            "critical_load", "non_critical_load", "end_of_day_battery", "economic"]
        assert r.validation.optimized_schedule_valid
        floor = r.solver.terminal_soc_floor_kwh
        assert validate_schedule(r.scenario, r.optimized_schedule, terminal_soc_floor_kwh=floor) == []


def test_normal_day_preset_reproduces_the_phase_3_1_optimum(preset_runs):
    """Resilience mode must not change a day on which nothing needs to be shed."""
    single_stage = run(None)
    a = preset_runs["normal_day"]
    assert a.resilience.optimized.resilience_status == "fully_served"
    assert a.optimized_metrics.objective_value_inr == pytest.approx(
        single_stage.optimized_metrics.objective_value_inr, rel=1e-7)
    assert a.optimized_metrics.total_billed_cost_inr == pytest.approx(
        single_stage.optimized_metrics.total_billed_cost_inr, rel=1e-6)


def test_short_evening_outage_keeps_critical_load_protected(preset_runs):
    r = preset_runs["evening_grid_failure"]
    assert r.resilience.scenario.outage_hour_indices == [18, 19, 20]
    assert r.resilience.optimized.unserved_critical_energy_kwh == pytest.approx(0.0, abs=1e-4)


def test_baseline_end_of_day_shortfall_is_flagged_as_an_unfair_cost_comparison(preset_runs):
    """In the evening outage the reactive baseline ends with an emptier battery than required,
    which makes its bill look cheaper; the response must say so."""
    r = preset_runs["evening_grid_failure"]
    if r.resilience.baseline.terminal_soc_shortfall_kwh > 1e-4:
        assert any("used stored energy without replacing it" in w for w in r.warnings)
    for pid, other in preset_runs.items():
        if other.resilience.baseline.terminal_soc_shortfall_kwh <= 1e-4:
            assert not any("used stored energy without replacing it" in w for w in other.warnings), pid


def test_optimizer_never_leaves_more_critical_load_unserved_than_the_baseline(preset_runs):
    """The baseline is a feasible schedule of the same model, so the stage-1 optimum can only be
    lower or equal. (Proof of priority on real scenarios, not a hard-coded result.)"""
    for pid, r in preset_runs.items():
        assert r.baseline_feasible, pid
        assert (r.resilience.optimized.unserved_critical_energy_kwh
                <= r.resilience.baseline.unserved_critical_energy_kwh + 1e-5), pid


def test_combined_stress_cannot_claim_critical_load_was_served(preset_runs):
    """Physics lower bound: in an outage hour no schedule can serve more critical load than
    available solar + the battery's power limit. The engine must report at least that much
    critical energy as unserved, and therefore 'critical_load_at_risk'."""
    r = preset_runs["combined_extreme_stress"]
    s = r.scenario
    down = ~np.array(s.grid.availability)
    shortfall = np.array(s.critical_demand_kw) - np.array(s.available_solar_kw) - s.battery.max_discharge_kw
    lower_bound = float(np.clip(shortfall[down], 0, None).sum())
    assert lower_bound > 0
    assert r.resilience.optimized.unserved_critical_energy_kwh >= lower_bound - 1e-6
    assert r.resilience.optimized.resilience_status == "critical_load_at_risk"
    assert r.resilience.optimized.critical_load_served_percentage < 100.0


def test_extended_outage_uses_battery_and_solar_during_the_outage(preset_runs):
    r = preset_runs["extended_grid_failure"]
    o = r.resilience.optimized
    assert r.resilience.scenario.outage_hours == 8
    assert o.battery_energy_delivered_during_outages_kwh > 0
    assert o.solar_energy_used_during_outages_kwh > 0


def test_hours_with_critical_shortfall_divert_nothing_to_lower_priorities(preset_runs):
    for pid, r in preset_runs.items():
        s = r.optimized_schedule
        short = arr(s, "critical_unserved_kw") > 1e-5
        assert (arr(s, "flexible_served_kw")[short] <= 1e-5).all(), pid
        assert (arr(s, "ev_charge_kw")[short] <= 1e-5).all(), pid
        assert (arr(s, "solar_curtailed_kw")[short] <= 1e-5).all(), pid


def test_presets_are_deterministic(preset_runs):
    for pid in ("evening_grid_failure", "combined_extreme_stress"):
        again = run(preset=pid)
        np.testing.assert_allclose(again.optimized_schedule.grid_import_kw,
                                   preset_runs[pid].optimized_schedule.grid_import_kw, atol=1e-9)
        assert build_preset(pid) == build_preset(pid)


# ---- 17. validator catches broken resilience schedules ----------------------------------------------

def _with(schedule, **changes):
    return schedule.model_copy(update=changes)


def _set(values, hour, value):
    values = list(values)
    values[hour] = value
    return values


def test_validator_rejects_grid_import_during_an_outage(preset_runs):
    r = preset_runs["evening_grid_failure"]
    s = r.optimized_schedule
    bad = _with(s, grid_import_kw=_set(s.grid_import_kw, 19, 5.0),
                battery_discharge_kw=_set(s.battery_discharge_kw, 19, s.battery_discharge_kw[19] - 5.0))
    assert any("grid import during a grid outage" in p for p in validate_schedule(r.scenario, bad))


def test_validator_rejects_a_false_claim_that_critical_load_was_served(preset_runs):
    r = preset_runs["combined_extreme_stress"]
    s = r.optimized_schedule
    hour = int(np.argmax(s.critical_unserved_kw))
    demand = r.scenario.critical_demand_kw[hour]
    # Claim full service without any extra supply: the energy balance must break.
    claimed = _with(s, critical_served_kw=_set(s.critical_served_kw, hour, demand),
                    critical_unserved_kw=_set(s.critical_unserved_kw, hour, 0.0))
    assert any("energy balance violated" in p for p in validate_schedule(r.scenario, claimed))
    # Hide the shortfall without changing service: the demand accounting must break.
    hidden = _with(s, critical_unserved_kw=_set(s.critical_unserved_kw, hour, 0.0))
    assert any("critical served + unserved does not equal critical demand" in p
               for p in validate_schedule(r.scenario, hidden))


def test_validator_rejects_flexible_service_while_critical_load_is_short(preset_runs):
    r = preset_runs["combined_extreme_stress"]
    s = r.optimized_schedule
    hour = int(np.argmax(s.critical_unserved_kw))
    d = 5.0  # move 5 kW from critical to flexible service; the totals stay balanced
    bad = _with(
        s,
        critical_served_kw=_set(s.critical_served_kw, hour, s.critical_served_kw[hour] - d),
        critical_unserved_kw=_set(s.critical_unserved_kw, hour, s.critical_unserved_kw[hour] + d),
        flexible_served_kw=_set(s.flexible_served_kw, hour, s.flexible_served_kw[hour] + d),
        flexible_unserved_kw=_set(s.flexible_unserved_kw, hour, s.flexible_unserved_kw[hour] - d),
    )
    problems = validate_schedule(r.scenario, bad)
    assert any("flexible load served while critical load is unserved" in p for p in problems)
    assert not any("energy balance" in p for p in problems)


def test_validator_rejects_unserved_load_when_shedding_is_disabled(default_scenario):
    s = simulate_baseline(default_scenario, BaselinePolicy())
    bad = _with(
        s,
        grid_import_kw=_set(s.grid_import_kw, 3, s.grid_import_kw[3] - 10.0),
        critical_served_kw=_set(s.critical_served_kw, 3, s.critical_served_kw[3] - 10.0),
        critical_unserved_kw=_set(s.critical_unserved_kw, 3, 10.0),
    )
    assert any("although load shedding is disabled" in p for p in validate_schedule(default_scenario, bad))


def test_validator_rejects_hidden_or_inflated_shortfalls(preset_runs):
    r = run(resilient_flat(outage_hours=tuple(range(8, 18)), ev={"required_energy_kwh": 120.0}))
    s = r.optimized_schedule
    assert any("EV energy delivered" in p
               for p in validate_schedule(r.scenario, _with(s, ev_unserved_kwh=0.0)))
    c = preset_runs["extended_grid_failure"]
    over = _with(c.optimized_schedule, terminal_soc_shortfall_kwh=25.0)
    assert any("over-reported" in p for p in validate_schedule(
        c.scenario, over, terminal_soc_floor_kwh=c.solver.terminal_soc_floor_kwh))


def test_validator_checks_solar_against_the_adjusted_availability(preset_runs):
    r = preset_runs["solar_disruption"]
    s = r.optimized_schedule
    forecast = r.scenario.solar_generation_kw[12]  # multiplier 0.7 at hour 12
    bad = _with(s, solar_used_kw=_set(s.solar_used_kw, 12, forecast))
    assert any("solar used + curtailed does not equal solar available" in p
               for p in validate_schedule(r.scenario, bad))


# ---- 18. API ------------------------------------------------------------------------------------

def test_outage_without_load_shedding_is_an_infeasible_api_error_with_guidance(client):
    scenario = build_scenario(grid={"availability": outage(18, 19, 20)})
    response = client.post("/api/optimization/run", json={"scenario": scenario.model_dump(mode="json")})
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert detail["code"] == "optimization_infeasible"
    assert detail["resilience_status"] == "infeasible"
    assert any("grid outage" in d for d in detail["diagnostics"])
    assert any("allow_load_shedding" in d for d in detail["diagnostics"])


def test_presets_are_listed_and_retrievable(client):
    listed = client.get("/api/energy/presets").json()
    assert [p["id"] for p in listed] == PRESET_IDS
    for pid in PRESET_IDS:
        response = client.get(f"/api/energy/presets/{pid}")
        assert response.status_code == 200
        assert CampusScenario.model_validate(response.json()) == build_preset(pid)
    assert client.get("/api/energy/presets/no_such_preset").status_code == 404


@pytest.mark.parametrize("preset_id", PRESET_IDS)
def test_every_preset_runs_through_the_api(client, preset_id):
    response = client.post("/api/optimization/run", json={"preset": preset_id})
    assert response.status_code == 200
    data = response.json()
    assert data["validation"]["optimized_schedule_valid"] is True
    assert data["solver"]["status"] == "optimal"
    assert data["resilience"]["optimized"]["resilience_status"] in (
        "fully_served", "critical_load_protected", "critical_load_at_risk")
    assert data["scenario"]["resilience"]["allow_load_shedding"] is True


def test_scenario_and_preset_cannot_be_combined(client):
    scenario = build_scenario().model_dump(mode="json")
    assert client.post("/api/optimization/run",
                       json={"scenario": scenario, "preset": "normal_day"}).status_code == 422
    assert client.post("/api/optimization/run", json={"preset": "earthquake"}).status_code == 422


def test_resilience_assumptions_are_labelled(preset_runs):
    names = {a.name: a for a in preset_runs["extended_grid_failure"].assumptions}
    assert names["critical_load_fraction"].kind == "resilience_assumption"
    assert names["unserved_critical_penalty_inr_per_kwh"].value == 200.0
    assert "not a market price" in names["unserved_critical_penalty_inr_per_kwh"].description
    assert "foresight" in names["perfect_foresight"].description
    assert "preset" in names["scenario_data"].description


# ---- model validation -----------------------------------------------------------------------------

@pytest.mark.parametrize("change", [
    {"solar_multiplier": [1.2] + [1.0] * 23},
    {"solar_multiplier": [-0.1] + [1.0] * 23},
    {"solar_multiplier": [1.0] * 23},
    {"grid": {"availability": [True] * 23}},
    {"resilience": {"critical_load_fraction": 1.5}},
    {"resilience": {"unserved_critical_penalty_inr_per_kwh": 5.0,
                    "unserved_flexible_penalty_inr_per_kwh": 50.0}},
    {"resilience": {"unknown_switch": True}},
])
def test_invalid_resilience_inputs_are_rejected(change):
    with pytest.raises(ValidationError):
        build_scenario(**change)


def test_all_critical_and_no_critical_extremes_are_handled():
    everything = run(resilient_flat(outage_hours=(20, 21, 22, 23), battery=IDEAL_BATTERY,
                                    resilience={"allow_load_shedding": True, "critical_load_fraction": 1.0}))
    assert everything.resilience.scenario.flexible_demand_kwh == pytest.approx(0.0)
    assert everything.resilience.optimized.unserved_critical_energy_kwh == pytest.approx(300.0, abs=1e-4)
    nothing = run(resilient_flat(outage_hours=(20, 21, 22, 23), battery=IDEAL_BATTERY,
                                 resilience={"allow_load_shedding": True, "critical_load_fraction": 0.0}))
    assert nothing.resilience.optimized.critical_load_served_percentage is None
    assert nothing.resilience.optimized.critical_load_reliability is None
    assert nothing.resilience.optimized.resilience_status == "critical_load_protected"
