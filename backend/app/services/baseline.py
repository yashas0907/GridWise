"""Deterministic baseline schedule: a reasonable fixed operating strategy.

The baseline is what a well-run campus without optimization software might do:

1. EV fleet: "plug in and charge" - full power from the arrival hour until the
   required energy is delivered.
2. Battery, evaluated hour by hour with simple rules:
   a. If solar exceeds the load, store the surplus (up to power/capacity limits).
   b. Otherwise, during the off-peak ``battery_charge_window``, charge from the grid
      at full power until the battery is full (never exceeding the grid import limit).
   c. Otherwise, during the evening ``battery_discharge_window``, discharge to cover
      the load, down to the end-of-day reserve (the initial charge if the scenario
      requires the battery to finish at least as charged as it started).
3. Everything else is bought from the grid. Surplus solar that cannot be stored is
   curtailed (no export is modelled).

No optimization or lookahead is used. The baseline follows the same physics
(efficiencies, limits) as the optimizer, but it is *not* forced to respect the grid
import limit: if the fixed rules exceed it, the validator reports that honestly.
"""

from app.models.optimization import BaselinePolicy
from app.models.results import HourlySchedule
from app.models.scenario import HORIZON_HOURS, TIME_STEP_HOURS, CampusScenario, EVChargingSpec


def immediate_ev_profile_kw(ev: EVChargingSpec) -> list[float]:
    """Plug-in-and-charge EV profile: full power from arrival until the energy is delivered."""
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


def simulate_baseline(scenario: CampusScenario, policy: BaselinePolicy) -> HourlySchedule:
    dt = TIME_STEP_HOURS
    bat = scenario.battery
    eta_c, eta_d = bat.charge_efficiency, bat.discharge_efficiency
    reserve_kwh = bat.initial_soc_kwh if bat.end_of_day_soc_at_least_initial else bat.min_soc_kwh
    ev_profile = immediate_ev_profile_kw(scenario.ev)

    grid_kw, used_kw, curtailed_kw = [], [], []
    charge_kw, discharge_kw, soc_kwh = [], [], []
    soc = bat.initial_soc_kwh

    for hour in range(HORIZON_HOURS):
        solar = scenario.solar_generation_kw[hour]
        load = scenario.building_demand_kw[hour] + ev_profile[hour]
        net_load = load - solar  # >0: need more power, <0: solar surplus

        charge = discharge = curtailed = 0.0
        # Largest charging power the battery can still accept (kW at the bus).
        charge_room = max(0.0, (bat.max_soc_kwh - soc) / (eta_c * dt))

        if net_load < 0:
            surplus = -net_load
            charge = min(bat.max_charge_kw, charge_room, surplus)
            curtailed = surplus - charge
            grid = 0.0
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

        soc = soc + eta_c * charge * dt - discharge * dt / eta_d

        grid_kw.append(grid)
        used_kw.append(solar - curtailed)
        curtailed_kw.append(curtailed)
        charge_kw.append(charge)
        discharge_kw.append(discharge)
        soc_kwh.append(soc)

    return HourlySchedule(
        grid_import_kw=grid_kw,
        solar_used_kw=used_kw,
        solar_curtailed_kw=curtailed_kw,
        battery_charge_kw=charge_kw,
        battery_discharge_kw=discharge_kw,
        battery_soc_kwh=soc_kwh,
        ev_charge_kw=ev_profile,
    )
