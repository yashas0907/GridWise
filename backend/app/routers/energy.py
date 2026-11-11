from fastapi import APIRouter

from app.models.scenario import CampusScenario
from app.services.scenario_generator import build_default_scenario

router = APIRouter(prefix="/api/energy", tags=["energy"])


@router.get("/scenario", response_model=CampusScenario)
def get_default_scenario() -> CampusScenario:
    """The default deterministic 24-hour campus scenario.

    Units: power kW, energy kWh, price INR/kWh, carbon kg CO2e/kWh. The response can be
    edited and sent back as ``scenario`` to ``POST /api/optimization/run``.
    """
    return build_default_scenario()
