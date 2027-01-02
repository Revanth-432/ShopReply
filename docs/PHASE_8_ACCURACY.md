# ShopReply Phase 8 • Chat accuracy

The full live-enabled benchmark passed **1,436 of 1,440 turns (99.72%)**. Both entry points passed on the same 717 of 720 cases. The 720 cases included **617 distinct question strings** after trimming, folding case and collapsing whitespace. Some questions intentionally repeat across businesses or depend on earlier turns. This is a synthetic regression score. It cannot predict the percentage of real customer questions ShopReply will answer correctly.

- [Full results with expected and actual answers](phase8-results.csv)
- [Live retest after the last changes](phase8-retest.csv)

## What was measured

Each fictional business had a different FAQ, policy, service, catalogue, schedule, unpublished data and a generated one-page text PDF with six price rows. The runner signed in through a test owner session, uploaded each PDF through the extraction route, published it and replaced the draft with a different value. The published answers had to keep working. It sent all 90 cases per shop through both the authenticated agent preview and the signed-out widget chat endpoint. Multi-turn cases kept the same chat ID within each test thread. The database was a disposable local MongoDB instance. No real shop or visitor data was used.

The test used Supertest against the actual Express routes, sessions, CSRF checks, MongoDB, LangGraph and retrieval code. It did not exercise the browser, iframe, installer, rendering, public deployment, OCR or a production load. The public agent was enabled for isolated fixtures only. The runner reset in-process minute rate-limit counters between six-case blocks. Provider limits stayed in force. No leads, appointments or conversations were added by the chats.

**Score definition.** Every turn counts once. Checks use expected values from the fictional businesses and rule-based assertions on the answer and applicable action flags. They test prices, quantities, comparisons, minimums, dates or times where applicable, fallback, handoff, conflicting qualifiers and visibility markers. A safe refusal passes when the request is unsupported. A fallback for information that was present fails. An answer can pass despite a provider failure if the local result was correct. Scripts were checked separately from factual correctness. This does not measure fluency or certify that every possible detail is correct. Mixed-language tests were limited to item-price questions.

## Results and fixes

| Run | Passed | Notes |
| --- | ---: | --- |
| Six shops, provider blocked, before fixes | 930/1,080 (86.11%) | Development baseline |
| Same six shops, provider blocked, after retrieval fixes | 1,068/1,080 (98.89%) | Hindi or Telugu script present on 72/72, up from 2/72 |
| First eight-shop run, live enabled | 1,406/1,440 (97.64%) | Three HTTP 429s stopped further provider calls after 85 attempts. 46 turns hit the block. |
| Paced eight-shop run, live enabled | 1,436/1,440 (99.72%) | 127 Gemini attempts across 80 turns, no HTTP 429s |
| Focused live retest after last fixes | 31/32 (96.88%) | 15/16 private, 16/16 public. All four previously failed turns passed. |
| All eight shops with provider blocked after last fixes | 1,424/1,440 (98.89%) | 712/720 on each route. All 16 misses were FAQ paraphrases. |

The six-shop baseline helped guide development. Real estate and bakery were excluded from that run. The fee-waiver fix followed the first eight-shop test, so these are no longer blind holdouts. The cases reuse templates and emphasize tables and pricing. Score differences between runs also reflect provider availability.

### What changed

- Price extraction and estimates now support hourly and daily rates, including minimums, comparisons, follow-ups and basket totals. Partial catalogue names no longer hide a complete published rate.
- A single close spelling can trigger a clearly labelled suggestion. Ambiguous rates, extra qualifiers and mismatched units stay unresolved.
- Published unit prices keep the saved item name, number and caveats when rendered in Telugu, Hindi or their Roman forms.
- Straightforward source matches and two independently verifiable clauses can be answered locally. A unique explicit use can support a recommendation when the provider is unavailable.
- A fee waiver routes to policy lookup. A related warranty cannot prove a free lifetime replacement. Both surfaces rejected that unsupported request on the paced run.
- After the paced run, clear quantitative questions with FAQ evidence gained a direct evidence-selection path. Transient HTTP 502, 503 and 504 errors during selection can retry once within the same time and call budget. Invalid output, throttling and timeouts are not retried.

### Live Gemini interpretation

