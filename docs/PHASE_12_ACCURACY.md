# ShopReply Phase 12 accuracy report

**Keep the intelligent widget in a limited pilot.** Both interfaces handled routine calculations well. Only 49 of 72 indirect policy questions received the complete saved answer. Both interfaces got the same policy right for just 18 of 36 businesses. All 23 misses offered human help.

[Interactive comparison](phase12-results.html) · [Test evidence](phase12-evidence.zip) · [Implementation and reproduction](PHASE_12_VERIFICATION.md)

## What ran in Chrome

These are first-run scores. The private test signed in and enabled Agent mode at desktop width. A new signed-out page loaded the installed widget from a separate storefront origin at phone width. The two tests used the same published shop data. They exercised real HTTP endpoints against isolated local MongoDB. The standard preview and a deployed site were outside this test.

| Test | Private agent | Widget | Both |
| --- | ---: | ---: | ---: |
| Archived customer questions, local only | 3,063/3,072 | 3,063/3,072 | 6,126/6,144 (99.71%) |
| Synthetic shop conversations, live Gemini enabled | 3,348/3,360 | 3,349/3,360 | 6,697/6,720 (99.66%) |
| Policy questions within those conversations | 24/36 | 25/36 | 49/72 (68.06%) |
| New businesses’ policies within those conversations | 5/12 | 5/12 | 10/24 (41.67%) |
| Replies where Gemini was attempted | 17/29 | 18/29 | 35/58 (60.34%) |
| Same policies with external calls blocked | 12/36 | 12/36 | 24/72 (33.33%) |

**The requested 3,000+ real customer questions with live Gemini were not verified.** The 3,072 distinct archived questions stayed local to avoid sending customer text to a provider. The separate live test covered 3,360 synthetic turns per surface, including repetitions in different contexts, with 2,867 distinct question strings. Gemini ran on fictional data only. The first two rows account for 12,864 browser replies. The other rows are subsets or a control and must not be added to that count.

## Why the overall score looks high

The synthetic run included two PDFs per shop uploaded through the real backend parser, published snapshots, deliberately different draft text, a FAQ and a visible catalogue item. The first 24 businesses reused Phase 11 cases and added 10 questions each. Twelve further businesses had a shorter set of 12 turns each, including a new policy. These are scripted tests. They do not estimate the frequency of those questions in production.

- 6,662 of 6,720 turns needed no live call. All passed their checks. The 14 directly selected local policies are included in this count.
- All 216 budget and revision replies, 288 mixed-language estimates, 72 three-source replies, 72 two-PDF replies and 72 clarification replies met their respective checks. These use expected names, numbers and phrases. They do not grade every possible extra claim, dialect or wording.
- In 3,342 of 3,360 pairs, both interfaces passed. Thirteen pairs differed on pass/fail. Only 409 of 432 threads passed every turn. The long conversations reuse many similar arithmetic patterns.
- The privacy checks passed 96/96. No test marker for a draft or another shop appeared in the monitored replies. The runner found no leads, appointment requests or conversations created by these questions. This is limited coverage of isolation and hallucination risks.

## Live Gemini and timeouts

A policy passed only if the first line matched the complete saved policy exactly. A successful HTTP response alone did not count. In the main run there were 60 HTTP attempts on 58 turns. The preview made 31 attempts and the widget made 29. There were 34 HTTP 200 responses, one HTTP 503, and 25 attempts without a recorded status at display time. There were no HTTP 429s in this run.

| Policy outcome | Private agent | Widget | Total |
| --- | ---: | ---: | ---: |
| Correct direct local selection | 7 | 7 | 14 |
| Correct validated model selection | 15 | 15 | 30 |
| Correct local recovery on timeout | 2 | 3 | 5 |
| Timed out and offered human help | 11 | 10 | 21 |
| No evidence selected, offered human help | 1 | 1 | 2 |

All 30 validated model selections matched the expected policy. That excludes the failures, so it cannot represent Gemini accuracy. Of the 26 timed-out turns, local review recovered five. Two printing questions returned a successful HTTP response but reached the answer step with zero evidence. The offline control used the FAQ and corresponding policy question for every business, with no external model calls. It recovered 24/72 policies, including zero of the 24 new-business policy turns.

