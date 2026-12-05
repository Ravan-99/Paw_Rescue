# PawRescue System Usability Scale (SUS) Questionnaire

This is the standard 10-item System Usability Scale (Brooke, 1996) adapted for **PawRescue** citizen reporters and verified volunteers.

## Instructions for Participants / অংশগ্রহণকারীদের জন্য নির্দেশনা

Please rate each statement from **1 (Strongly Disagree)** to **5 (Strongly Agree)** based on your experience using PawRescue.

**সংক্ষিপ্ত বাংলা সারসংক্ষেপ:** PawRescue অ্যাপটি ব্যবহার করার অভিজ্ঞতার ভিত্তিতে নিচের ১০টি বিবৃতির প্রতিটিতে **১ (সম্পূর্ণ অসম্মত)** থেকে **৫ (সম্পূর্ণ সম্মত)** পর্যন্ত নম্বর দিন। (অদ্ভুত/বিজোড় নম্বর প্রশ্নগুলো ইতিবাচক এবং জোড় নম্বর প্রশ্নগুলো জটিলতা সংক্রান্ত।)

| Scale | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Meaning | Strongly Disagree (সম্পূর্ণ অসম্মত) | Disagree (অসম্মত) | Neutral (নিরপেক্ষ) | Agree (সম্মত) | Strongly Agree (সম্পূর্ণ সম্মত) |

---

## Questionnaire (10 Items)

| # | Statement (English) | বাংলা সারসংক্ষেপ | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|---|
| 1 | I think that I would like to use PawRescue frequently when reporting or rescuing street animals. | আমি রাস্তার প্রাণী রিপোর্ট বা উদ্ধারে PawRescue নিয়মিত ব্যবহার করতে চাই। | [ ] | [ ] | [ ] | [ ] | [ ] |
| 2 | I found PawRescue unnecessarily complex. | আমার কাছে PawRescue অপ্রয়োজনীয়ভাবে জটিল মনে হয়েছে। | [ ] | [ ] | [ ] | [ ] | [ ] |
| 3 | I thought PawRescue was easy to use. | আমার কাছে PawRescue ব্যবহার করা সহজ মনে হয়েছে। | [ ] | [ ] | [ ] | [ ] | [ ] |
| 4 | I think that I would need the support of a technical person to be able to use PawRescue. | PawRescue ব্যবহার করতে আমার কারিগরি সহায়তার প্রয়োজন হবে বলে মনে করি। | [ ] | [ ] | [ ] | [ ] | [ ] |
| 5 | I found the various functions in PawRescue (photo/voice report, map, triage, status tracking) were well integrated. | PawRescue-এর বিভিন্ন ফিচার (ছবি/ভয়েস রিপোর্ট, ম্যাপ, স্ট্যাটাস ট্র্যাকিং) সুসংগঠিত ছিল। | [ ] | [ ] | [ ] | [ ] | [ ] |
| 6 | I thought there was too much inconsistency in PawRescue. | PawRescue-তে অনেক অসামঞ্জস্য ছিল বলে মনে হয়েছে। | [ ] | [ ] | [ ] | [ ] | [ ] |
| 7 | I would imagine that most people would learn to use PawRescue very quickly. | আমার মনে হয় বেশিরভাগ মানুষ খুব দ্রুত PawRescue ব্যবহার করতে শিখে যাবে। | [ ] | [ ] | [ ] | [ ] | [ ] |
| 8 | I found PawRescue very cumbersome to use. | PawRescue ব্যবহার করা আমার কাছে বেশ ঝামেলাপূর্ণ মনে হয়েছে। | [ ] | [ ] | [ ] | [ ] | [ ] |
| 9 | I felt very confident using PawRescue. | PawRescue ব্যবহার করার সময় আমি আত্মবিশ্বাসী বোধ করেছি। | [ ] | [ ] | [ ] | [ ] | [ ] |
| 10 | I needed to learn a lot of things before I could get going with PawRescue. | PawRescue ব্যবহার শুরু করার আগে আমাকে অনেক কিছু শিখতে হয়েছে। | [ ] | [ ] | [ ] | [ ] | [ ] |

---

## Scoring & Automation

- **Odd items (1, 3, 5, 7, 9):** `score - 1`
- **Even items (2, 4, 6, 8, 10):** `5 - score`
- **Total SUS Score:** `sum(adjusted_scores) * 2.5` (range: `0` to `100`; benchmark average is `68`).

Record responses in a CSV file with columns `respondent_id,role,q1,q2,q3,q4,q5,q6,q7,q8,q9,q10` and score them with:

```powershell
uv run --no-sync python ../evaluation/sus_score.py --csv path/to/responses.csv
```