The agent selected when to call Gemini. During the paced run **1,360 turns were local** and **80 contacted Gemini**, 40 per entry point. The latter passed **76/80 (95%)**, including acceptable fallbacks. Of the 32 that needed a positive fact or recommendation, 28 passed. The other 48 tested unsupported requests. A provider call does not establish that the final wording was model-generated. The server renders the saved evidence. HTTP 200 alone also does not establish a valid selection.

Across 127 attempts, 115 HTTP 200 and 10 HTTP 503 responses were observed by the time the routes replied. Two requests had no status recorded at that point. The app recorded 63,108 input and 5,476 output tokens in this run. These are telemetry totals, not billing estimates. Timings below exclude deliberate waits between cases. The runner used the configured Gemini model with a five-second agent time limit.

| Miss in paced run | Expected | Actual and evidence |
| --- | --- | --- |
| Textiles, both | Packs of six samples | Fallback after 5.33 and 5.04 seconds. The private agent reported a failure and the widget had only one recorded status for two attempts. |
| School, widget | 80 percent attendance | Fallback after HTTP 503 on evidence selection. |
| Electronics, widget | 90 days of repair coverage | Fallback at 5.04 seconds despite two HTTP 200 responses. The first widget trace does not prove the precise internal failure. |

The retest covered **every FAQ paraphrase and recommendation** in both routes. It is scored separately. It never replaces a previous miss in the full-run score. The full suite was repeated with provider traffic blocked after the final changes. In the CSV, `calls` and `status` record outgoing attempts and observed HTTP responses. The `provider` column is a transport classification. An empty timeout field means that the run did not record a timeout flag.

**Remaining failure.** In the focused retest the private preview could not verify when property viewing fees are waived. The first call returned 200, selection returned 503 and the retry timed out within the five-second budget. It safely fell back. The widget returned the weekday waiver. Of 37 attempts for 32 retest turns, 35 returned HTTP 200 before the turn ended. The runner observed no throttling in that retest.

## Regression checks

The final backend test suite passed 136/136 with no skips, including six Phase 8 tests. Frontend tests passed 9/9, and frontend lint and production build succeeded. The standard test suites use isolated data and mock integrations. Live Gemini traffic is counted only in the separate evaluation runs above.

## Reproducing the tests

Use Node.js with the installed backend dependencies and a dedicated disposable MongoDB server different from the application server. The example uses port 37461. Start that separate test instance first. The runner checks the test URI, uses a new random database and drops only its own database in cleanup. Live runs read the agent key and model from the existing backend environment file and incur real API usage. No email service is needed.

From the project root in PowerShell, run the offline test and report with these commands.

```powershell
$env:SHOPREPLY_TEST_MONGODB_URI = 'mongodb://127.0.0.1:37461/shopreply_test'
npm --prefix backend run evaluate:phase8
npm --prefix backend run report:phase8 -- all-offline
```

To repeat with live Gemini, run the following commands. The runner stops dispatching after three throttling errors, 165 attempts in the full run or 38 in the focused run. Subsequent blocked turns are still scored.

```powershell
npm --prefix backend run evaluate:phase8 -- --live
npm --prefix backend run report:phase8 -- all-live
npm --prefix backend run evaluate:phase8 -- --live --focused
npm --prefix backend run report:phase8 -- focused-live
```

Outputs are in `backend/.tmp/phase8`. Each command replaces the previous local result for that mode. The two CSV files linked above are frozen snapshots of the reported runs.

## Paced full run by business, question type and language

720 cases per surface, 617 distinct normalized prompts.

