"""Deterministic resilience presets (simulation data only - no results are encoded here).

Every preset starts from the default synthetic campus day and changes only the inputs
named in its description. All presets run in resilience mode (load shedding allowed) so
that the same four-stage optimization and the same validation are used for each; in the
normal day nothing needs to be shed, so its result equals the Phase 3.1 default run.
"""

from dataclasses import dataclass

from app.models.optimization import PresetId
from app.models.scenario import HORIZON_HOURS, CampusScenario
from app.services.scenario_generator import build_default_scenario


@dataclass(frozen=True)
class PresetInfo:
    id: PresetId
    name: str
    description: str
    outage_hours: tuple[int, ...] = ()
    solar_multiplier_hours: tuple[int, ...] = ()
    solar_multiplier: float = 1.0
    battery_overrides: tuple[tuple[str, float], ...] = ()


PRESETS: dict[str, PresetInfo] = {
    p.id: p
    for p in (
        PresetInfo(
            id="normal_day",
            name="A - Normal campus day",
            description="Grid available all 24 hours, solar as forecast, standard demand.",
        ),
        PresetInfo(
            id="evening_grid_failure",
            name="B - Evening grid failure",
            description="Grid outage for 3 hours, 18:00-21:00 (hours 18-20). Solar as forecast.",
            outage_hours=(18, 19, 20),
        ),
        PresetInfo(
            id="extended_grid_failure",
            name="C - Extended grid failure",
            description=(
                "Grid outage for 8 hours, 14:00-22:00 (hours 14-21): the falling afternoon "
                "solar and the battery must carry the campus through the evening peak."
            ),
            outage_hours=tuple(range(14, 22)),
        ),
        PresetInfo(
            id="solar_disruption",
            name="D - Solar generation disruption",
            description=(
                "Solar output 30 % below forecast from 10:00 to 16:00 (hours 10-15, "
                "multiplier 0.7). Grid available all day."
            ),
            solar_multiplier_hours=tuple(range(10, 16)),
            solar_multiplier=0.7,
        ),
        PresetInfo(
            id="combined_extreme_stress",
            name="E - Combined extreme stress",
            description=(
                "Grid outage for 8 hours, 10:00-18:00 (hours 10-17); solar 40 % below forecast "
                "all day (multiplier 0.6); half the battery out of service (400 kWh, 100 kW)."
            ),
            outage_hours=tuple(range(10, 18)),
            solar_multiplier_hours=tuple(range(HORIZON_HOURS)),
            solar_multiplier=0.6,
            battery_overrides=(
                ("capacity_kwh", 400.0), ("max_charge_kw", 100.0), ("max_discharge_kw", 100.0),
            ),
        ),
    )
}


def build_preset(preset_id: str) -> CampusScenario:
    """Return the preset scenario (a fresh, validated object on every call)."""
    info = PRESETS[preset_id]  # KeyError for unknown ids; the router turns that into 404
    data = build_default_scenario().model_dump()
    data["name"] = info.name
    data["description"] = (
        f"{info.description} Synthetic, deterministic preset derived from the default campus day."
    )
    data["grid"]["availability"] = [h not in info.outage_hours for h in range(HORIZON_HOURS)]
    data["solar_multiplier"] = [
        info.solar_multiplier if h in info.solar_multiplier_hours else 1.0 for h in range(HORIZON_HOURS)
    ]
    for field_name, value in info.battery_overrides:
        data["battery"][field_name] = value
    data["resilience"]["allow_load_shedding"] = True
    return CampusScenario.model_validate(data)
