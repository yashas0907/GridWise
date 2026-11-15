"""Runs each optimization in a separate worker process with a hard deadline.

Why: HiGHS (through SciPy) runs as native code that can keep Python's global interpreter lock
while it works. If a solve ever overran its own time limit, every other request in the API
process, even GET /api/health, would wait behind it and the server would look frozen. In a
worker process a stuck solve cannot block the API: after the deadline the worker is killed,
a fresh one replaces it, and the request gets a clear solver error instead of hanging.

Set GRIDWISE_SOLVER_ISOLATION=inline to solve in the API process (the test suite does this).
"""

from __future__ import annotations

import logging
import multiprocessing
import os
import threading
from concurrent.futures import ProcessPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from concurrent.futures.process import BrokenProcessPool

from app.models.optimization import OptimizationRunRequest
from app.models.results import OptimizationRunResponse
from app.services.errors import SolverFailureError
from app.services.optimization_service import run_optimization

logger = logging.getLogger(__name__)

#: The solver's own limit is at most 10 s; the baseline and validation add well under a second.
HARD_DEADLINE_SECONDS = 30.0

_lock = threading.Lock()
_pool: ProcessPoolExecutor | None = None


def isolation_enabled() -> bool:
    return os.environ.get("GRIDWISE_SOLVER_ISOLATION", "process").lower() != "inline"


def _get_pool() -> ProcessPoolExecutor:
    global _pool
    with _lock:
        if _pool is None:
            # One worker: solves take a fraction of a second, and memory is the scarce resource.
            _pool = ProcessPoolExecutor(max_workers=1, mp_context=multiprocessing.get_context("spawn"))
        return _pool


def _discard_pool(pool: ProcessPoolExecutor) -> None:
    """Kill a pool whose worker is stuck or dead, so the next request starts a fresh one."""
    global _pool
    with _lock:
        if _pool is pool:
            _pool = None
    for process in list(getattr(pool, "_processes", {}).values()):
        try:
            process.kill()
        except Exception:  # already gone
            pass
    pool.shutdown(wait=False, cancel_futures=True)


def run_isolated(request: OptimizationRunRequest | None, deadline: float = HARD_DEADLINE_SECONDS) -> OptimizationRunResponse:
    """`run_optimization` in the worker process: the same result and the same exceptions."""
    if not isolation_enabled():
        return run_optimization(request)
    pool = _get_pool()
    try:
        future = pool.submit(run_optimization, request)
    except BrokenProcessPool:
        _discard_pool(pool)
        pool = _get_pool()
        future = pool.submit(run_optimization, request)
    try:
        return future.result(timeout=deadline)
    except FutureTimeout:
        logger.error("Solve exceeded the %.0f s hard deadline; restarting the solver worker.", deadline)
        _discard_pool(pool)
        raise SolverFailureError(
            "time_limit_no_solution",
            f"The solver did not finish within {deadline:.0f} seconds and was stopped. Try again; the server stays available.",
        ) from None
    except BrokenProcessPool:
        logger.error("The solver worker stopped unexpectedly; restarting it.")
        _discard_pool(pool)
        raise SolverFailureError("error", "The solver process stopped unexpectedly. Try again.") from None


def warm_up() -> None:
    """Start the worker in the background, so the first request does not pay for it."""
    if isolation_enabled():
        threading.Thread(target=lambda: _get_pool().submit(int).result(), daemon=True).start()


def shutdown() -> None:
    global _pool
    with _lock:
        pool, _pool = _pool, None
    if pool is not None:
        pool.shutdown(wait=False, cancel_futures=True)
