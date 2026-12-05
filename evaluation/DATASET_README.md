# PawRescue Evaluation Dataset Guide

This guide explains how to collect, label, and format a street-animal evaluation mini-dataset for PawRescue, and how to run `evaluate.py` against it.

## 1. Dataset Structure (JSON)

`evaluation/evaluate.py` accepts a JSON file via `--input <path/to/dataset.json>` with three top-level keys:

1. `triage_cases`: List of individual street-animal reports with ground-truth labels and AI predictions.
2. `duplicate_pairs`: List of labelled report pairs (`is_duplicate: true | false`) with either `predicted_duplicate` or (`cosine_similarity`, `distance_km`, `time_diff_hours`).
3. `volunteers`: List of volunteer starting locations (`id`, `lat`, `lon`, `available_min`) for dispatch simulation.

### Minimal JSON Schema Example

```json
{
  "triage_cases": [
    {
      "id": "R01",
      "species": "dog",
      "true_condition": "injured",
      "ai_condition": "injured",
      "severity": 0.92,
      "arrival_min": 0,
      "lat": 23.7465,
      "lon": 90.3760
    }
  ],
  "duplicate_pairs": [
    {
      "pair_id": "P01",
      "cosine_similarity": 0.94,
      "distance_km": 0.08,
      "time_diff_hours": 0.5,
      "is_duplicate": true
    }
  ],
  "volunteers": [
    {
      "id": "V1",
      "lat": 23.7475,
      "lon": 90.3775,
      "available_min": 0.0
    }
  ]
}
```

## 2. Labelling Guidelines

- **Images & Privacy**: Collect street-animal photos (dogs, cats, birds, etc.) resized/compressed to `<= 1 MB`. Strip EXIF metadata if sharing publicly, and avoid capturing identifiable faces or license plates.
- **Species**: Label as `dog`, `cat`, `bird`, or `other`.
- **Condition (`true_condition`)**: Use one of the 4 PawRescue classes:
  - `injured` — visible wounds, limping, bleeding, or trauma
  - `sick` — lethargy, skin disease, respiratory distress, or malnutrition
  - `abandoned` — discarded pets, puppies/kittens left in boxes/roadsides
  - `needs_assistance` — trapped, entangled, or in immediate traffic danger without visible injury
- **Severity (`[0.0, 1.0]`)**: Continuous urgency score (`0.80–1.00` critical/life-threatening, `0.50–0.79` moderate, `0.00–0.49` low).
- **Duplicate Pairs**:
  - **Positive (`is_duplicate: true`)**: Two reports of the *same* individual animal within the same area (`<= 0.5 km`) and time window (`<= 24 hours`), e.g. photographed from different angles or lighting.
  - **Hard Negatives (`is_duplicate: false`)**: Different animals of the same species/color in nearby locations, or the same location reported > 24 hours apart.
- **Geo Coordinates**: Record WGS84 `lat` / `lon` (e.g., Dhaka neighborhoods or your local test area) and relative `arrival_min` timestamps in minutes from the start of the observation window.

## 3. Running `evaluate.py`

Run from `d:\Desktop\Paw_rescue\backend\` (or any Python 3.12+ environment — no external dependencies are required):

```powershell
# Run deterministic 20-case synthetic benchmark
uv run --no-sync python ../evaluation/evaluate.py --demo

# Run on your custom labelled dataset
uv run --no-sync python ../evaluation/evaluate.py --input ../evaluation/my_dataset.json

# Machine-readable JSON output
uv run --no-sync python ../evaluation/evaluate.py --demo --json
```
