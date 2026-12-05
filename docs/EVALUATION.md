# PawRescue Evaluation Report (Phase 6)

This document details the evaluation methodology, quantitative metrics, and usability scoring for **PawRescue**.

> [!IMPORTANT]
> **Synthetic Benchmark vs. Live Field Evaluation**
> The quantitative numbers reported below are **synthetic benchmark simulation results** produced deterministically by `evaluation/evaluate.py --demo` and `evaluation/sus_score.py --demo`. Live field evaluation requires collecting real labelled street-animal reports and participant SUS CSVs following `evaluation/DATASET_README.md` and `docs/SUS_QUESTIONNAIRE.md`.

---

## 1. Evaluation Methodology

1. **AI Triage Macro-F1 vs. No-AI Majority-Class Baseline**
   - Compares predicted condition classes (`injured`, `sick`, `abandoned`, `needs_assistance`) against a majority-class baseline that assigns every report to the most frequent ground-truth class.
   - Macro-F1 weights each condition class equally so rare classes are not masked by class imbalance.
2. **Duplicate Detection (Precision, Recall, F1)**
   - Evaluates candidate duplicate pairs (`pgvector` cosine similarity >= `0.85`, PostGIS/Haversine distance <= `0.5 km`, time difference <= `24.0 h`) against human-verified `is_duplicate` labels.
3. **Dispatch Simulation: FIFO vs. Priority Score ($S_{ij}$)**
   - Discrete-event simulation of citizen report -> volunteer acceptance using the exact production formula from `backend/app/services/priority.py`:
     $$S_{ij} = \alpha \cdot \text{severity}_i + \beta \cdot \ln(1 + \text{waiting\_hours}_i) + \gamma \cdot \exp(-\text{distance}_{ij} / \tau_{\text{km}})$$
   - Default simulation parameters: $\alpha = 0.5$, $\beta = 0.2$, $\gamma = 0.3$, $\tau_{\text{km}} = 5.0$, 3 volunteers, 20 km/h travel speed, 12 min on-scene handling.
   - Primary metric: **Median Report-to-Acceptance Time (minutes)** (plus P90 and High-Severity $\ge 0.75$ median).
4. **System Usability Scale (SUS)**
   - Standard 10-item SUS (`0–100` scale) scored via `evaluation/sus_score.py` (odd items `score - 1`, even items `5 - score`, multiplied by `2.5`).

---

## 2. Synthetic Benchmark Results (`--demo`)

Executed from `d:\Desktop\Paw_rescue\backend\`:

### 2.1 `evaluate.py --demo` (20 cases, 12 pairs, 3 volunteers)

| Metric | Value | Notes |
|---|---|---|
| **AI Triage Macro-F1** | **0.8473** | Accuracy: `0.8500` (20 cases) |
| **No-AI Majority Baseline Macro-F1** | **0.1429** | Majority class: `'injured'`, Accuracy: `0.4000` |
| **Macro-F1 Improvement** | **+0.7044** | AI triage outperforms majority baseline |
| **Duplicate Precision** | **0.8333** | TP=5, FP=1, FN=1, TN=5 (12 pairs) |
| **Duplicate Recall** | **0.8333** | — |
| **Duplicate F1** | **0.8333** | — |
| **FIFO Median Acceptance Time** | **35.93 min** | Mean: `32.15`, P90: `57.04`, High-Sev Median: `27.57 min` |
| **Priority Score ($S_{ij}$) Median Acceptance Time** | **15.01 min** | Mean: `19.55`, P90: `40.83`, High-Sev Median: `1.62 min` |
| **Median Acceptance Time Improvement** | **20.92 min** | Faster overall & urgent-case dispatch |

### 2.2 `sus_score.py --demo` (n=8 synthetic respondents: 5 citizens, 3 volunteers)

- **Mean SUS Score:** **82.19 / 100** (`Good`)
- **Median SUS Score:** **81.25 / 100**
- **Range:** **70.00 – 95.00**

### 2.3 Unit Tests (`pytest ../evaluation/test_evaluation.py -v`)

- **12 / 12 tests passed** (`0.09s`), verifying Macro-F1, majority-class baseline, duplicate P/R/F1, priority score formula parity, dispatch simulation, and SUS edge cases (best-case `100.0`, worst-case `0.0`, all-3s/all-5s/all-1s `50.0`, CSV loading).

---

## 3. Running Live Field Evaluation

1. Follow `evaluation/DATASET_README.md` to prepare a labelled JSON dataset from real pilot reports, then run:
   ```powershell
   uv run --no-sync python ../evaluation/evaluate.py --input path/to/field_dataset.json
   ```
2. Collect 10-item SUS responses using `docs/SUS_QUESTIONNAIRE.md` into a CSV (`respondent_id,role,q1..q10`), then run:
   ```powershell
   uv run --no-sync python ../evaluation/sus_score.py --csv path/to/field_sus.csv
   ```
