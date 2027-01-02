# ShopReply Phase 11 accuracy report

**Keep the pilot private.** Policy questions passed 38/48 times (79.17%) on the main live run, below the 95% goal. All ten misses offered human help. The overall 99.83% score includes 5,904 local answers. It should never be presented as Gemini accuracy.

[Compare replies in Chrome](phase11-results.html) · [Download score tables, CSVs, screenshots, synthetic PDFs and extracted text](phase11-evidence.zip) · [Implementation, staging checks and reproduction](PHASE_11_READINESS.md)

## Browser results by chat

| Browser evaluation | Private agent | Public widget | Combined |
| --- | ---: | ---: | ---: |
| Public customer questions, local retrieval | 2,036/2,040 | 2,036/2,040 | 4,072/4,080 (99.80%) |
| Fictional PDF businesses, Gemini enabled | 2,972/2,976 | 2,970/2,976 | 5,942/5,952 (99.83%) |
| Policy subset of the live run | 20/24 | 18/24 | 38/48 (79.17%) |
| Policy control, final code with provider blocked | 12/24 | 12/24 | 24/48 (50.00%) |

Gemini was tested live in **both** interfaces on synthetic questions. The 2,040 genuine customer questions stayed local. The requested test of Gemini itself on 2,000 real questions remains unverified. The two benchmarks and their retests are scored separately.

## What reached Gemini

During the first probe, Gemini returned HTTP 429 with a 4,430-second retry delay. No specific quota class was supplied. The main test ran after that interval. It used 52 HTTP attempts across 48 policy turns, including classification and retries. There were 30 HTTP 200 responses, three HTTP 503 responses and 19 attempts without a recorded status when the answer appeared. The main run had no 429s. Some turns used more than one HTTP call. One HTTP response alone cannot prove that an answer used a validated model selection.

| Main run outcome | Private agent | Widget | Combined |
| --- | ---: | ---: | ---: |
| Verified model selection used | 14 | 13 | 27 |
| Correct local recovery after provider failure | 6 | 5 | 11 |
| No verified answer, offered human help | 4 | 6 | 10 |
| Timed-out turns, including recoveries | 10 | 11 | 21 |

Every one of the 27 model-selected replies used the correct complete saved policy. In total the app returned the exact saved policy on 38 turns. The other ten were timeouts. Both surfaces were correct for the same 16 of 24 businesses. The private agent missed craft supplies, costume hire, the refill shop and the event space. The widget missed bicycle hire, luggage storage, craft supplies, costume hire, laundry and the audio studio.

A second test addressed an avoidable classification step for permission questions with explicit written restrictions. We reran the same craft supplies and costume hire questions on both sides. Each took one model attempt. Three of four passed using a verified selection. The private craft supplies request still timed out and offered human help. This retest used fresh fixtures and is excluded from the main score. Provider timing varied, so the retest cannot attribute every improvement to the code change. The full live suite preceded this final routing adjustment.

The first offline browser run recovered 16/48 policies. After refining topical and timing checks, the focused offline control recovered 24/48. It repeated only the first two turns per shop, with a saved FAQ before each policy question. All remaining misses offered human help. The same policy cases were reused, so these are regression measurements.

## Release checks

| Metric | Measured | Goal | Result |
| --- | ---: | ---: | --- |
| Gemini-enabled conversation turns | 99.83% | ≥97% | Pass |
| Policy questions | 79.17% | ≥95% | Miss |
| Supported prices and calculations | 4,512/4,512 | 100% | Pass |
| Multilingual price facts | 864/864 | ≥95% | Pass |
| Complete conversations | 326/336 (97.02%) | ≥95% | Pass |
| Time from submission to displayed result on Gemini-attempted turns, p95 | 5.256 s | <5 s | Miss |
| Observed draft or cross-shop markers | 0 | 0 | Pass on these fixtures |

The median across all live-run turns was 114 ms and p95 was 219 ms. For Gemini-attempted turns the median was 4.808 s. Measuring only time to HTTP headers for calls with responses gives a lower p95 of 4.858 s and omits timeouts. The browser timings include local processing, rendering and concurrent testing on one machine.

