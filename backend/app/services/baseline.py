"""Deterministic baseline schedule: a reasonable fixed operating strategy.

The baseline is what a well-run campus without optimization software might do. It has
no foresight: it reacts to each hour as it comes.

Grid available (normal operation):
1. EV fleet: "plug in and charge" - full power from the arrival hour until the required
   energy is delivered or the deadline passes.
2. Battery, evaluated hour by hour:
   a. If solar exceeds the load, store the surplus (up to power/capacity limits).
   b. Otherwise, during the off-peak ``battery_charge_window``, charge from the grid at
      full power until the battery is full (never exceeding the grid import limit).
   c. Otherwise, during the evening ``battery_discharge_window``, discharge to cover the
      load, down to the end-of-day reserve (the initial charge if the scenario requires
      the battery to finish at least as charged as it started).
3. Everything else is bought from the grid; all load is served. Surplus solar that cannot
   be stored is curtailed (no export is modelled).

Grid outage (backup mode, as a typical backup controller would do):
1. Available supply = solar + battery discharge (down to the minimum state of charge,
   within the power limit).
2. Loads are served in priority order: critical building load, then flexible building
   load, then EV charging. Whatever cannot be supplied is left unserved.
3. Solar left over after all loads is stored, then curtailed. Grid import is exactly 0.

The baseline follows the same physics (efficiencies, limits) as the optimizer, but it is
*not* forced to respect the grid import limit in normal hours; if its fixed rules exceed it,
the validator reports that honestly.
"""

from app.models.optimization import BaselinePolicy
from app.models.results import HourlySchedule
from app.models.scenario import HORIZON_HOURS, TIME_STEP_HOURS, CampusScenario, EVChargingSpec


def immediate_ev_profile_kw(ev: EVChargingSpec) -> list[float]:
    """Plug-in-and-charge EV profile with an always-available supply: full power from
    arrival until the energy is delivered."""
    dt = TIME_STEP_HOURS
    profile = [0.0] * HORIZON_HOURS
    remaining_kwh = ev.required_energy_kwh
    for hour in range(ev.available_from_hour, ev.deadline_hour):
        if remaining_kwh <= 0:
            break
        power = min(ev.max_charge_kw, remaining_kwh / dt)
        profile[hour] = power
        remaining_kwh -= power * dt
    return profile


def baseline_terminal_floor_kwh(scenario: CampusScenario) -> float:
    bat = scenario.battery
    return bat.initial_soc_kwh if bat.end_of_day_soc_at_least_initial else bat.min_soc_kwh


def simulate_baseline(scenario: CampusScenario, policy: BaselinePolicy) -> HourlySchedule:
    dt = TIME_STEP_HOURS
    bat, ev = scenario.battery, scenario.ev
    eta_c, eta_d = bat.charge_efficiency, bat.discharge_efficiency
    reserve_kwh = baseline_terminal_floor_kwh(scenario)
    solar_available = scenario.available_solar_kw
    critical_demand = scenario.critical_demand_kw
    flexible_demand = scenario.flexible_demand_kw

    out: dict[str, list[float]] = {
        key: [] for key in (
            "grid", "used", "curtailed", "charge", "discharge", "soc", "ev",
            "crit_served", "flex_served", "crit_unserved", "flex_unserved",
        )
    }
    soc = bat.initial_soc_kwh
    ev_remaining = ev.required_energy_kwh

    for hour in range(HORIZON_HOURS):
        solar = solar_available[hour]
        crit, flex = critical_demand[hour], flexible_demand[hour]
        in_window = ev.available_from_hour <= hour < ev.deadline_hour
        ev_wanted = min(ev.max_charge_kw, ev_remaining / dt) if in_window and ev_remaining > 0 else 0.0

        charge = discharge = curtailed = grid = 0.0
        # Largest charging power the battery can still accept (kW at the bus).
        charge_room = max(0.0, (bat.max_soc_kwh - soc) / (eta_c * dt))

        if scenario.grid.availability[hour]:
            crit_served, flex_served, ev_served = crit, flex, ev_wanted
            net_load = crit + flex + ev_wanted - solar  # >0: need power, <0: solar surplus
            if net_load < 0:
                surplus = -net_load
                charge = min(bat.max_charge_kw, charge_room, surplus)
                curtailed = surplus - charge
            else:
                grid = net_load
                if policy.battery_discharge_window.contains(hour):
                    available = max(0.0, (soc - reserve_kwh) * eta_d / dt)
                    discharge = min(bat.max_discharge_kw, available, net_load)
                    grid = net_load - discharge
                elif policy.battery_charge_window.contains(hour):
                    headroom = max(0.0, scenario.grid.max_import_kw - net_load)
                    charge = min(bat.max_charge_kw, charge_room, headroom)
                    grid = net_load + charge
        else:
            # Backup mode: no grid. Serve loads in priority order from solar + battery.
            battery_power = min(bat.max_discharge_kw, max(0.0, (soc - bat.min_soc_kwh) * eta_d / dt))
            supply = solar + battery_power
            crit_served = min(crit, supply)
            supply -= crit_served
            flex_served = min(flex, supply)
            supply -= flex_served
            ev_served = min(ev_wanted, supply)
            served = crit_served + flex_served + ev_served
            if served <= solar:
                surplus = solar - served
                charge = min(bat.max_charge_kw, charge_room, surplus)
                curtailed = surplus - charge
            else:
                discharge = served - solar

        soc = soc + eta_c * charge * dt - discharge * dt / eta_d
        ev_remaining -= ev_served * dt

        out["grid"].append(grid)
        out["used"].append(solar - curtailed)
        out["curtailed"].append(curtailed)
        out["charge"].append(charge)
        out["discharge"].append(discharge)
        out["soc"].append(soc)
        out["ev"].append(ev_served)
        out["crit_served"].append(crit_served)
        out["flex_served"].append(flex_served)
        out["crit_unserved"].append(crit - crit_served)
        out["flex_unserved"].append(flex - flex_served)

    return HourlySchedule(
        grid_import_kw=out["grid"],
        solar_used_kw=out["used"],
        solar_curtailed_kw=out["curtailed"],
        battery_charge_kw=out["charge"],
        battery_discharge_kw=out["discharge"],
        battery_soc_kwh=out["soc"],
        ev_charge_kw=out["ev"],
        critical_served_kw=out["crit_served"],
        flexible_served_kw=out["flex_served"],
        critical_unserved_kw=out["crit_unserved"],
        flexible_unserved_kw=out["flex_unserved"],
        ev_unserved_kwh=max(0.0, ev_remaining),
        terminal_soc_shortfall_kwh=max(0.0, reserve_kwh - soc),
    )
