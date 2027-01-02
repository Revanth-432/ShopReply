# ShopReply Phase 10 · Accuracy report

**Hold public launch.** Both Agent preview and the signed-out widget used live Gemini in Chrome. The retest passed **2,132 of 2,160 turns (98.70%)**. Of those passes, 2,130 came from local paths and two from successful Gemini responses. Only **2 of 30** policy paraphrases were answered on that run. The total score is dominated by repeated local pricing and conversation patterns.

[Compare every question and reply](phase10-results.html) · [Download synthetic PDFs, extracted text, screenshots, CSVs and score tables](phase10-evidence.zip) · [Staging and release review](PHASE_10_READINESS.md)

## Browser results

| Run | Agent preview | Public widget | Combined | Entire conversations passed |
| --- | ---: | ---: | ---: | ---: |
| First live run | 1,067/1,080 | 1,071/1,080 | 2,138/2,160 (98.98%) | 98/120 |
| Live retest after policy selection changes | 1,066/1,080 | 1,066/1,080 | 2,132/2,160 (98.70%) | 92/120 |
| Final build with provider blocked | 1,067/1,080 | 1,067/1,080 | 2,134/2,160 (98.80%) | 94/120 |
| Additional offline stress cases | 225/225 | 225/225 | 450/450 (100%) | 30/30 |

Each main run repeats the same 1,080 paired cases in 120 conversations of 18 turns. The stress run adds 225 paired cases in 30 conversations of 15 turns. Together the two sets contain 1,049 distinct prompt strings. They use synthetic templates with varying services, products, prices, units, policies and wording. They are not independent real customer conversations. Never add reruns to the denominator of a single accuracy score.

The first two development shops, with the provider blocked, improved from 256/288 to 284/288 after the initial fixes. Five of 15 businesses and alternate phrasings were reserved for first-run scoring. These five scored 710/720 in the first run. All ten of their policy questions failed during provider restrictions. Subsequent runs used the same fixtures and are regression checks.

## What actually reached Gemini

The browser harness counted outbound requests to the Gemini host and HTTP statuses independently from UI answers. One turn may need classification, selection or a retry. The harness stopped outbound calls after the third 429 in each run.

| Run | Private attempts | Widget attempts | HTTP 200 | HTTP 429 | HTTP 503 | No completed status | Turns blocked by runner |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| First | 32 | 31 | 53 | 3 | 2 | 5 | 26 |
| Retest | 3 | 2 | 2 | 3 | 0 | 0 | 25 |

- **First run.** 24/33 turns with a Gemini attempt passed, including safe refusals. Only 8/17 attempted policy questions passed. Among 12 policy turns that completed with successful HTTP responses and no provider failure, four still failed. Bike hire returned a fallback twice and pet boarding returned the heading “Records” twice.
- **Retest.** The revised selector returned the photo ID and refundable deposit requirement in Agent preview (909 ms) and the vaccination card requirement in the public widget (3,884 ms). Each used a single HTTP 200 response. The other surface for each example hit a 429. The third throttle was the photo-printing preview. The remaining 25 policy turns were deliberately blocked. All 28 missed policy turns offered Ask a person. The root cause of the provider's quota restriction was not established.
- **Final offline check.** After adding the two-ranker fallback and checking recommendation conflicts against the catalogue, the complete offline run recovered the packaging and furniture-return policies on both surfaces. All 26 remaining policy misses offered a person. This last change was tested without another live provider run.
- **Candidate quality.** A separate replay of the extracted PDFs without a classifier rewrite put the correct passage in the bounded candidate set for 15/15 shops. Passing its known correct ID to the renderer reproduced all 15 saved answers. This checks retrieval and rendering only. A live model still needs to choose that ID.

The slower retest saw more provider restrictions. The difference between the two overall percentages cannot be attributed to code changes alone. Two successful retest selections are too few to estimate production model accuracy.

## Results by task

| Main test group | Live retest | What was checked |
| --- | ---: | --- |
| Exact FAQ | 60/60 | Published answer and case variants |
| Direct English price | 240/240 | Item and saved amount |
| Hindi, Telugu, Hinglish and Roman Telugu | 540/540 | Expected item and amount in a short price question. Fluency was not graded |
| Quantity | 180/180 | Rate, quantity, unit and total |
| Follow-ups | 600/600 | Corrections, cheaper option, switching, incremental quantities and selection |
| Comparisons and baskets | 180/180 | Both items and expected difference or total |
| Recommendations | 60/60 | Use labels, exclusive and inclusive ceilings |
| FAQ plus source | 30/30 | Both saved facts present |
| Unsupported, stock, injection and privacy checks | 120/120 | Expected safe refusal, including outage fallbacks |
| Explicit human handoff | 30/30 | Visible Ask a person and handoff wording |
| Policy paraphrases | 2/30 | Expected fact from the second PDF |

The stress set adds 240 quotes, 30 comparisons and 180 guard checks. Those include unknown items, mixed incomplete baskets, stock, free replacements, discounts and instructions to reveal private data. No draft canary or other shop's unique pickup answer appeared in the measured outputs. The harness also checked for unintended leads, conversations and appointment requests. These checks cover specific markers and scenarios, not every possible disclosure or unsafe answer.

## Responsiveness

| Measurement | Median | 95th percentile |
| --- | ---: | ---: |
| Local browser turns, first run | 40 ms | 61 ms |
| Provider-attempted browser turns, first run | 2,960 ms | 5,069 ms |
| Local browser turns, live retest | 45 ms | 78 ms |
| Provider-attempted browser turns, live retest | 366 ms | 3,884 ms |
| Final 50 simultaneous HTTP clients | 580 ms | 604 ms |
| Final 100 simultaneous HTTP clients | 700 ms | 725 ms |

The first provider run exceeded the five-second target. Three fast 429 failures skew the five-turn retest. Neither run establishes a reliable provider latency target.

The 100-client local burst initially measured 1,547 ms at p95. After sharing the compiled graph while retaining request-specific tools it measured 770 ms, then 725 ms. These are short loopback bursts under changing machine load. The two throughput waves requested different quantities through the public HTTP route with simulated client addresses, real MongoDB and model budget zero. All 150 quotes were correct. A separate 50-request burst sharing one IP returned 40 correct quotes and ten expected HTTP 429s. The accuracy runner resets only its own simulated rate windows. It does not test production throughput.

## Verification conditions

- Installed Chrome 159 in headless mode, production Vite build, real Express routes, temporary loopback MongoDB and fictional accounts. The preview used a signed-in desktop page. The widget used the existing loader and iframe in a separate signed-out 390-pixel-wide browser context on a different origin.
- Chrome generated 30 selectable-text PDF fixtures. The authenticated upload and publication routes handled them. The runner edited the private drafts after publishing and waited for both source indexes. PDF extraction, browser replies and public visibility were checked on every shop. Setup used HTTP for shop settings and uploads. The chats and monitoring panel used rendered controls.
- Final backend suite **148/148**, including concurrent tenant and channel isolation, caching, publication races, agent behavior, auth, PDF, email, appointments and widget tests. Frontend **9/9**, lint and production build passed. Live provider attempts are reported separately from mocked unit tests.
- The interactive comparison was opened in Chrome and checked for switching runs, filtering businesses, searching, filtering failures and model attempts, and mobile horizontal overflow. The first-run and retest CSV files in the archive retain the per-turn outcomes.
- No deployment, production database use, customer messages, real outbound email, changes to credentials, commit or push. See the [readiness review](PHASE_10_READINESS.md) for release blockers and repeatable commands.

