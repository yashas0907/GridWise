"""Shared pytest fixtures."""

import os

# Solve in-process in tests; tests/test_solver_pool.py covers the worker-process path.
os.environ.setdefault("GRIDWISE_SOLVER_ISOLATION", "inline")

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models.scenario import CampusScenario
from app.services.scenario_generator import build_default_scenario


@pytest.fixture(scope="session")
def client() -> TestClient:
    return TestClient(app)


@pytest.fixture(scope="session")
def default_scenario() -> CampusScenario:
    return build_default_scenario()


@pytest.fixture(scope="session")
def default_run():
    """One full optimization of the default scenario, shared by many tests."""
    from app.services.optimization_service import run_optimization

    return run_optimization()
