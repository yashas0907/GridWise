"""Independent physical validation of an hourly schedule.

This does not trust the solver: it re-checks every physical rule directly on the
schedule numbers. It is used on the optimizer's output (a failure is a bug and is
never hidden) and on the baseline (a failure is reported as a warning).
"""

import numpy as np

from app.models.results import HourlySchedule
from app.models.scenario import HORIZON_HOURS, TIME_STEP_HOURS, CampusScenario

DEFAULT_TOLERANCE = 1e-5  # kW or kWh; far below any meaningful physical quantity


def validate_schedule(
    scenario: CampusScenario,
    schedule: HourlySchedule,
    terminal_soc_floor_kwh: float | None = None,
    tol: float = DEFAULT_TOLERANCE,
) -> list[str]:
    """Return a list of human-readable constraint violations (empty = schedule is valid)."""
    dt = TIME_STEP_HOURS
    bat, ev, grid_spec = scenario.battery, scenario.ev, scenario.grid
    eta_c, eta_d = bat.charge_efficiency, bat.discharge_efficiency

    grid = np.asarray(schedule.grid_import_kw, dtype=float)
    used = np.asarray(schedule.solar_used_kw, dtype=float)
    curt = np.asarray(schedule.solar_curtailed_kw, dtype=float)
    charge = np.asarray(schedule.battery_charge_kw, dtype=float)
    discharge = np.asarray(schedule.battery_discharge_kw, dtype=float)
    soc_end = np.asarray(schedule.battery_soc_kwh, dtype=float)
    evp = np.asarray(schedule.ev_charge_kw, dtype=float)
    solar = np.asarray(scenario.solar_generation_kw, dtype=float)
    demand = np.asarray(scenario.building_demand_kw, dtype=float)

    problems: list[str] = []

    def hours(mask: np.ndarray) -> str:
        return ", ".join(str(h) for h in np.flatnonzero(mask))

    def check(mask: np.ndarray, text: str) -> None:
        if mask.any():
            problems.append(f"{text} (hours {hours(mask)})")

    if not all(np.isfinite(a).all() for a in (grid, used, curt, charge, discharge, soc_end, evp)):
        return ["schedule contains NaN or infinite values"]

    # Non-negative flows.
    for name, arr in (
        ("grid import", grid), ("solar used", used), ("solar curtailed", curt),
        ("battery charge", charge), ("battery discharge", discharge), ("EV charge", evp),
    ):
        check(arr < -tol, f"{name} is negative")

    # Hourly energy balance.
    supply = grid + used + discharge
    use = demand + evp + charge
    check(np.abs(supply - use) > tol, "energy balance violated")

    # Solar split.
    check(np.abs(used + curt - solar) > tol, "solar used + curtailed does not equal solar available")

    # Battery power limits and no simultaneous charge/discharge.
    check(charge > bat.max_charge_kw + tol, "battery charge power above its limit")
    check(discharge > bat.max_discharge_kw + tol, "battery discharge power above its limit")
    check(np.minimum(charge, discharge) > tol, "battery charges and discharges at the same time")

    # Battery state-of-charge dynamics and limits.
    soc_start = np.concatenate(([bat.initial_soc_kwh], soc_end[:-1]))
    expected_end = soc_start + eta_c * charge * dt - discharge * dt / eta_d
    check(np.abs(soc_end - expected_end) > tol, "battery state-of-charge dynamics violated")
    check(soc_end < bat.min_soc_kwh - tol, "battery state of charge below its minimum")
    check(soc_end > bat.max_soc_kwh + tol, "battery state of charge above its maximum")
    if terminal_soc_floor_kwh is not None and soc_end[-1] < terminal_soc_floor_kwh - tol:
        problems.append(
            f"battery ends the day at {soc_end[-1]:.3f} kWh, below the required "
            f"{terminal_soc_floor_kwh:.3f} kWh"
        )

    # EV charging: power limit, charging window, and exact energy by the deadline.
    check(evp > ev.max_charge_kw + tol, "EV charging power above its limit")
    in_window = np.zeros(HORIZON_HOURS, dtype=bool)
    in_window[ev.available_from_hour : ev.deadline_hour] = True
    check((evp > tol) & ~in_window, "EV charging outside its availability window")
    delivered = float(evp.sum() * dt)
    if abs(delivered - ev.required_energy_kwh) > max(tol, 1e-6 * ev.required_energy_kwh):
        problems.append(
            f"EV energy delivered ({delivered:.4f} kWh) does not match the requirement "
            f"({ev.required_energy_kwh:.4f} kWh)"
        )

    # Grid import limit.
    check(grid > grid_spec.max_import_kw + tol, "grid import above the grid limit")

    return problems
