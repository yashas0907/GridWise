"""Exceptions raised by the optimization services (mapped to HTTP errors by the router)."""


class OptimizationError(Exception):
    """Base class for optimization failures."""


class InfeasibleScenarioError(OptimizationError):
    """No schedule can satisfy all physical constraints for this scenario."""

    def __init__(self, message: str, solver_message: str, diagnostics: list[str]):
        super().__init__(message)
        self.message = message
        self.solver_message = solver_message
        self.diagnostics = diagnostics

    def __reduce__(self):  # picklable, so it can cross from the solver worker process
        return (InfeasibleScenarioError, (self.message, self.solver_message, self.diagnostics))


class SolverFailureError(OptimizationError):
    """The solver ended without a usable solution (time limit, numerical error, ...)."""

    def __init__(self, status: str, solver_message: str):
        super().__init__(f"Solver finished with status '{status}': {solver_message}")
        self.status = status
        self.solver_message = solver_message

    def __reduce__(self):
        return (SolverFailureError, (self.status, self.solver_message))


class ScheduleValidationError(OptimizationError):
    """A produced schedule broke a physical constraint (indicates a bug, never hidden)."""

    def __init__(self, violations: list[str]):
        super().__init__("Optimized schedule failed validation: " + "; ".join(violations))
        self.violations = violations

    def __reduce__(self):
        return (ScheduleValidationError, (self.violations,))
