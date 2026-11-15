import logging

from fastapi import APIRouter, HTTPException

from app.models.optimization import OptimizationRunRequest
from app.models.results import OptimizationRunResponse
from app.services.errors import (
    InfeasibleScenarioError,
    ScheduleValidationError,
    SolverFailureError,
)
from app.services.solver_pool import run_isolated

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/optimization", tags=["optimization"])


@router.post(
    "/run",
    response_model=OptimizationRunResponse,
    responses={
        422: {"description": "Invalid input, or the scenario is infeasible."},
        500: {"description": "The solver failed or produced an invalid schedule."},
    },
)
def run(request: OptimizationRunRequest | None = None) -> OptimizationRunResponse:
    """Run the baseline strategy and the MILP optimization, then compare them.

    The body is optional: without one, the default campus scenario is used.
    (A plain ``def`` endpoint: the request thread waits while the solve runs in a separate
    worker process with a hard deadline, so a stuck solve can never freeze the API.)
    """
    try:
        return run_isolated(request)
    except InfeasibleScenarioError as exc:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "optimization_infeasible",
                "resilience_status": "infeasible",
                "message": exc.message,
                "solver_message": exc.solver_message,
                "diagnostics": exc.diagnostics,
            },
        ) from exc
    except SolverFailureError as exc:
        logger.error("Solver failure: %s", exc)
        raise HTTPException(
            status_code=500,
            detail={"code": "solver_failure", "message": str(exc), "solver_status": exc.status},
        ) from exc
    except ScheduleValidationError as exc:
        raise HTTPException(
            status_code=500,
            detail={
                "code": "schedule_validation_failed",
                "message": "The optimizer returned a schedule that violates a physical constraint.",
                "violations": exc.violations,
            },
        ) from exc
