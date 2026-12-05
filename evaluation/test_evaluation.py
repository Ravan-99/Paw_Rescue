"""Unit tests for PawRescue Phase 6 evaluation and SUS scoring scripts."""

from __future__ import annotations

import math
import sys
from pathlib import Path

import pytest

EVAL_DIR = Path(__file__).resolve().parent
if str(EVAL_DIR) not in sys.path:
    sys.path.insert(0, str(EVAL_DIR))

from evaluate import (  # noqa: E402
    PriorityWeights,
    build_demo_dataset,
    calculate_priority_score,
    compute_binary_prf,
    compute_macro_f1,
    evaluate_duplicates,
    evaluate_triage_vs_baseline,
    run_evaluation,
    simulate_dispatch,
)
from sus_score import (  # noqa: E402
    build_demo_sus_records,
    calculate_sus_score,
    interpret_sus_score,
    load_sus_csv,
    summarize_sus_cohort,
)


def test_macro_f1_perfect() -> None:
    y_true = ["injured", "sick", "abandoned", "needs_assistance"]
    y_pred = ["injured", "sick", "abandoned", "needs_assistance"]
    res = compute_macro_f1(y_true, y_pred)
    assert res["macro_f1"] == 1.0
    assert res["accuracy"] == 1.0


def test_macro_f1_handles_missing_predicted_class() -> None:
    y_true = ["injured", "injured", "sick", "abandoned"]
    y_pred = ["injured", "injured", "injured", "injured"]
    res = compute_macro_f1(y_true, y_pred)
    assert res["per_class"]["sick"]["f1"] == 0.0
    assert res["per_class"]["abandoned"]["f1"] == 0.0
    assert res["macro_f1"] == pytest.approx((2 / 3) / 3, abs=1e-4)


def test_evaluate_triage_vs_baseline_demo() -> None:
    dataset = build_demo_dataset()
    res = evaluate_triage_vs_baseline(dataset["triage_cases"])
    assert res["ai_triage"]["macro_f1"] > res["no_ai_majority_baseline"]["macro_f1"]
    assert res["macro_f1_delta"] > 0.0


def test_duplicate_prf_perfect() -> None:
    res = compute_binary_prf([True, True, False, False], [True, True, False, False])
    assert res["precision"] == 1.0
    assert res["recall"] == 1.0
    assert res["f1"] == 1.0


def test_evaluate_duplicates_thresholds() -> None:
    pairs = [
        {
            "cosine_similarity": 0.92,
            "distance_km": 0.1,
            "time_diff_hours": 1.0,
            "is_duplicate": True,
        },
        {
            "cosine_similarity": 0.89,
            "distance_km": 1.5,
            "time_diff_hours": 1.0,
            "is_duplicate": False,
        },
        {
            "cosine_similarity": 0.60,
            "distance_km": 0.1,
            "time_diff_hours": 1.0,
            "is_duplicate": False,
        },
    ]
    res = evaluate_duplicates(
        pairs, similarity_threshold=0.85, max_distance_km=0.5, max_time_diff_hours=24.0
    )
    assert res["precision"] == 1.0
    assert res["recall"] == 1.0
    assert res["f1"] == 1.0


def test_priority_score_formula() -> None:
    weights = PriorityWeights(alpha=0.5, beta=0.2, gamma=0.3, tau_km=5.0)
    score = calculate_priority_score(
        severity=0.8, waiting_hours=2.0, distance_km=1.0, weights=weights
    )
    expected = 0.5 * 0.8 + 0.2 * math.log1p(2.0) + 0.3 * math.exp(-1.0 / 5.0)
    assert score == pytest.approx(expected, rel=1e-6)


def test_dispatch_simulation_demo() -> None:
    dataset = build_demo_dataset()
    res = run_evaluation(dataset)
    fifo_med = res["dispatch"]["fifo"]["median_acceptance_time_min"]
    prio_med = res["dispatch"]["priority_score"]["median_acceptance_time_min"]
    assert fifo_med >= 0.0
    assert prio_med >= 0.0
    assert (
        res["dispatch"]["priority_score"]["high_severity_median_min"]
        <= res["dispatch"]["fifo"]["high_severity_median_min"]
    )


def test_simulate_dispatch_invalid_policy() -> None:
    with pytest.raises(ValueError, match="Unsupported dispatch policy"):
        simulate_dispatch(
            reports=[{"id": "1", "arrival_min": 0, "severity": 0.5, "lat": 23.7, "lon": 90.4}],
            volunteers=[{"id": "v1", "lat": 23.7, "lon": 90.4}],
            policy="random",
        )


def test_sus_score_exact_benchmarks() -> None:
    assert calculate_sus_score([5, 1, 5, 1, 5, 1, 5, 1, 5, 1]) == 100.0
    assert calculate_sus_score([1, 5, 1, 5, 1, 5, 1, 5, 1, 5]) == 0.0
    assert calculate_sus_score([3, 3, 3, 3, 3, 3, 3, 3, 3, 3]) == 50.0
    assert calculate_sus_score([5, 5, 5, 5, 5, 5, 5, 5, 5, 5]) == 50.0
    assert calculate_sus_score([1, 1, 1, 1, 1, 1, 1, 1, 1, 1]) == 50.0


def test_sus_score_validation() -> None:
    with pytest.raises(ValueError, match="Expected 10 SUS items"):
        calculate_sus_score([5, 1, 5])
    with pytest.raises(ValueError, match="between 1 and 5"):
        calculate_sus_score([5, 1, 5, 1, 6, 1, 5, 1, 5, 1])


def test_sus_csv_and_cohort(tmp_path: Path) -> None:
    csv_file = tmp_path / "sus.csv"
    csv_file.write_text(
        "respondent_id,role,q1,q2,q3,q4,q5,q6,q7,q8,q9,q10\n"
        "U1,citizen,5,1,5,1,5,1,5,1,5,1\n"
        "U2,volunteer,3,3,3,3,3,3,3,3,3,3\n",
        encoding="utf-8",
    )
    records = load_sus_csv(csv_file)
    summary = summarize_sus_cohort(records)
    assert summary["count"] == 2
    assert summary["mean_sus"] == 75.0
    assert summary["overall_rating"] == "Good"
    assert interpret_sus_score(100.0) == "Excellent"


def test_sus_demo_cohort() -> None:
    summary = summarize_sus_cohort(build_demo_sus_records())
    assert summary["count"] == 8
    assert 0.0 <= summary["mean_sus"] <= 100.0
