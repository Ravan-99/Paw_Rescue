# PawRescue — Gemini Vision AI Rescue Brief Demo

> **Assistive Suggestion Notice:** All AI outputs (`AIRescueBrief`) are **assistive suggestions only**, never a veterinary diagnosis or confirmed medical assessment. Human volunteers retain final triage authority.  
> **Privacy Notice:** When `GEMINI_API_KEY` is configured on the Flask backend, uploaded report photos are resized/compressed and transmitted to Google's Gemini API (`google-genai`) for structured visual triage. Images and API keys are never logged.

---

## Model & Reliability Configuration
- **SDK:** `google-genai` (official Google GenAI Python SDK, backend-only)
- **Default Model:** `gemini-3.8-flash` (configurable via `GEMINI_MODEL` in `backend/.env`)
- **Structured Output:** Pydantic `AIRescueBrief` schema (`response_mime_type="application/json"`, `response_schema`)
- **Graceful Degradation:** If `GEMINI_API_KEY` is missing or the API times out / returns HTTP 429 after retries, reports still submit using `build_manual_fallback_brief` (`"AI unavailable - manual triage"`).

---

## Test Photo Set (`/docs/ai-demo/`)

| # | File | Scenario | Source / License | Live Gemini Output Status |
|---|---|---|---|---|
| 01 | `01-street-dog-dhaka.jpg` | Street dog in urban Dhaka | Project asset derived from `frontend/public/images/street-dog-dhaka.jpg` (CSE-472 Group 7) | **UNVERIFIED** (`GEMINI_API_KEY` not set in `backend/.env`) |
| 02 | `02-kitten-dhaka.jpg` | Stray kitten in alley | Project asset derived from `frontend/public/images/kitten-dhaka.jpg` (CSE-472 Group 7) | **UNVERIFIED** (`GEMINI_API_KEY` not set) |
| 03 | `03-welcome-dhaka-dog.jpg` | Nighttime street dog | Project asset derived from `frontend/public/images/welcome-dhaka-dog.jpg` (CSE-472 Group 7) | **UNVERIFIED** (`GEMINI_API_KEY` not set) |
| 04 | `04-street-dog-closeup.jpg` | Close-up street dog | Derived crop from `01-street-dog-dhaka.jpg` (CSE-472 Group 7) | **UNVERIFIED** (`GEMINI_API_KEY` not set) |
| 05 | `05-kitten-lowlight.jpg` | Low-light kitten | Derived crop/tone from `02-kitten-dhaka.jpg` (CSE-472 Group 7) | **UNVERIFIED** (`GEMINI_API_KEY` not set) |
| 06 | `06-dog-blurry-motion.jpg` | Motion-blurred dog | Derived blur from `01-street-dog-dhaka.jpg` (CSE-472 Group 7) | **UNVERIFIED** (`GEMINI_API_KEY` not set) |
| 07 | `07-non-animal-street.jpg` | Empty street (no animal) | Synthetic test frame (CSE-472 Group 7, CC0) | **UNVERIFIED** (`GEMINI_API_KEY` not set) |
| 08 | `08-occluded-low-visibility.jpg` | Heavily occluded scene | Synthetic test frame (CSE-472 Group 7, CC0) | **UNVERIFIED** (`GEMINI_API_KEY` not set) |
| 09 | `09-ambiguous-silhouette.jpg` | Ambiguous silhouette | Synthetic test frame (CSE-472 Group 7, CC0) | **UNVERIFIED** (`GEMINI_API_KEY` not set) |

---

## How to Generate Real Gemini Briefs & Latencies Locally
Once `GEMINI_API_KEY` is added to `backend/.env`, run from `backend/`:

```bash
uv run python -c "
import glob, time, json
from dotenv import load_dotenv
load_dotenv('.env')
from app.services.ai_triage import get_ai_triage_service
svc = get_ai_triage_service()
for path in sorted(glob.glob('../docs/ai-demo/*.jpg')):
    t0 = time.perf_counter()
    res = svc.analyze_image(open(path, 'rb').read(), description='Street animal report', reporter_condition='injured')
    dt = (time.perf_counter() - t0) * 1000
    print(path, f'{dt:.0f}ms', json.dumps(res, ensure_ascii=False)[:220])
"
```
