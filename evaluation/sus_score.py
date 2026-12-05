"""System Usability Scale (SUS) 10-item scorer for PawRescue.

Standard SUS scoring (Brooke, 1996):
- 10 items rated 1 (Strongly Disagree) to 5 (Strongly Agree).
- Odd items (1, 3, 5, 7, 9): contribution = score - 1
- Even items (2, 4, 6, 8, 10): contribution = 5 - score
- Total SUS score = sum(contributions) * 2.5  (range 0.0 to 100.0)

Usage:
    uv run --no-sync python evaluation/sus_score.py --demo
    uv run --no-sync python evaluation/sus_score.py --csv path/to/sus_responses.csv
"""

from __future__ import annotations

import argparse
import csv
import json
import statistics
from pathlib import Path
from typing import Any


def calculate_sus_score(responses: list[int]) -> float:
    """Compute a single respondent's SUS score on a 0-100 scale."""
    if len(responses) != 10:
        raise ValueError(f"Expected 10 SUS items, got {len(responses)}")

    total = 0
    for idx, raw_score in enumerate(responses, start=1):
        if (
            not isinstance(raw_score, int)
            or isinstance(raw_score, bool)
            or not (1 <= raw_score <= 5)
        ):
            raise ValueError(
                f"Item {idx} score must be an integer between 1 and 5, got {raw_score!r}"
            )
        if idx % 2 == 1:
            total += raw_score - 1
        else:
            total += 5 - raw_score

    return round(total * 2.5, 2)


def interpret_sus_score(score: float) -> str:
    """Return adjective rating band (Bangor et al., 2009)."""
    if score >= 85.0:
        return "Excellent"
    if score >= 72.5:
        return "Good"
    if score >= 52.0:
        return "OK / Marginal"
    return "Poor"


def summarize_sus_cohort(records: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute per-respondent and aggregate SUS statistics."""
    if not records:
        raise ValueError("No SUS response records provided")

    scored: list[dict[str, Any]] = []
    for rec in records:
        score = calculate_sus_score(rec["responses"])
        scored.append(
            {
                "respondent_id": rec.get("respondent_id", f"U{len(scored) + 1}"),
                "role": rec.get("role", "unknown"),
                "sus_score": score,
                "rating": interpret_sus_score(score),
            }
        )

    all_scores = [s["sus_score"] for s in scored]
    mean_score = round(statistics.mean(all_scores), 2)

    return {
        "count": len(scored),
        "mean_sus": mean_score,
        "median_sus": round(statistics.median(all_scores), 2),
        "min_sus": round(min(all_scores), 2),
        "max_sus": round(max(all_scores), 2),
        "overall_rating": interpret_sus_score(mean_score),
        "respondents": scored,
    }


def load_sus_csv(csv_path: Path) -> list[dict[str, Any]]:
    """Load SUS responses from a CSV file with q1..q10 (and optional respondent_id, role)."""
    records: list[dict[str, Any]] = []
    q_cols = [f"q{i}" for i in range(1, 11)]

    with csv_path.open("r", encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        if reader.fieldnames is None:
            raise ValueError("CSV file is empty or missing header row")

        normalized_fields = {name.strip().lower(): name for name in reader.fieldnames}
        missing = [col for col in q_cols if col not in normalized_fields]
        if missing:
            raise ValueError(f"CSV missing required SUS columns: {', '.join(missing)}")

        for row_idx, row in enumerate(reader, start=1):
            responses = [int(row[normalized_fields[col]].strip()) for col in q_cols]
            resp_id = (
                row[normalized_fields["respondent_id"]].strip()
                if "respondent_id" in normalized_fields
                else f"R{row_idx}"
            )
            role = (
                row[normalized_fields["role"]].strip()
                if "role" in normalized_fields
                else "participant"
            )
            records.append({"respondent_id": resp_id, "role": role, "responses": responses})

    return records


def build_demo_sus_records() -> list[dict[str, Any]]:
    """Deterministic sample SUS responses (5 citizens + 3 volunteers)."""
    return [
        {"respondent_id": "C01", "role": "citizen", "responses": [5, 2, 4, 2, 4, 2, 5, 1, 4, 2]},
        {"respondent_id": "C02", "role": "citizen", "responses": [4, 2, 4, 2, 4, 2, 4, 2, 4, 2]},
        {"respondent_id": "C03", "role": "citizen", "responses": [5, 1, 5, 2, 4, 1, 5, 1, 5, 2]},
        {"respondent_id": "C04", "role": "citizen", "responses": [4, 2, 3, 2, 4, 2, 4, 2, 4, 3]},
        {"respondent_id": "C05", "role": "citizen", "responses": [4, 1, 4, 2, 5, 2, 4, 2, 4, 2]},
        {"respondent_id": "V01", "role": "volunteer", "responses": [5, 1, 5, 1, 5, 2, 4, 1, 5, 1]},
        {"respondent_id": "V02", "role": "volunteer", "responses": [4, 2, 5, 2, 4, 2, 5, 1, 4, 2]},
        {"respondent_id": "V03", "role": "volunteer", "responses": [4, 2, 4, 1, 4, 2, 4, 2, 5, 2]},
    ]


def format_sus_report(summary: dict[str, Any], is_demo: bool) -> str:
    """Format SUS summary as human-readable text."""
    mode = "SYNTHETIC DEMO RESPONSES (n=8)" if is_demo else f"CSV INPUT (n={summary['count']})"
    lines = [
        "=" * 58,
        f"PawRescue SUS Usability Report — {mode}",
        "=" * 58,
        f"Respondents     : {summary['count']}",
        f"Mean SUS Score  : {summary['mean_sus']:.2f} / 100 ({summary['overall_rating']})",
        f"Median SUS Score: {summary['median_sus']:.2f} / 100",
        f"Range           : {summary['min_sus']:.2f} - {summary['max_sus']:.2f}",
        "",
        "Individual Scores:",
    ]
    for item in summary["respondents"]:
        lines.append(
            f"  - {item['respondent_id']} ({item['role']}): "
            f"{item['sus_score']:.2f} [{item['rating']}]"
        )
    lines.append("=" * 58)
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Score 10-item System Usability Scale (SUS) responses."
    )
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument(
        "--demo", action="store_true", help="Run with deterministic sample SUS responses."
    )
    group.add_argument("--csv", type=Path, help="Path to CSV file with q1..q10 columns.")
    parser.add_argument("--json", action="store_true", help="Output raw JSON.")
    args = parser.parse_args()

    records = build_demo_sus_records() if args.demo else load_sus_csv(args.csv)
    summary = summarize_sus_cohort(records)

    if args.json:
        print(json.dumps(summary, indent=2))
    else:
        print(format_sus_report(summary, is_demo=args.demo))


if __name__ == "__main__":
    main()
