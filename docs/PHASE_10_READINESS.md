# ShopReply Phase 10 · Release review

**Decision — private staging candidate with fictional shops. Hold public release.** The two chat surfaces share a functioning answer path. Gemini throttling prevented a reliable policy-answer score. A visitor with a supported question can still hit a fallback.

See [measured accuracy](PHASE_10_ACCURACY.md) and [the browser comparison](phase10-results.html). No staging environment was provisioned. No live customer traffic, external email or booking writes were used.

## Implementation and evidence

| Milestone | What changed and how it was checked |
| --- | --- |
| 10.1 · Baseline | Added 15 fictional businesses, two PDFs per shop, fixed expected facts and paired browser tests. Reserved the final five businesses for first-run scoring. The two-shop development baseline reproduced missed quantity increments, budget revisions and ordinal selections. |
| 10.2 · Indexing | Publication queues a versioned job inside the same shop update. A worker claims it for five minutes, indexes the approved text and table rows, and optionally warms up to 48 multilingual passages. It checks the version, lease and publication before recording success. Tests cover edits during indexing, failed jobs and withdrawal. Existing sources still work on demand. |
| 10.3 · Conversation context | The existing expiring thread stores the selected item, quantity, stated use and budget. A new rate is looked up on each turn. Tests reuse an identical conversation ID across two shops and both channels simultaneously. |
| 10.4 · Business answers | Matches explicit use labels and strict or inclusive budgets, supports selecting options by position, and revises totals from the current prices. Combines up to three independently supported clauses. Contradictory rates, inconsistent units or missing items stop the calculation. |
| 10.5 · Grounding | Preserves exact published FAQs. Short policy queries can include complete prose alongside matching rows. The selector still chooses saved IDs. Explicit benefits need supporting conditions in a single passage. A conservative outage path requires two local rankers to agree on a complete sentence. |
| 10.6 · Reliability and cost | Reuses the existing deadlines, retries and daily call caps. Adds a short cooldown on recognized 429s, a two-minute cache of validated selection IDs, and avoids requests for unsupported combinations of conditions. The cache key covers the shop, channel, model, day, question and current ordered evidence. Hits are revalidated. Compiles the shared graph once and supplies tools separately for each request. |
| 10.7 · Owner monitoring | Business Insights → Chat activity shows UTC-day counters, model calls, reported tokens, average latency, partial replies, misses, failures, throttling, caps, cache hits and indexing progress. Owner scope comes from the server session. Counts do not measure correctness. [Chrome screenshot](phase10-chat-activity.png). |
| 10.8 · Testing | Chrome with real HTTP, production frontend assets, two origins, authenticated owner and signed-out widget. Isolated MongoDB fixtures, synthetic questions only. Additional simultaneous HTTP clients, authorization and scope checks. See the accuracy report for limitations. |
| 10.9 · Staging | Reviewed configuration and risks. The release decision is conditional on the checks below. No deployment or staging sign-off. |

## Release blockers in order

1. **Provider capacity and policy recall.** The first browser run received 429s, 503s and timeouts. The rerun also hit 429s. A 429 establishes throttling, without identifying the exact account quota or cause. Check the capacity available to the configured model and project. Retest each policy on both surfaces after capacity recovers. Do not bypass limits. Require at least 95% on the policy subset and report failures, complete conversations and provider latency separately.
2. **Independent acceptance set.** Collect new consented and redacted questions from pilot merchants, with reviewed expected facts and genuinely ambiguous examples. Include different PDF layouts, handwritten or scanned source limitations, language switching, conflicting documents and price changes mid-thread. Require zero cross-tenant, private-content or false booking disclosures in the release set. The synthetic templates alone cannot establish this.
3. **Staging infrastructure.** Use a separate Atlas database, isolated sessions, HTTPS app origin and staging-only credentials. The API binds to loopback. A same-origin reverse proxy must route the API and static files correctly. Production cookie handling assumes one trusted proxy hop. Verify the real proxy topology, CSRF recovery, sign-out, iframe installation from another origin, private links and origin settings before inviting users. Keep external email restricted to test recipients.
4. **Capacity under sustained traffic.** Repeat the short local burst tests on the intended hosting tier with a realistic mix of model calls, simultaneous publications and database delays. Check provider quota across shops, per-process rate limits, queue recovery and memory use after restarts. The cooldown and selection cache are process-local. Daily counters live in MongoDB. Monitor HTTP throttles separately from the aggregate UI.
5. **Rollout and reversal.** Start with a single fictional shop, explicit widget opt-in and low call caps. Disable public agent access first if errors or costs climb. Set `SHOPREPLY_PUBLIC_AGENT_ENABLED=false` and restart the backend. Private agent configuration is independent. `SHOPREPLY_BACKGROUND_INDEX=false` stops new dispatch, leaving on-demand search available. A failed job needs a reviewed republish. An interrupted job can be reclaimed after lease expiry.

## Local verification

From the repo root with Chrome, Playwright resolvable by Node, installed project dependencies and an isolated loopback MongoDB instance running on the given example port, use PowerShell. The temporary instance used for the report is stopped after verification. The browser runner creates and drops only its random test database.

```powershell
$env:NODE_ENV = 'test'
$env:SHOPREPLY_TEST_MONGODB_URI = 'mongodb://127.0.0.1:37479/shopreply_test'
npm --prefix frontend run lint
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix backend test
npm --prefix backend run load:phase10
npm --prefix backend run evaluate:phase10
node backend/scripts/phase10/evidence.js
npm --prefix backend run evaluate:phase10 -- --stress
npm --prefix backend run report:phase10 -- offline
npm --prefix backend run report:phase10 -- stress
```

The offline checks deny external model requests. For a separate provider check after quota recovers, use the existing backend-only `SHOPREPLY_AGENT_GEMINI_API_KEY` and `SHOPREPLY_AGENT_MODEL`. These optional commands consume provider quota. Run separately, only while capacity is available.

```powershell
npm --prefix backend run evaluate:phase10 -- --live
npm --prefix backend run report:phase10 -- live
npm --prefix backend run evaluate:phase10 -- --live --retest
npm --prefix backend run report:phase10 -- retest --compare
```

The live runner caps attempts at 125 for the first run and 50 for the retest. It pauses after a 429 and stops model attempts after three such responses. It sets temporary test-process flags, a five-second model budget and 100 calls per shop per surface per day. It does not write the real environment file. The comparison command uses all four saved run outputs in `backend/.tmp/phase10`. Repeating the commands tests the current code, so historical scores may differ.

