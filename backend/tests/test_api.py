"""HTTP-level tests of the energy and optimization endpoints (and the old endpoints)."""

import pytest

from app.models.results import OptimizationRunResponse
from app.models.scenario import CampusScenario
from app.services.scenario_generator import build_default_scenario


def test_get_scenario_returns_the_default_scenario(client):
    response = client.get("/api/energy/scenario")
    assert response.status_code == 200
    scenario = CampusScenario.model_validate(response.json())
    assert scenario == build_default_scenario()
    assert len(scenario.solar_generation_kw) == 24


@pytest.mark.parametrize("body", [None, {}])
def test_run_without_a_scenario_uses_the_default(client, body):
    response = client.post("/api/optimization/run", json=body) if body is not None \
        else client.post("/api/optimization/run")
    assert response.status_code == 200
    result = OptimizationRunResponse.model_validate(response.json())
    assert result.scenario_name == "Default campus day"
    assert result.solver.status == "optimal"
    assert result.execution_time_ms > 0
    assert len(result.baseline_schedule.grid_import_kw) == 24
    assert len(result.optimized_schedule.grid_import_kw) == 24


def test_run_response_contains_everything_the_spec_asks_for(client):
    data = client.post("/api/optimization/run").json()
    for key in ("baseline_schedule", "optimized_schedule", "baseline_metrics",
                "optimized_metrics", "improvement", "solver", "execution_time_ms", "warnings"):
        assert key in data
    assert data["solver"]["status"] == "optimal"
    assert isinstance(data["warnings"], list)


def test_improvement_numbers_agree_with_the_metrics(client):
    data = client.post("/api/optimization/run").json()
    b, o = data["baseline_metrics"], data["optimized_metrics"]
    cost = data["improvement"]["total_electricity_cost_inr"]
    assert cost["baseline"] == pytest.approx(b["total_electricity_cost_inr"])
    assert cost["optimized"] == pytest.approx(o["total_electricity_cost_inr"])
    expected = (b["total_electricity_cost_inr"] - o["total_electricity_cost_inr"]) \
        / b["total_electricity_cost_inr"] * 100
    assert cost["improvement_percent"] == pytest.approx(expected)
    peak = data["improvement"]["peak_grid_demand_kw"]
    assert peak["absolute_change"] == pytest.approx(
        o["peak_grid_demand_kw"] - b["peak_grid_demand_kw"])


def test_a_scenario_fetched_from_the_api_can_be_edited_and_posted_back(client):
    scenario = client.get("/api/energy/scenario").json()
    scenario["name"] = "Expensive evening"
    scenario["tariff_inr_per_kwh"] = [t * 1.5 if 18 <= h < 22 else t
                                      for h, t in enumerate(scenario["tariff_inr_per_kwh"])]
    response = client.post("/api/optimization/run", json={"scenario": scenario})
    assert response.status_code == 200
    assert response.json()["scenario_name"] == "Expensive evening"


def test_weights_and_solver_options_are_accepted(client):
    response = client.post("/api/optimization/run", json={
        "weights": {"energy_cost_weight": 1.0, "carbon_price_inr_per_kg": 10.0,
                    "peak_demand_charge_inr_per_kw": 0.0},
        "solver": {"time_limit_seconds": 10, "mip_rel_gap": 1e-8},
    })
    assert response.status_code == 200
    assert response.json()["weights"]["carbon_price_inr_per_kg"] == 10.0


def test_infeasible_scenario_returns_422_with_diagnostics(client):
    scenario = build_default_scenario().model_dump(mode="json")
    scenario["grid"]["max_import_kw"] = 100.0
    response = client.post("/api/optimization/run", json={"scenario": scenario})
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert detail["code"] == "optimization_infeasible"
    assert "infeasible" in detail["message"].lower()
    assert any("grid import limit" in d for d in detail["diagnostics"])


def test_existing_endpoints_still_work(client):
    root = client.get("/")
    assert root.status_code == 200 and root.json()["health"] == "/api/health"
    health = client.get("/api/health")
    assert health.status_code == 200 and health.json()["status"] == "ok"


def test_openapi_schema_documents_the_new_endpoints(client):
    schema = client.get("/openapi.json")
    assert schema.status_code == 200
    paths = schema.json()["paths"]
    assert "/api/energy/scenario" in paths and "post" in paths["/api/optimization/run"]


def test_cors_preflight_allows_post_from_the_vite_dev_server(client):
    response = client.options(
        "/api/optimization/run",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "POST" in response.headers["access-control-allow-methods"]
