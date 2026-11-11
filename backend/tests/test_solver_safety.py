"""Solver outcomes other than 'optimal' are handled explicitly and never reported as optimal.

HiGHS solves this model in milliseconds, so time limits and failures cannot be produced
naturally. These tests replace the solver call with stand-ins that return each status
scipy can report; the real solver still produces the solution vector where one is needed.
"""

from types import SimpleNamespace

import pytest
from scipy.optimize import milp as real_milp

from app.models.optimization import MAX_SOLVER_TIME_LIMIT_SECONDS, SolverOptions
from app.services import optimizer
from app.services.errors import SolverFailureError
from app.services.optimization_service import run_optimization


def fake_milp(status: int, keep_solution: bool, message: str):
    def _milp(*args, **kwargs):
        real = real_milp(*args, **kwargs)
        return SimpleNamespace(
            status=status,
            x=real.x if keep_solution else None,
            fun=real.fun if keep_solution else None,
            message=message,
            mip_gap=0.02 if keep_solution else None,
        )
    return _milp


def test_real_solve_is_proven_optimal(default_run):
    assert default_run.solver.status == "optimal"
    assert default_run.solver.proven_optimal is True


def test_time_limit_with_a_solution_is_feasible_but_not_optimal(monkeypatch):
    monkeypatch.setattr(optimizer, "milp", fake_milp(1, True, "Time limit reached. (HiGHS)"))
    result = run_optimization()
    assert result.solver.status == "time_limit_feasible"
    assert result.solver.proven_optimal is False
    assert result.solver.mip_gap == pytest.approx(0.02)
    assert any("NOT proven optimal" in w for w in result.warnings)
    # The schedule still went through independent validation (it would have raised otherwise).
    assert len(result.optimized_schedule.grid_import_kw) == 24


@pytest.mark.parametrize(
    ("status", "keep_solution", "expected"),
    [
        (1, False, "time_limit_no_solution"),  # time limit, nothing found
        (0, False, "error"),                   # claims optimal but returns no vector
        (3, False, "unbounded"),
        (4, False, "error"),
    ],
)
def test_unsuccessful_statuses_raise_instead_of_returning_a_schedule(
    monkeypatch, status, keep_solution, expected
):
    monkeypatch.setattr(optimizer, "milp", fake_milp(status, keep_solution, "stand-in"))
    with pytest.raises(SolverFailureError) as info:
        run_optimization()
    assert info.value.status == expected


def test_unsuccessful_status_is_an_http_500_with_the_status(monkeypatch, client):
    monkeypatch.setattr(optimizer, "milp", fake_milp(1, False, "Time limit reached."))
    response = client.post("/api/optimization/run")
    assert response.status_code == 500
    detail = response.json()["detail"]
    assert detail["code"] == "solver_failure"
    assert detail["solver_status"] == "time_limit_no_solution"


def test_solver_exception_becomes_an_error_status(monkeypatch):
    def explode(*args, **kwargs):
        raise RuntimeError("HiGHS crashed")
    monkeypatch.setattr(optimizer, "milp", explode)
    with pytest.raises(SolverFailureError) as info:
        run_optimization()
    assert info.value.status == "error"
    assert "RuntimeError" in info.value.solver_message


def test_time_limit_is_capped_at_ten_seconds(client):
    assert MAX_SOLVER_TIME_LIMIT_SECONDS == 10.0
    assert SolverOptions().time_limit_seconds == 10.0
    assert client.post("/api/optimization/run",
                       json={"solver": {"time_limit_seconds": 10}}).status_code == 200
    assert client.post("/api/optimization/run",
                       json={"solver": {"time_limit_seconds": 30}}).status_code == 422
