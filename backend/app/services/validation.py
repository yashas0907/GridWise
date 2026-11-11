"""Independent physical validation of an hourly schedule.

This does not trust the solver: it re-checks every physical rule directly on the
schedule numbers. It is used on the optimizer's output (a failure is a bug and is
never hidden) and on the baseline (a failure is reported as a warning).

Besides physics it checks the *priority* rules that any schedule with load shedding must
obey. In an hour where critical load is left unserved, nothing that could have served it
may happen in that same hour: no flexible load or EV charging served, no solar curtailed,
no spare grid capacity left unused, and no battery charging (when the battery has losses).
Each of these would let the same energy serve critical load instead. These are necessary
conditions, so a schedule that passes them can still be suboptimal, but one that fails
them is provably mis-prioritized.
"""

import numpy as np

from app.models.results import HourlySchedule
from app.models.scenario import HORIZON_HOURS, TIME_STEP_HOURS, CampusScenario

DEFAULT_TOLERANCE = 1e-5  # kW or kWh; far below any meaningful physical quantity

CHECKS = [
    "finite values",
    "non-negative flows",
    "grid import exactly 0 in every outage hour",
    "grid import within the grid limit",
    "solar used + curtailed = available solar (forecast x multiplier)",
    "served + unserved = demand, for critical and flexible load",
    "no unserved energy when load shedding is disabled",
    "hourly energy balance with served loads only",
    "battery power limits",
    "no simultaneous battery charge and discharge",
    "battery state-of-charge dynamics with efficiencies",
    "battery state-of-charge limits",
    "end-of-day battery requirement, shortfall reported exactly",
    "EV power limit and availability window",
    "EV energy delivered + reported shortfall = requirement",
    "critical-load priority (no energy diverted while critical load is unserved)",
    "non-critical priority (no spare grid capacity or curtailed solar while load is unserved)",
]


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
    shedding_allowed = scenario.resilience.allow_load_shedding

    grid = np.asarray(schedule.grid_import_kw, dtype=float)
    used = np.asarray(schedule.solar_used_kw, dtype=float)
    curt = np.asarray(schedule.solar_curtailed_kw, dtype=float)
    charge = np.asarray(schedule.battery_charge_kw, dtype=float)
    discharge = np.asarray(schedule.battery_discharge_kw, dtype=float)
    soc_end = np.asarray(schedule.battery_soc_kwh, dtype=float)
    evp = np.asarray(schedule.ev_charge_kw, dtype=float)
    crit_served = np.asarray(schedule.critical_served_kw, dtype=float)
    flex_served = np.asarray(schedule.flexible_served_kw, dtype=float)
    crit_unserved = np.asarray(schedule.critical_unserved_kw, dtype=float)
    flex_unserved = np.asarray(schedule.flexible_unserved_kw, dtype=float)
    ev_unserved = float(schedule.ev_unserved_kwh)
    soc_shortfall = float(schedule.terminal_soc_shortfall_kwh)

    solar = np.asarray(scenario.available_solar_kw, dtype=float)
    crit_demand = np.asarray(scenario.critical_demand_kw, dtype=float)
    flex_demand = np.asarray(scenario.flexible_demand_kw, dtype=float)
    grid_up = np.asarray(grid_spec.availability, dtype=bool)

    problems: list[str] = []

    def hours(mask: np.ndarray) -> str:
        return ", ".join(str(h) for h in np.flatnonzero(mask))

    def check(mask: np.ndarray, text: str) -> None:
        if mask.any():
            problems.append(f"{text} (hours {hours(mask)})")

    arrays = (grid, used, curt, charge, discharge, soc_end, evp,
              crit_served, flex_served, crit_unserved, flex_unserved)
    if not all(np.isfinite(a).all() for a in arrays) or not np.isfinite([ev_unserved, soc_shortfall]).all():
        return ["schedule contains NaN or infinite values"]

    # Non-negative flows.
    for name, arr in (
        ("grid import", grid), ("solar used", used), ("solar curtailed", curt),
        ("battery charge", charge), ("battery discharge", discharge), ("EV charge", evp),
        ("critical load served", crit_served), ("flexible load served", flex_served),
        ("critical load unserved", crit_unserved), ("flexible load unserved", flex_unserved),
    ):
        check(arr < -tol, f"{name} is negative")
    if ev_unserved < -tol:
        problems.append("EV unserved energy is negative")
    if soc_shortfall < -tol:
        problems.append("end-of-day battery shortfall is negative")

    # Grid: exactly zero during outages, within the limit otherwise.
    check(~grid_up & (grid != 0.0), "grid import during a grid outage")
    check(grid > grid_spec.max_import_kw + tol, "grid import above the grid limit")

    # Solar split against the ADJUSTED available solar.
    check(np.abs(used + curt - solar) > tol, "solar used + curtailed does not equal solar available")

    # Load accounting: what is served plus what is not served must equal the demand.
    check(np.abs(crit_served + crit_unserved - crit_demand) > tol,
          "critical served + unserved does not equal critical demand")
    check(np.abs(flex_served + flex_unserved - flex_demand) > tol,
          "flexible served + unserved does not equal flexible demand")
    if not shedding_allowed:
        check((crit_unserved > tol) | (flex_unserved > tol),
              "load left unserved although load shedding is disabled")
        if ev_unserved > tol:
            problems.append(
                f"EV requirement not met ({ev_unserved:.4f} kWh short) although load shedding is disabled"
            )
        if soc_shortfall > tol:
            problems.append("end-of-day battery shortfall although load shedding is disabled")

    # Hourly energy balance: only SERVED load is supplied.
    supply = grid + used + discharge
    use = crit_served + flex_served + evp + charge
    check(np.abs(supply - use) > tol, "energy balance violated")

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
    if terminal_soc_floor_kwh is not None:
        needed = max(0.0, terminal_soc_floor_kwh - soc_end[-1])
        if needed > soc_shortfall + tol:
            problems.append(
                f"battery ends the day at {soc_end[-1]:.3f} kWh, below the required "
                f"{terminal_soc_floor_kwh:.3f} kWh (reported shortfall {soc_shortfall:.3f} kWh)"
            )
        elif soc_shortfall > needed + tol:
            problems.append(
                f"end-of-day battery shortfall over-reported ({soc_shortfall:.3f} kWh "
                f"reported, {needed:.3f} kWh actual)"
            )

    # EV charging: power limit, charging window, and energy by the deadline.
    check(evp > ev.max_charge_kw + tol, "EV charging power above its limit")
    in_window = np.zeros(HORIZON_HOURS, dtype=bool)
    in_window[ev.available_from_hour : ev.deadline_hour] = True
    check((evp > tol) & ~in_window, "EV charging outside its availability window")
    delivered = float(evp.sum() * dt)
    if abs(delivered + ev_unserved - ev.required_energy_kwh) > max(tol, 1e-6 * ev.required_energy_kwh):
        problems.append(
            f"EV energy delivered ({delivered:.4f} kWh) plus reported shortfall "
            f"({ev_unserved:.4f} kWh) does not match the requirement "
            f"({ev.required_energy_kwh:.4f} kWh)"
        )

    # Priority rules (necessary conditions of strict critical-first service).
    grid_spare = grid_up & (grid < grid_spec.max_import_kw - tol)
    crit_short = crit_unserved > tol
    check(crit_short & (flex_served > tol), "flexible load served while critical load is unserved")
    check(crit_short & (evp > tol), "EV charged while critical load is unserved")
    check(crit_short & (curt > tol), "solar curtailed while critical load is unserved")
    check(crit_short & grid_spare, "grid capacity left unused while critical load is unserved")
    if eta_c * eta_d < 1.0:
        check(crit_short & (charge > tol), "battery charged while critical load is unserved")
    flex_short = flex_unserved > tol
    check(flex_short & (curt > tol), "solar curtailed while flexible load is unserved")
    check(flex_short & grid_spare, "grid capacity left unused while flexible load is unserved")
    if ev_unserved > tol:
        ev_room = in_window & grid_spare & (evp < ev.max_charge_kw - tol)
        check(ev_room, "EV requirement unmet although grid capacity was free in its window")

    return problems
