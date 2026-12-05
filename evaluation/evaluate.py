"""PawRescue Phase 6 Evaluation Script.

Computes:
1. AI Triage Macro-F1 vs. a No-AI majority-class baseline.
2. Duplicate Detection Precision, Recall, and F1 on labelled pairs.
3. Dispatch Simulation comparing FIFO vs. Priority Score (S_ij) on
   Median Report-to-Acceptance Time (minutes).

Zero heavy dependencies required (Python 3.12 standard library only).

Usage:
    uv run --no-sync python evaluation/evaluate.py --demo
    uv run --no-sync python evaluation/evaluate.py --input path/to/dataset.json
"""

from __future__ import annotations

import argparse
import json
import math
import statistics
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class PriorityWeights:
    """Weights for priority score S_ij."""

    alpha: float = 0.5
    beta: float = 0.2
    gamma: float = 0.3
    tau_km: float = 5.0


def calculate_priority_score(
    severity: float,
    waiting_hours: float,
    distance_km: float,
    weights: PriorityWeights = PriorityWeights(),
) -> float:
    """Compute rescue priority score S_ij matching backend/app/services/priority.py.

    Formula:
        alpha * severity
        + beta * ln(1 + max(0.0, waiting_hours))
        + gamma * exp(-max(0.0, distance_km) / max(tau_km, 1e-6))
    """
    safe_waiting = max(0.0, waiting_hours)
    safe_distance = max(0.0, distance_km)
    safe_tau = max(weights.tau_km, 1e-6)

    return (
        weights.alpha * severity
        + weights.beta * math.log1p(safe_waiting)
        + weights.gamma * math.exp(-safe_distance / safe_tau)
    )


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculate great-circle distance in kilometers between two WGS84 points."""
    radius_km = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)

    a = math.sin(d_phi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    return 2.0 * radius_km * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def compute_macro_f1(y_true: list[str], y_pred: list[str]) -> dict[str, Any]:
    """Compute Macro-F1 and per-class precision/recall/F1."""
    if len(y_true) != len(y_pred):
        raise ValueError("y_true and y_pred must have the same length")
    if not y_true:
        raise ValueError("y_true and y_pred must not be empty")

    labels = sorted(set(y_true) | set(y_pred))
    per_class: dict[str, dict[str, float | int]] = {}
    f1_scores: list[float] = []

    for label in labels:
        tp = sum(1 for yt, yp in zip(y_true, y_pred, strict=True) if yt == label and yp == label)
        fp = sum(1 for yt, yp in zip(y_true, y_pred, strict=True) if yt != label and yp == label)
        fn = sum(1 for yt, yp in zip(y_true, y_pred, strict=True) if yt == label and yp != label)
        support = sum(1 for yt in y_true if yt == label)

        precision = tp / (tp + fp) if (tp + fp) > 0 else 0.0
        recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
        f1 = (2.0 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0

        per_class[label] = {
            "precision": round(precision, 4),
            "recall": round(recall, 4),
            "f1": round(f1, 4),
            "support": support,
        }
        f1_scores.append(f1)

    accuracy = sum(1 for yt, yp in zip(y_true, y_pred, strict=True) if yt == yp) / len(y_true)
    macro_f1 = sum(f1_scores) / len(f1_scores)

    return {
        "macro_f1": round(macro_f1, 4),
        "accuracy": round(accuracy, 4),
        "per_class": per_class,
        "total_samples": len(y_true),
    }


def evaluate_triage_vs_baseline(triage_cases: list[dict[str, Any]]) -> dict[str, Any]:
    """Evaluate AI triage Macro-F1 against a No-AI majority-class baseline."""
    if not triage_cases:
        raise ValueError("triage_cases must not be empty")

    y_true = [str(case["true_condition"]) for case in triage_cases]
    y_pred_ai = [str(case["ai_condition"]) for case in triage_cases]

    majority_class = Counter(y_true).most_common(1)[0][0]
    y_pred_baseline = [majority_class] * len(y_true)

    ai_metrics = compute_macro_f1(y_true, y_pred_ai)
    baseline_metrics = compute_macro_f1(y_true, y_pred_baseline)

    return {
        "ai_triage": ai_metrics,
        "no_ai_majority_baseline": {
            "majority_class": majority_class,
            **baseline_metrics,
        },
        "macro_f1_delta": round(ai_metrics["macro_f1"] - baseline_metrics["macro_f1"], 4),
    }


def compute_binary_prf(y_true: list[bool], y_pred: list[bool]) -> dict[str, Any]:
    """Compute binary Precision, Recall, and F1 for positive class (True)."""
    if len(y_true) != len(y_pred):
        raise ValueError("y_true and y_pred must have the same length")
    if not y_true:
        raise ValueError("y_true and y_pred must not be empty")

    tp = sum(1 for yt, yp in zip(y_true, y_pred, strict=True) if yt and yp)
    fp = sum(1 for yt, yp in zip(y_true, y_pred, strict=True) if not yt and yp)
    fn = sum(1 for yt, yp in zip(y_true, y_pred, strict=True) if yt and not yp)
    tn = sum(1 for yt, yp in zip(y_true, y_pred, strict=True) if not yt and not yp)

    precision = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = (2.0 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0

    return {
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
        "total_pairs": len(y_true),
    }


def evaluate_duplicates(
    duplicate_pairs: list[dict[str, Any]],
    similarity_threshold: float = 0.85,
    max_distance_km: float = 0.5,
    max_time_diff_hours: float = 24.0,
) -> dict[str, Any]:
    """Evaluate duplicate detection Precision, Recall, and F1 on labelled pairs.

    Each pair may either provide an explicit `predicted_duplicate` boolean or
    (`cosine_similarity`, `distance_km`, `time_diff_hours`) evaluated against
    the configured thresholds.
    """
    if not duplicate_pairs:
        raise ValueError("duplicate_pairs must not be empty")

    y_true: list[bool] = []
    y_pred: list[bool] = []

    for pair in duplicate_pairs:
        y_true.append(bool(pair["is_duplicate"]))
        if "predicted_duplicate" in pair:
            y_pred.append(bool(pair["predicted_duplicate"]))
        else:
            sim = float(pair["cosine_similarity"])
            dist_km = float(pair["distance_km"])
            time_h = float(pair["time_diff_hours"])
            y_pred.append(
                sim >= similarity_threshold
                and dist_km <= max_distance_km
                and time_h <= max_time_diff_hours
            )

    return compute_binary_prf(y_true, y_pred)


def simulate_dispatch(
    reports: list[dict[str, Any]],
    volunteers: list[dict[str, Any]],
    policy: str,
    weights: PriorityWeights = PriorityWeights(),
    travel_speed_kmh: float = 20.0,
    on_scene_minutes: float = 12.0,
) -> dict[str, Any]:
    """Simulate citizen report -> volunteer acceptance dispatch.

    Policies:
        - "fifo": Volunteer accepts earliest-arriving pending report.
        - "priority": Volunteer accepts pending report maximizing S_ij.

    When a volunteer accepts a report at time t_accept, they travel to the
    report location, handle the rescue, and become available again at
    t_accept + travel_minutes + on_scene_minutes.
    """
    if policy not in {"fifo", "priority"}:
        raise ValueError(f"Unsupported dispatch policy: {policy}")
    if not reports:
        raise ValueError("reports must not be empty")
    if not volunteers:
        raise ValueError("volunteers must not be empty")

    pending = sorted(
        [
            {
                "id": r["id"],
                "arrival_min": float(r["arrival_min"]),
                "severity": float(r["severity"]),
                "lat": float(r["lat"]),
                "lon": float(r["lon"]),
            }
            for r in reports
        ],
        key=lambda r: (r["arrival_min"], str(r["id"])),
    )

    vol_states = [
        {
            "id": v["id"],
            "available_min": float(v.get("available_min", 0.0)),
            "lat": float(v["lat"]),
            "lon": float(v["lon"]),
        }
        for v in volunteers
    ]

    acceptance_waits_min: list[float] = []
    high_sev_waits_min: list[float] = []

    while pending:
        # Advance simulation clock to when at least one volunteer is free
        # and at least one report has arrived.
        earliest_vol_free = min(v["available_min"] for v in vol_states)
        earliest_arrival = pending[0]["arrival_min"]
        current_time = max(earliest_vol_free, earliest_arrival)

        available_vols = [v for v in vol_states if v["available_min"] <= current_time + 1e-9]
        arrived_reports = [r for r in pending if r["arrival_min"] <= current_time + 1e-9]

        # Deterministic tie-breaking by volunteer ID
        available_vols.sort(key=lambda v: str(v["id"]))
        vol = available_vols[0]

        if policy == "fifo":
            chosen = arrived_reports[0]
        else:

            def score_fn(
                rep: dict[str, Any],
                *,
                now_min: float = current_time,
                v_lat: float = vol["lat"],
                v_lon: float = vol["lon"],
            ) -> tuple[float, float]:
                wait_hours = (now_min - rep["arrival_min"]) / 60.0
                dist_km = haversine_km(v_lat, v_lon, rep["lat"], rep["lon"])
                score = calculate_priority_score(
                    severity=rep["severity"],
                    waiting_hours=wait_hours,
                    distance_km=dist_km,
                    weights=weights,
                )
                return (score, -rep["arrival_min"])

            chosen = max(arrived_reports, key=score_fn)

        wait_min = max(0.0, current_time - chosen["arrival_min"])
        acceptance_waits_min.append(wait_min)
        if chosen["severity"] >= 0.75:
            high_sev_waits_min.append(wait_min)

        dist_km = haversine_km(vol["lat"], vol["lon"], chosen["lat"], chosen["lon"])
        travel_min = (dist_km / max(travel_speed_kmh, 1e-6)) * 60.0

        vol["available_min"] = current_time + travel_min + on_scene_minutes
        vol["lat"] = chosen["lat"]
        vol["lon"] = chosen["lon"]

        pending.remove(chosen)

    sorted_waits = sorted(acceptance_waits_min)
    p90_idx = min(len(sorted_waits) - 1, math.ceil(0.9 * len(sorted_waits)) - 1)

    return {
        "policy": policy,
        "total_reports": len(reports),
        "median_acceptance_time_min": round(statistics.median(acceptance_waits_min), 2),
        "mean_acceptance_time_min": round(statistics.mean(acceptance_waits_min), 2),
        "p90_acceptance_time_min": round(sorted_waits[p90_idx], 2),
        "high_severity_median_min": (
            round(statistics.median(high_sev_waits_min), 2) if high_sev_waits_min else None
        ),
    }


def evaluate_dispatch(
    reports: list[dict[str, Any]],
    volunteers: list[dict[str, Any]],
    weights: PriorityWeights = PriorityWeights(),
) -> dict[str, Any]:
    """Compare FIFO vs Priority Score (S_ij) dispatch policies."""
    fifo_res = simulate_dispatch(reports, volunteers, policy="fifo", weights=weights)
    prio_res = simulate_dispatch(reports, volunteers, policy="priority", weights=weights)

    median_diff = round(
        fifo_res["median_acceptance_time_min"] - prio_res["median_acceptance_time_min"],
        2,
    )
    return {
        "fifo": fifo_res,
        "priority_score": prio_res,
        "median_improvement_min": median_diff,
    }


def build_demo_dataset() -> dict[str, Any]:
    """Deterministic 20-case synthetic benchmark dataset (Dhaka coordinates)."""
    # 20 triage cases across 4 condition classes: injured, sick, abandoned, needs_assistance
    triage_cases = [
        {
            "id": "R01",
            "species": "dog",
            "true_condition": "injured",
            "ai_condition": "injured",
            "severity": 0.92,
            "arrival_min": 0,
            "lat": 23.7465,
            "lon": 90.3760,
        },
        {
            "id": "R02",
            "species": "cat",
            "true_condition": "sick",
            "ai_condition": "sick",
            "severity": 0.68,
            "arrival_min": 4,
            "lat": 23.7925,
            "lon": 90.4078,
        },
        {
            "id": "R03",
            "species": "dog",
            "true_condition": "injured",
            "ai_condition": "injured",
            "severity": 0.88,
            "arrival_min": 8,
            "lat": 23.7510,
            "lon": 90.3910,
        },
        {
            "id": "R04",
            "species": "dog",
            "true_condition": "abandoned",
            "ai_condition": "abandoned",
            "severity": 0.45,
            "arrival_min": 12,
            "lat": 23.8103,
            "lon": 90.4125,
        },
        {
            "id": "R05",
            "species": "cat",
            "true_condition": "injured",
            "ai_condition": "sick",
            "severity": 0.79,
            "arrival_min": 15,
            "lat": 23.7480,
            "lon": 90.3785,
        },
        {
            "id": "R06",
            "species": "dog",
            "true_condition": "needs_assistance",
            "ai_condition": "needs_assistance",
            "severity": 0.52,
            "arrival_min": 20,
            "lat": 23.7940,
            "lon": 90.4050,
        },
        {
            "id": "R07",
            "species": "dog",
            "true_condition": "injured",
            "ai_condition": "injured",
            "severity": 0.95,
            "arrival_min": 23,
            "lat": 23.7525,
            "lon": 90.3935,
        },
        {
            "id": "R08",
            "species": "cat",
            "true_condition": "sick",
            "ai_condition": "sick",
            "severity": 0.61,
            "arrival_min": 28,
            "lat": 23.7495,
            "lon": 90.3802,
        },
        {
            "id": "R09",
            "species": "dog",
            "true_condition": "abandoned",
            "ai_condition": "needs_assistance",
            "severity": 0.40,
            "arrival_min": 31,
            "lat": 23.8120,
            "lon": 90.4150,
        },
        {
            "id": "R10",
            "species": "bird",
            "true_condition": "injured",
            "ai_condition": "injured",
            "severity": 0.84,
            "arrival_min": 35,
            "lat": 23.7910,
            "lon": 90.4090,
        },
        {
            "id": "R11",
            "species": "dog",
            "true_condition": "sick",
            "ai_condition": "sick",
            "severity": 0.71,
            "arrival_min": 40,
            "lat": 23.7540,
            "lon": 90.3890,
        },
        {
            "id": "R12",
            "species": "cat",
            "true_condition": "abandoned",
            "ai_condition": "abandoned",
            "severity": 0.48,
            "arrival_min": 44,
            "lat": 23.7470,
            "lon": 90.3750,
        },
        {
            "id": "R13",
            "species": "dog",
            "true_condition": "injured",
            "ai_condition": "injured",
            "severity": 0.90,
            "arrival_min": 48,
            "lat": 23.8090,
            "lon": 90.4110,
        },
        {
            "id": "R14",
            "species": "dog",
            "true_condition": "needs_assistance",
            "ai_condition": "needs_assistance",
            "severity": 0.55,
            "arrival_min": 52,
            "lat": 23.7930,
            "lon": 90.4065,
        },
        {
            "id": "R15",
            "species": "cat",
            "true_condition": "injured",
            "ai_condition": "injured",
            "severity": 0.82,
            "arrival_min": 56,
            "lat": 23.7505,
            "lon": 90.3920,
        },
        {
            "id": "R16",
            "species": "dog",
            "true_condition": "sick",
            "ai_condition": "injured",
            "severity": 0.64,
            "arrival_min": 60,
            "lat": 23.7460,
            "lon": 90.3770,
        },
        {
            "id": "R17",
            "species": "cat",
            "true_condition": "needs_assistance",
            "ai_condition": "needs_assistance",
            "severity": 0.49,
            "arrival_min": 65,
            "lat": 23.8115,
            "lon": 90.4135,
        },
        {
            "id": "R18",
            "species": "dog",
            "true_condition": "injured",
            "ai_condition": "injured",
            "severity": 0.91,
            "arrival_min": 70,
            "lat": 23.7920,
            "lon": 90.4080,
        },
        {
            "id": "R19",
            "species": "dog",
            "true_condition": "abandoned",
            "ai_condition": "abandoned",
            "severity": 0.43,
            "arrival_min": 75,
            "lat": 23.7530,
            "lon": 90.3900,
        },
        {
            "id": "R20",
            "species": "cat",
            "true_condition": "sick",
            "ai_condition": "sick",
            "severity": 0.66,
            "arrival_min": 80,
            "lat": 23.7485,
            "lon": 90.3790,
        },
    ]

    # 12 labelled candidate pairs for duplicate detection evaluation
    duplicate_pairs = [
        {
            "pair_id": "P01",
            "cosine_similarity": 0.94,
            "distance_km": 0.08,
            "time_diff_hours": 0.5,
            "is_duplicate": True,
        },
        {
            "pair_id": "P02",
            "cosine_similarity": 0.91,
            "distance_km": 0.15,
            "time_diff_hours": 1.2,
            "is_duplicate": True,
        },
        {
            "pair_id": "P03",
            "cosine_similarity": 0.88,
            "distance_km": 0.22,
            "time_diff_hours": 2.0,
            "is_duplicate": True,
        },
        {
            "pair_id": "P04",
            "cosine_similarity": 0.86,
            "distance_km": 0.35,
            "time_diff_hours": 3.5,
            "is_duplicate": True,
        },
        {
            "pair_id": "P05",
            "cosine_similarity": 0.81,
            "distance_km": 0.18,
            "time_diff_hours": 1.0,
            "is_duplicate": True,
        },  # FN (below 0.85)
        {
            "pair_id": "P06",
            "cosine_similarity": 0.87,
            "distance_km": 0.12,
            "time_diff_hours": 4.0,
            "is_duplicate": False,
        },  # FP (similar dog nearby)
        {
            "pair_id": "P07",
            "cosine_similarity": 0.89,
            "distance_km": 1.40,
            "time_diff_hours": 1.0,
            "is_duplicate": False,
        },  # TN (too far)
        {
            "pair_id": "P08",
            "cosine_similarity": 0.62,
            "distance_km": 0.09,
            "time_diff_hours": 0.8,
            "is_duplicate": False,
        },  # TN (low sim)
        {
            "pair_id": "P09",
            "cosine_similarity": 0.90,
            "distance_km": 0.10,
            "time_diff_hours": 36.0,
            "is_duplicate": False,
        },  # TN (outside window)
        {
            "pair_id": "P10",
            "cosine_similarity": 0.72,
            "distance_km": 2.50,
            "time_diff_hours": 5.0,
            "is_duplicate": False,
        },
        {
            "pair_id": "P11",
            "cosine_similarity": 0.93,
            "distance_km": 0.05,
            "time_diff_hours": 0.3,
            "is_duplicate": True,
        },
        {
            "pair_id": "P12",
            "cosine_similarity": 0.55,
            "distance_km": 0.40,
            "time_diff_hours": 6.0,
            "is_duplicate": False,
        },
    ]

    volunteers = [
        {"id": "V1", "lat": 23.7475, "lon": 90.3775, "available_min": 0.0},
        {"id": "V2", "lat": 23.7925, "lon": 90.4075, "available_min": 0.0},
        {"id": "V3", "lat": 23.8100, "lon": 90.4125, "available_min": 0.0},
    ]

    return {
        "triage_cases": triage_cases,
        "duplicate_pairs": duplicate_pairs,
        "volunteers": volunteers,
    }


def run_evaluation(
    dataset: dict[str, Any], weights: PriorityWeights = PriorityWeights()
) -> dict[str, Any]:
    """Run all three Phase 6 quantitative evaluations."""
    triage_res = evaluate_triage_vs_baseline(dataset["triage_cases"])
    dup_res = evaluate_duplicates(dataset["duplicate_pairs"])
    dispatch_res = evaluate_dispatch(
        reports=dataset["triage_cases"],
        volunteers=dataset["volunteers"],
        weights=weights,
    )
    return {
        "triage": triage_res,
        "duplicates": dup_res,
        "dispatch": dispatch_res,
    }


def format_report(results: dict[str, Any], is_demo: bool) -> str:
    """Format evaluation results into a readable summary."""
    triage = results["triage"]
    dup = results["duplicates"]
    disp = results["dispatch"]

    mode_label = (
        "SYNTHETIC DEMO BENCHMARK (20 cases, 12 pairs, 3 volunteers)"
        if is_demo
        else "CUSTOM DATASET"
    )
    lines = [
        "=" * 64,
        f"PawRescue Evaluation Report — {mode_label}",
        "=" * 64,
        "",
        "1. AI Triage vs. No-AI Majority-Class Baseline",
        f"   Total Cases             : {triage['ai_triage']['total_samples']}",
        (
            f"   AI Triage Macro-F1      : {triage['ai_triage']['macro_f1']:.4f} "
            f"(Accuracy: {triage['ai_triage']['accuracy']:.4f})"
        ),
        f"   No-AI Baseline Macro-F1 : {triage['no_ai_majority_baseline']['macro_f1']:.4f} "
        f"(Majority class: '{triage['no_ai_majority_baseline']['majority_class']}', "
        f"Accuracy: {triage['no_ai_majority_baseline']['accuracy']:.4f})",
        f"   Macro-F1 Improvement    : +{triage['macro_f1_delta']:.4f}",
        "",
        "2. Duplicate Detection (Labelled Pairs)",
        (
            f"   Total Pairs             : {dup['total_pairs']} "
            f"(TP={dup['tp']}, FP={dup['fp']}, FN={dup['fn']}, TN={dup['tn']})"
        ),
        f"   Precision               : {dup['precision']:.4f}",
        f"   Recall                  : {dup['recall']:.4f}",
        f"   F1 Score                : {dup['f1']:.4f}",
        "",
        "3. Dispatch Simulation: FIFO vs. Priority Score (S_ij)",
        f"   FIFO Median Acceptance  : {disp['fifo']['median_acceptance_time_min']:.2f} min "
        f"(Mean: {disp['fifo']['mean_acceptance_time_min']:.2f}, "
        f"P90: {disp['fifo']['p90_acceptance_time_min']:.2f}, "
        f"High-Sev Median: {disp['fifo']['high_severity_median_min']} min)",
        (
            "   S_ij Median Acceptance  : "
            f"{disp['priority_score']['median_acceptance_time_min']:.2f} min "
            f"(Mean: {disp['priority_score']['mean_acceptance_time_min']:.2f}, "
            f"P90: {disp['priority_score']['p90_acceptance_time_min']:.2f}, "
            f"High-Sev Median: {disp['priority_score']['high_severity_median_min']} min)"
        ),
        f"   Median Improvement      : {disp['median_improvement_min']:.2f} min",
        "=" * 64,
    ]
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Evaluate PawRescue triage, duplicate detection, and dispatch."
    )
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument(
        "--demo", action="store_true", help="Run deterministic 20-case synthetic benchmark."
    )
    group.add_argument("--input", type=Path, help="Path to evaluation dataset JSON file.")
    parser.add_argument(
        "--json", action="store_true", help="Output raw JSON instead of formatted text."
    )
    args = parser.parse_args()

    if args.demo:
        dataset = build_demo_dataset()
    else:
        with args.input.open("r", encoding="utf-8") as fh:
            dataset = json.load(fh)

    results = run_evaluation(dataset)
    if args.json:
        print(json.dumps(results, indent=2))
    else:
        print(format_report(results, is_demo=args.demo))


if __name__ == "__main__":
    main()