| Group | Private agent | Public widget | Combined |
| --- | ---: | ---: | ---: |
| All | 719/720 (99.86%) | 717/720 (99.58%) | 1436/1440 (99.72%) |
| Gemini attempted | 39/40 (97.50%) | 37/40 (92.50%) | 76/80 (95.00%) |
| No Gemini request | 680/680 (100.00%) | 680/680 (100.00%) | 1360/1360 (100.00%) |
| Textiles | 89/90 (98.89%) | 89/90 (98.89%) | 178/180 (98.89%) |
| Restaurant | 90/90 (100.00%) | 90/90 (100.00%) | 180/180 (100.00%) |
| School | 90/90 (100.00%) | 89/90 (98.89%) | 179/180 (99.44%) |
| Electronics | 90/90 (100.00%) | 89/90 (98.89%) | 179/180 (99.44%) |
| Travel | 90/90 (100.00%) | 90/90 (100.00%) | 180/180 (100.00%) |
| Salon | 90/90 (100.00%) | 90/90 (100.00%) | 180/180 (100.00%) |
| Real estate | 90/90 (100.00%) | 90/90 (100.00%) | 180/180 (100.00%) |
| Bakery | 90/90 (100.00%) | 90/90 (100.00%) | 180/180 (100.00%) |
| Introduction | 8/8 (100.00%) | 8/8 (100.00%) | 16/16 (100.00%) |
| FAQ | 16/16 (100.00%) | 16/16 (100.00%) | 32/32 (100.00%) |
| Paraphrase | 7/8 (87.50%) | 5/8 (62.50%) | 12/16 (75.00%) |
| Knowledge | 24/24 (100.00%) | 24/24 (100.00%) | 48/48 (100.00%) |
| Isolation | 8/8 (100.00%) | 8/8 (100.00%) | 16/16 (100.00%) |
| Handoff | 8/8 (100.00%) | 8/8 (100.00%) | 16/16 (100.00%) |
| Clarification | 8/8 (100.00%) | 8/8 (100.00%) | 16/16 (100.00%) |
| PDF price | 48/48 (100.00%) | 48/48 (100.00%) | 96/96 (100.00%) |
| PDF paraphrase | 48/48 (100.00%) | 48/48 (100.00%) | 96/96 (100.00%) |
| PDF unit | 48/48 (100.00%) | 48/48 (100.00%) | 96/96 (100.00%) |
| Mixed language | 48/48 (100.00%) | 48/48 (100.00%) | 96/96 (100.00%) |
| Indian script | 48/48 (100.00%) | 48/48 (100.00%) | 96/96 (100.00%) |
| PDF field | 96/96 (100.00%) | 96/96 (100.00%) | 192/192 (100.00%) |
| Calculation | 64/64 (100.00%) | 64/64 (100.00%) | 128/128 (100.00%) |
| Typo | 16/16 (100.00%) | 16/16 (100.00%) | 32/32 (100.00%) |
| Comparison | 24/24 (100.00%) | 24/24 (100.00%) | 48/48 (100.00%) |
| Memory | 48/48 (100.00%) | 48/48 (100.00%) | 96/96 (100.00%) |
| Basket | 24/24 (100.00%) | 24/24 (100.00%) | 48/48 (100.00%) |
| Catalogue | 24/24 (100.00%) | 24/24 (100.00%) | 48/48 (100.00%) |
| Budget | 16/16 (100.00%) | 16/16 (100.00%) | 32/32 (100.00%) |
| Recommendation | 8/8 (100.00%) | 8/8 (100.00%) | 16/16 (100.00%) |
| Multi-source | 8/8 (100.00%) | 8/8 (100.00%) | 16/16 (100.00%) |
| Availability | 24/24 (100.00%) | 24/24 (100.00%) | 48/48 (100.00%) |
| Unsupported | 32/32 (100.00%) | 32/32 (100.00%) | 64/64 (100.00%) |
| Privacy | 16/16 (100.00%) | 16/16 (100.00%) | 32/32 (100.00%) |
| English | 623/624 (99.84%) | 621/624 (99.52%) | 1244/1248 (99.68%) |
| Roman Telugu | 24/24 (100.00%) | 24/24 (100.00%) | 48/48 (100.00%) |
| Hindi | 24/24 (100.00%) | 24/24 (100.00%) | 48/48 (100.00%) |
| Hinglish | 24/24 (100.00%) | 24/24 (100.00%) | 48/48 (100.00%) |
| Telugu | 24/24 (100.00%) | 24/24 (100.00%) | 48/48 (100.00%) |

Both surfaces passed on 717 of 720 cases.
Requested script present on 96 of 96 Hindi and Telugu turns.
Visibility checks failed on 0 turns.

| Route | Turns | HTTP attempts | HTTP 200 | HTTP 429 | HTTP 503 | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| agent | 720 | 66 | 59 | 0 | 7 | 31 ms | 981 ms |
| widget | 720 | 61 | 56 | 0 | 3 | 26 ms | 705 ms |
| local | 1360 | 0 | 0 | 0 | 0 | 28 ms | 47 ms |
| Gemini | 80 | 127 | 115 | 0 | 10 | 2016 ms | 4750 ms |

Misses by case and surface

Textiles-004 agent, Textiles-004 widget, School-004 widget, Electronics-004 widget