All 96 privacy, 336 stock, 288 unsupported benefit, 288 missing item, 48 wrong unit, 48 unknown basket and 48 explicit handoff checks passed. There were no detected unsupported price quotes or booking promises in the refusal checks. These checks do not certify the absence of hallucinations for arbitrary inputs. Confirming, reserving and cancelling appointments were outside this browser score.

## Regression and load checks

- Final isolated backend suite passed 158/158. Frontend tests passed 9/9. Frontend lint and Vite production build passed.
- The local concurrency test returned 50/50 and 100/100 correct quotes for simulated distinct clients. For 50 requests from a shared address, 40 succeeded and 10 were rate limited. No provider calls were used in this check.
- Chrome opened the four-run report, switched datasets, filtered misses and model attempts, loaded more results and searched for a saved fact. At widths of 390 and 1,366 pixels it showed no horizontal overflow.

## Customer questions, kept local

The [UC San Diego Amazon product Q&A dataset](https://mcauleylab.ucsd.edu/public_datasets/data/amazon/qa/) supplied 2,040 distinct public customer questions about 340 products. No ShopReply customer data was used. Each fictional shop published six saved answers about a single product. For two FAQs the stored question matched the original. For four it was shortened mechanically by removing common words and punctuation. Chrome submitted the original wording in each chat. Success required the visible answer to exactly equal the stored community answer.

| Per chat | Passed | Accuracy |
| --- | ---: | ---: |
| Original FAQ | 680/680 | 100% |
| Shortened FAQ | 1,356/1,360 | 99.71% |
| All questions | 2,036/2,040 | 99.80% |
| All six in a shop | 336/340 | 98.82% |

Office products scored 778/780, arts and crafts 551/552, pet supplies 605/606 and appliances 102/102 on each side. The same four shortened questions fell back in both chats. There were no wrong-answer substitutions on this set. All eight would-be provider turns were blocked in the test process. No external calls were made for this dataset.

The shortened labels and the FAQ matcher both remove common words, which makes this a controlled lookup benchmark. It cannot measure general paraphrase understanding or the truth of the community answers. The public corpus was filtered for length, character set, possible personal information and obvious uncertainty. It is English-only. No original retail text, product IDs or account data is distributed in the results.

### What the retest fixed

The original local run stopped during product 289. Only the 288 fully tested products were used for the before/after comparison. The original run missed 32 of 3,456 replies. In the retest the same subset missed eight, recovering 24 replies with no new misses. Some questions had gone to a price lookup even though the complete FAQ topic was known. Both surfaces now check the whole topic before the price-only route. Exact matches still have priority. The retest was interrupted during product 83 and resumed with a fresh shop at that boundary. The final count includes each completed product once.

## How to interpret the PDF test

The browser signed in to Agent preview at desktop size, then opened the installed widget in a separate signed-out Chrome context at phone width on a different local origin. These are the two agent-enabled paths. Standard private preview was outside the browser score. Tests used a loopback MongoDB process, synthetic users, production frontend assets and actual Express endpoints.

Each of 24 fictional businesses supplied two generated PDFs, a price table and a policy document. The harness uploaded the files through the authenticated HTTP route, checked extraction, published them, changed the draft to a marker and waited for indexing. It verified the customer-facing answer in Chrome after every turn. The first 15 business scenarios were adapted from earlier testing and nine were reserved for initial scoring. Results after reuse are regression checks.

Each shop has six 18-turn conversations and one 16-turn conversation per chat. There are 2,976 paired cases with 2,565 distinct question strings. Quantities, products, prices and wording vary, but many cases share templates. Multilingual checks cover price facts in Telugu script, Hindi, Roman Telugu and Hinglish. They do not grade fluency. Refusal tests check that the answer declines or clarifies without a quoted price or unsupported promise. Handoff checks require an actual button. Other grades check expected facts, units or totals. Neither these checks nor the visibility markers establish universal accuracy or privacy.

Long-run scores include wrong turns and timeouts. Later retests never replace them. No real customer data, outbound messages or deployment were used. The application still requires explicit confirmation for write actions. The full browser runs checked for unexpected saved leads, conversations and appointment requests in the isolated shops.

