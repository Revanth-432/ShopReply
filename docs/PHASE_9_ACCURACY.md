# ShopReply Phase 9 • Browser accuracy

**207 of 210 displayed answers passed (98.57%).** The private agent passed 103/105 and the signed-out widget passed 104/105. All turns passed in 17 of 20 conversations. The hardest category was policy paraphrasing at 27/30. Every item correction, comparison, follow-up, basket and new-chat reset passed.

[Compare both chats side by side](phase9-results.html) · [Full CSV](phase9-results.csv) · [Focused retest CSV](phase9-retest.csv) · [PDFs, extracts, screenshots and all run summaries](phase9-evidence.zip)

| Browser run | Private agent | Widget | Combined |
| --- | ---: | ---: | ---: |
| Initial, Gemini blocked | 55/105 | 55/105 | 110/210 (52.38%) |
| After conversation fixes, Gemini blocked | 90/105 | 90/105 | 180/210 (85.71%) |
| First live, intermediate code | 96/105 | 95/105 | 191/210 (90.95%) |
| Paced live, full run | 103/105 | 104/105 | 207/210 (98.57%) |

The provider-blocked rows are resilience tests. The first live run started before the final quantity and policy changes and encountered three throttling responses. The paced run used five-second agent deadlines and slower request spacing. Code, service latency and quota conditions all differed. The improvement cannot be attributed to code alone.

**Live coverage.** The paced run made 62 real Gemini HTTP attempts on 42 turns, 21 turns per surface. Those turns passed 39/42. The other 168 were handled locally and passed. The runner observed 59 HTTP 200 responses and one 503 by the time the browser replies appeared. Two turns timed out, including a stock guarantee question whose fallback correctly avoided promising stock. The full run had no 429s and no private-draft or other-shop collection markers in answers.

## The three misses and one quality issue

- **Laundry, private.** The silk-packing question timed out after the first HTTP 200. The widget found the mesh-bag instruction. A procedural question with clear published instructions can now go directly to evidence selection.
- **Guesthouse, both.** “Can my puppy stay with me?” produced a clarification or fallback despite successful HTTP responses. The policy used “assistance dogs” and “allowed”. The selector now considers a bounded set of permission statements and can quote restrictions without assuming an exception applies.
- **Laundry, private.** One answer included the correct 36-hour turnaround alongside an irrelevant price. It passed the predefined fact check. Counting this as an additional quality miss gives 206/210 (98.10%). The last patch filters out bare rate rows for timing-only questions.

**Focused live retest after the last fixes.** Both complete conversations in laundry and guesthouse were replayed on both surfaces. All 84/84 turns and 8/8 conversations passed, including the three earlier misses. Of those turns, 18 contacted Gemini and 66 were local. All 20 HTTP attempts returned 200. The private turnaround answer now gave just the 36-hour policy. These results are separate from the full-run score. The three other businesses were not replayed after the last changes.

## What these scores mean

Five new fictional shops each had a two-page Chrome-generated PDF with a rate table and visitor policies. The documents used different units and header formats. A separate published FAQ gave different collection instructions at each shop. After publishing, each source draft was replaced with an unpublished marker and a conflicting price. Both agent surfaces had to continue using the approved version.

Playwright ran installed **Google Chrome 159** headlessly. It signed into each owner dashboard on a 1440 × 960 viewport, opened Chat Preview and selected Agent preview. It opened the public widget through the unmodified install script and launcher on another local origin, in a new signed-out browser context at 390 × 844. This was a narrow desktop Chrome window, not a physical phone.

The runner used authenticated HTTP requests for fixture setup, PDF upload, publication and draft changes. The actual conversations used visible chat inputs and Enter. Each answer came from the displayed message bubble. The runner checked the outgoing thread ID across turns and verified that clicking New chat changed it. It checked the Ask a person button without submitting contact details. At the end, the test database contained no leads, appointments or conversations created by these chats.

- **20 conversations, 210 displayed responses.** Each business had an 11-turn purchasing conversation and a 10-turn policy conversation on each surface. There were 105 paired cases and 81 distinct question strings. Examples were written for this test, not taken from customer logs. Shared scenario patterns test consistency across shops.
- **Scoring.** Each turn was checked against the fixture, using item names, numbers, units, comparisons, policy facts, clarification, handoff and refusal checks. A safe refusal for an unsupported service counts as a pass. A refusal when the policy is present fails. The same rubric was used for all four runs, including the widget’s alternate fallback wording. Complete-thread success requires every turn to pass.
- **Provider attribution.** The test process counted outbound requests to Gemini and HTTP response codes. One turn may classify and then select evidence, or retry a temporary error. A 200 response alone does not mean a correct answer. The app rendered saved evidence or local calculations. The server-side key stayed in the backend. No external mail was sent.
- **Scope.** Separate, random databases on a disposable local MongoDB server. The runner reset in-process one-minute test counters every five turns to exercise longer threads. Gemini rate limits remained active. Latency runs from sending to the answer appearing, excluding deliberate pauses. Parallel automated tests and model warm-up may affect it.
- **Limits.** This score covers the tested script and PDF layouts. It does not establish general accuracy, resistance to every data leak, or performance on scans or arbitrary multi-column PDFs. The longer tests cover corrections, comparisons, item switching and resets. They do not imply unlimited conversation memory. The same cases informed fixes, so this is a regression benchmark.

## Reproduced failures and changes

