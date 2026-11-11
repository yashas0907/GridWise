"""The schedule validator must actually catch broken schedules (otherwise it proves nothing)."""

import pytest

from app.models.optimization import BaselinePolicy
from app.models.results import HourlySchedule
from app.services.baseline import simulate_baseline
from app.services.validation import validate_schedule


@pytest.fixture
def good(default_scenario):
    return simulate_baseline(default_scenario, BaselinePolicy())


def _with(schedule: HourlySchedule, field: str, hour: int, value: float) -> HourlySchedule:
    values = list(getattr(schedule, field))
    values[hour] = value
    return schedule.model_copy(update={field: values})


def test_good_schedule_has_no_violations(default_scenario, good):
    assert validate_schedule(default_scenario, good) == []


@pytest.mark.parametrize(
    ("field", "hour", "value", "expected"),
    [
        ("grid_import_kw", 3, 999.0, "energy balance"),
        ("grid_import_kw", 3, -5.0, "negative"),
        ("battery_charge_kw", 12, 50.0, "energy balance"),
        ("battery_soc_kwh", 5, 5000.0, "above its maximum"),
        ("battery_soc_kwh", 5, 1.0, "below its minimum"),
        ("ev_charge_kw", 8, 500.0, "above its limit"),
        ("ev_charge_kw", 3, 10.0, "outside its availability window"),
        ("ev_charge_kw", 9, 0.0, "EV energy delivered"),
    ],
)
def test_validator_detects_violation(default_scenario, good, field, hour, value, expected):
    problems = validate_schedule(default_scenario, _with(good, field, hour, value))
    assert any(expected in p for p in problems), problems


def test_validator_detects_simultaneous_charge_and_discharge(default_scenario, good):
    bad = _with(_with(good, "battery_charge_kw", 12, 10.0), "battery_discharge_kw", 12, 10.0)
    assert any("at the same time" in p for p in validate_schedule(default_scenario, bad))


def test_validator_detects_battery_power_limit(default_scenario, good):
    bad = _with(good, "battery_charge_kw", 0, 9999.0)
    assert any("charge power above its limit" in p for p in validate_schedule(default_scenario, bad))


def test_validator_detects_grid_limit_violation(default_scenario, good):
    # Keep the energy balance intact so only the grid limit is broken.
    bad = _with(good, "grid_import_kw", 3, 900.0)
    bad = _with(bad, "battery_charge_kw", 3, 900.0 - good.grid_import_kw[3] + good.battery_charge_kw[3])
    assert any("grid limit" in p for p in validate_schedule(default_scenario, bad))


def test_validator_detects_terminal_soc_shortfall(default_scenario, good):
    problems = validate_schedule(default_scenario, good, terminal_soc_floor_kwh=700.0)
    assert any("below the required" in p for p in problems)


def test_validator_rejects_non_finite_values(default_scenario, good):
    bad = _with(good, "grid_import_kw", 0, float("nan"))
    assert validate_schedule(default_scenario, bad) == ["schedule contains NaN or infinite values"]
