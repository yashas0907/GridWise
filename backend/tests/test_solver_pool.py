"""The solver runs in a worker process with a hard deadline, so the API never freezes."""

import pickle
import time

import pytest

from app.models.optimization import OptimizationRunRequest
from app.services import solver_pool
from app.services.errors import InfeasibleScenarioError, ScheduleValidationError, SolverFailureError
from app.services.optimization_service import run_optimization


@pytest.fixture
def process_mode(monkeypatch):
    monkeypatch.setenv("GRIDWISE_SOLVER_ISOLATION", "process")
    yield
    solver_pool.shutdown()


def test_errors_cross_the_process_boundary_intact():
    for exc in (
        InfeasibleScenarioError("no schedule", "solver says", ["Hour 18: grid outage."]),
        SolverFailureError("error", "numerical trouble"),
        ScheduleValidationError(["energy balance off in hour 3"]),
    ):
        copy = pickle.loads(pickle.dumps(exc))
        assert type(copy) is type(exc)
        assert vars(copy) == vars(exc)
        assert str(copy) == str(exc)


def test_worker_process_returns_the_same_result_as_inline(process_mode):
    request = OptimizationRunRequest(preset="evening_grid_failure")
    isolated = solver_pool.run_isolated(request)
    inline = run_optimization(request)
    assert isolated.optimized_metrics == inline.optimized_metrics
    assert isolated.optimized_schedule == inline.optimized_schedule
    assert isolated.validation.optimized_schedule_valid


def test_a_stuck_worker_is_replaced_and_the_request_fails_cleanly(process_mode):
    # A deadline far below a real solve stands in for a solver that never returns.
    with pytest.raises(SolverFailureError) as caught:
        solver_pool.run_isolated(OptimizationRunRequest(preset="normal_day"), deadline=0.001)
    assert caught.value.status == "time_limit_no_solution"
    # The next request gets a fresh worker and succeeds.
    started = time.perf_counter()
    result = solver_pool.run_isolated(OptimizationRunRequest(preset="normal_day"))
    assert result.solver.status in ("optimal", "time_limit_feasible")
    assert time.perf_counter() - started < solver_pool.HARD_DEADLINE_SECONDS
