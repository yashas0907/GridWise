from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.models.optimization import PresetId
from app.models.scenario import CampusScenario
from app.services.scenario_generator import build_default_scenario
from app.services.scenario_presets import PRESETS, build_preset

router = APIRouter(prefix="/api/energy", tags=["energy"])


class PresetSummary(BaseModel):
    id: PresetId
    name: str
    description: str
    outage_hours: list[int]
    solar_multiplier_hours: list[int]
    solar_multiplier: float


@router.get("/scenario", response_model=CampusScenario)
def get_default_scenario() -> CampusScenario:
    """The default deterministic 24-hour campus scenario.

    Units: power kW, energy kWh, price INR/kWh, carbon kg CO2e/kWh. The response can be
    edited and sent back as ``scenario`` to ``POST /api/optimization/run``.
    """
    return build_default_scenario()


@router.get("/presets", response_model=list[PresetSummary])
def list_presets() -> list[PresetSummary]:
    """The deterministic resilience presets A-E (synthetic, illustrative inputs)."""
    return [
        PresetSummary(
            id=p.id, name=p.name, description=p.description,
            outage_hours=list(p.outage_hours),
            solar_multiplier_hours=list(p.solar_multiplier_hours),
            solar_multiplier=p.solar_multiplier,
        )
        for p in PRESETS.values()
    ]


@router.get("/presets/{preset_id}", response_model=CampusScenario)
def get_preset(preset_id: str) -> CampusScenario:
    """The full scenario of one preset; it can be edited and posted as ``scenario``."""
    if preset_id not in PRESETS:
        raise HTTPException(
            status_code=404,
            detail=f"Unknown preset '{preset_id}'. Known presets: {', '.join(PRESETS)}.",
        )
    return build_preset(preset_id)
