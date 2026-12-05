"""Priority scoring service for ranking animal rescue reports."""

import math


def calculate_priority_score(
    severity: float,
    waiting_hours: float,
    distance_km: float,
    alpha: float,
    beta: float,
    gamma: float,
    tau_km: float,
) -> float:
    """Compute rescue priority score S_ij.

    Formula:
        alpha * severity
        + beta * ln(1 + max(0.0, waiting_hours))
        + gamma * exp(-max(0.0, distance_km) / max(tau_km, 1e-6))
    """
    safe_waiting = max(0.0, waiting_hours)
    safe_distance = max(0.0, distance_km)
    safe_tau = max(tau_km, 1e-6)

    return (
        alpha * severity
        + beta * math.log1p(safe_waiting)
        + gamma * math.exp(-safe_distance / safe_tau)
    )