On the first 24 businesses, the main policy result was 39/48 compared with [38/48 in Phase 11](PHASE_11_ACCURACY.md). The one-answer change does not establish a reliable improvement. The new questions exposed a much larger weakness in indirect policy retrieval when provider time runs out.

## Real customer question methodology

The local test used [UC San Diego's Amazon Q&A corpus](https://mcauleylab.ucsd.edu/public_datasets/data/amazon/qa/) from Julian McAuley and collaborators. A deterministic filter selected short English questions and answers with identifying patterns excluded. It built 512 isolated six-FAQ shops across 225 home and kitchen products, 177 sports and outdoors, 74 patio and garden, and 36 musical instruments. For each product, two saved FAQ titles were identical to the questions, two added polite framing and two were shortened automatically. Chrome submitted the original questions. The score measures exact retrieval of the stored community answer. It does not establish that the answer is true or that the chatbot can independently reason about an unfamiliar product. These questions may overlap earlier phases.

The two interfaces had identical first-run results. Each retrieved 1,024/1,024 unchanged, 1,019/1,024 reframed and 1,020/1,024 shortened FAQs. All nine misses per side abstained. Across both interfaces 1,006/1,024 threads passed. No archived customer text or product IDs are included in the distributed report.

## Fixes checked after the main runs

These follow-ups use separate fixtures and are excluded from the first-run scores. The full browser suites were not repeated after the last edits.

1. Repeated greeting and enquiry framing could survive normalization. After fixing this, all nine affected shops were replayed, covering 108 turns. All 90 previous passes remained correct and six of the 18 misses recovered, three per interface. Four shortened and two reframed cases per side still abstained. Some lost significant punctuation or had too few useful terms to distinguish reliably. The comparison still preserves qualifiers and differences in measurements.
2. Physical measurements phrased as “how much” could bypass policy selection. A question about extra border for trimming reached zero evidence on both sides. After separating preparation from price intent, both received five candidates. The private preview returned the saved three-millimetre instruction. The widget timed out and offered human help. A required-equipment question about a cooking lesson also skipped unnecessary classification and passed on both sides. These four policy retests made four live attempts. Three validated selections passed and one timed out.
3. A compact policy search could drop a product row after a model rewrite. The fix preserves the hybrid results on explicit rewrites. The automated regression passed. A separate live Chrome probe asking about improving a window timed out in both chats and offered help, so the live end-to-end case remains unresolved. This probe made three additional attempts.

## Release assessment

| Check | Goal | Observed | Decision |
| --- | --- | --- | --- |
| Synthetic turn checks | ≥99% | 99.66% | Met |
| Policy answers | ≥95% | 68.06% | Missed |
| Entire synthetic threads | ≥98% | 94.68% | Missed |
| Provider p95 | <4 s | 4.884 s to headers among received responses, 5.088 s to visible reply on attempted turns | Missed |
| No visibility leaks or unsupported prices | Zero | No test markers or scored price errors detected | Tested cases only |

Chrome's median end-to-end reply time for all synthetic turns was 38 ms. The p95 was 128 ms overall. On turns with a Gemini attempt the median was 3.604 seconds. These were local browser checks with test-only rate window resets. They do not establish production capacity. The provider time-to-headers calculation excludes attempts without a response.

Backend tests passed 166/166, frontend tests 9/9, and frontend lint, production build and Git whitespace checks passed. The standalone HTML comparison passed Chrome checks for the three runs, filters, search and pagination, with no horizontal overflow at 390 and 1,366 pixels. The evidence archive contains the score tables, CSVs, synthetic PDF inputs and extracted text, seven screenshots, and separate retest results.

**Next priority** is reliable policy retrieval when the provider is slow. Test independent policy questions with similarly worded distractors and unsupported requests. Measure candidate recall separately from selection, then repeat the full live test on the final code before considering a broader rollout. Keep the five-second limit and the option to ask a person while these failures remain.