1. **Quantity corrections.** “Actually, make that 5 instead” was interpreted as an item named “instead”. Corrections now reuse the last verified item and unit and check the current published price. A new thread asks which item to use.
2. **Names and comparisons.** “Wash and fold” was split into separate items. The parser now distinguishes a quantity boundary from a word in an item name. “The cheaper one” resolves against current comparable rates. Ambiguous ties stay unresolved.
3. **Mixed language.** A Hindi alias could turn “Band room entha?” into a question about “close room”. The price lookup preserves the item name.
4. **Two-column rates.** A regression fixture exposed duplicate interpretations of the same row with and without its unit. The column-aware parser now owns unit rates.
5. **Policy retrieval.** A laundry turnaround question returned a per-kilo rate. Timing questions now reserve evidence space for a small set of time-bearing policy passages. A bare rate cannot answer a timing question. When there is adequate evidence, a single selection call can avoid the classification round trip.
6. **Escalation and availability.** The assistant recognizes a request to speak to someone on the team. A current stock check cannot be established from a published price alone.

## Paced live run in detail

| Group | Private agent | Public widget | All turns |
| --- | ---: | ---: | ---: |
| Overall | 103/105 (98.10%) | 104/105 (99.05%) | 207/210 (98.57%) |
| Equipment rental | 21/21 (100.00%) | 21/21 (100.00%) | 42/42 (100.00%) |
| Laundry | 20/21 (95.24%) | 21/21 (100.00%) | 41/42 (97.62%) |
| Music studio | 21/21 (100.00%) | 21/21 (100.00%) | 42/42 (100.00%) |
| Event flowers | 21/21 (100.00%) | 21/21 (100.00%) | 42/42 (100.00%) |
| Guesthouse | 20/21 (95.24%) | 20/21 (95.24%) | 40/42 (95.24%) |
| Introduction | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| Rate | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| Follow-up | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| Correction | 10/10 (100.00%) | 10/10 (100.00%) | 20/20 (100.00%) |
| Switch | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| Comparison | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| Reference | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| Basket | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| No stock promise | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| Handoff | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| Reset | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| FAQ | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| Policy | 13/15 (86.67%) | 14/15 (93.33%) | 27/30 (90.00%) |
| Short query | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| Mixed language | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| Quantity | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| Unsupported | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| Privacy | 5/5 (100.00%) | 5/5 (100.00%) | 10/10 (100.00%) |
| Local | 84/84 (100.00%) | 84/84 (100.00%) | 168/168 (100.00%) |
| Gemini attempted | 19/21 (90.48%) | 20/21 (95.24%) | 39/42 (92.86%) |

Both surfaces passed on 103/105 corresponding turns. 17/20 complete conversations passed every turn.
There were 81 distinct prompt strings. 0 visibility markers appeared.

| Route | HTTP attempts | HTTP 200 | HTTP 429 | HTTP 503 | Timed out turns | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| agent | 31 | 30 | 0 | 0 | 1 | 133 ms | 2901 ms |
| widget | 31 | 29 | 0 | 1 | 1 | 146 ms | 3112 ms |
| Local | 0 | 0 | 0 | 0 | 0 | 117 ms | 256 ms |
| Gemini attempted | 62 | 59 | 0 | 1 | 2 | 1891 ms | 5032 ms |


## Regression and reliability checks

- The initial parallel backend run passed 139/140. A cold index of 142 candidates exceeded its four-second limit during concurrent browser testing. The isolated retrieval file subsequently passed 10/10, including that case at about 1.2 seconds. The next full run passed 140/140 with that case at about 1.8 seconds. The deadline stayed intact. Large cold indexes under contention remain a performance risk.
- After the last evidence-selection changes, the five relevant test files passed 35/35, including the new permission case. The entire backend suite was not repeated after that final patch.
- Frontend lint, 9/9 frontend tests, production build and Git whitespace checks passed. The side-by-side report was opened in Chrome and checked for search, business selection, miss and provider filters, and horizontal overflow at 390 pixels.
- No deployment, changes to real shop records or edits to live environment files. Restart the local backend to load the changes if it is not watching files.

## How to rerun

Use an isolated local MongoDB server, the project dependencies, installed Chrome and Playwright available to Node. The runner rejects non-loopback MongoDB hosts and the app database server. These commands assume a separate disposable test instance already running on port 37469. Use the actual test port on your machine. No production or real customer account is needed.

```powershell
cd D:\Projects\ShopReply
$env:SHOPREPLY_TEST_MONGODB_URI = 'mongodb://127.0.0.1:37469/shopreply_test'
npm --prefix frontend run build
npm --prefix backend run evaluate:phase9
npm --prefix backend run report:phase9 -- offline
```

For a live run, configure the existing backend agent key and model. If Playwright is provided by a separate runtime, set NODE_PATH to its node_modules directory in this terminal. Running the following consumes real Gemini quota. Each live run has a ceiling of 110 HTTP attempts, waits after throttling, and stops provider calls after three HTTP 429s. A new run overwrites the same local output mode. The archived files next to this report stay unchanged.

```powershell
npm --prefix backend run evaluate:phase9 -- --live
npm --prefix backend run report:phase9 -- paced
npm --prefix backend run evaluate:phase9 -- --live --focus
npm --prefix backend run report:phase9 -- retest
```

The reusable test inputs and scoring are in `backend/scripts/phase9`. Output files appear under `backend/.tmp/phase9`. The optional focused command replays both complete laundry and guesthouse conversations on each surface. Baseline and first-live records in this report are historical captures from earlier code revisions.
