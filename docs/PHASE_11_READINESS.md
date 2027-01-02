# ShopReply Phase 11 release review

**Keep the pilot private.** The release decision depends on the policy subset, provider reliability and complete conversations, even when the overall score is high. [Accuracy and limitations](PHASE_11_ACCURACY.md) · [Compare the two chat surfaces](phase11-results.html)

## What changed

| Work | Implementation and boundaries |
| --- | --- |
| 11.1 Provider diagnosis | The local runner records response status, numeric retry delay, quota class when supplied and timing. The app respects Gemini retry hints on throttling. Long waits apply across both channels on that model in this process. Restarting or scaling processes loses that shared backoff. |
| 11.2 Retrieval | A local cross-encoder reranks up to 12 approved passages after lexical and multilingual retrieval. At most eight evidence rows go to the selector. The optional model uses a pinned revision and verified files. A failed load, short deadline or busy process leaves the existing hybrid results available. |
| 11.3 Question handling | Strip polite framing and compare the entire ordered FAQ topic with qualifiers intact. Route a unique matching topic before price-only lookup, keeping exact FAQs first. This is bounded normalization. Free-form translations and novel phrasing can still miss. |
| 11.4 Multiple facts | Split a limited calculation and related detail requests. Use current published rates, minimums, time estimates, approved answers and saved policy passages. A known production duration cannot establish delivery. An unsupported part remains unverified. |
| 11.5 Failure handling | If the provider fails, return an excerpt only when the local checks support it. Require an unambiguous lead and topical evidence. Reject vulnerable cases such as unsupported benefits, contact details, invalid selections and live stock. Offer the existing human path when enabled. An outage can reduce recall substantially. |
| 11.6 Conversation memory | Resolve budget changes, reference corrections, increases and reductions against current rates. Use integer paise for affordability and distinguish strict limits from inclusive ones. Leave the existing shop, channel and expiring thread boundaries intact. |
| 11.7 Evidence | Both agent surfaces can display local source labels for a matching published FAQ, passage or table row. They are evidence hints, can repeat across documents and do not identify the original PDF page. No filename or draft title is shown. Labels are omitted on ambiguous provenance or unsupported output where no matching line is available. A model score is not a calibrated probability. |
| 11.8 Evaluation | Chrome opens an actual authenticated private Agent preview and a separate signed-out storefront with the existing installer. Synthetic PDF conversations and a separate local-only public customer-question corpus have independent scorecards. No public corpus text is included in the artifacts. |
| 11.9 Release checks | Local testing and configuration review only. No deployment, live customer traffic, customer database writes, account changes or real outbound email. |

## Before a private staging trial

1. **Confirm provider capacity.** Check the project and configured model in [Google AI Studio](https://aistudio.google.com/rate-limit). [Google documents separate limits per project](https://ai.google.dev/gemini-api/docs/rate-limits). A 429 with a delay but no quota identifier cannot distinguish which limit was reached. Respect the cooldown. Track successful selections, failed calls, safe abstentions, p95 and cost independently of local hits. Before scaling horizontally, coordinate cooldowns and total spend across replicas.
2. **Review misses.** Check newly authored, independently labelled policies, mixed language, unsupported claims, ambiguous variants and multi-turn conversations. Have shop owners verify meaning and exceptions. A literal substring score cannot establish semantic safety. Keep a blind business set separate from future tuning.
3. **Isolate staging.** Use a dedicated database, staging-only secrets, trusted HTTPS app origin, verified test sender or email sink, restricted test shops and approved storefront origins. Exercise sign-in, cookies, CSRF, public opt-in, disabled widget, and authorization across two shops through the actual reverse proxy. Confirm the correct client IP reaches rate limits. Never expose the test runner, test credentials or corpus archives on the storefront.
4. **Operate the models.** Provision the pinned files on every server before enabling the ranker. Monitor memory and CPU under simultaneous policy queries, rate limits, index refresh after edits, retry delays and unavailable-provider behavior. Keep model inputs and contact details out of telemetry. Audit retention and the provider agreement before using any customer questions.
5. **Roll out gradually.** The existing enabled widget also requires shop opt-in. For rollback switch off the shop's agent setting or set `SHOPREPLY_PUBLIC_AGENT_ENABLED=false` on the server and restart. Disable only the new reranker with `SHOPREPLY_RERANKER=false`. These operations leave published content intact.

## Reproduce locally

Use a separate local MongoDB process. The following assumes Chrome, Node, both sets of project dependencies, and Playwright available to Node. The browser runner binds both origins to loopback, uses a random database name per run and drops only that database. In a first PowerShell window, from the project root with `mongod` on PATH, run

```powershell
$db = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("shopreply-p11-" + [guid]::NewGuid()))
mongod --dbpath $db.FullName --bind_ip 127.0.0.1 --port 37481
```

In another PowerShell window in the same project, run

```powershell
$env:NODE_ENV = 'test'
$env:SHOPREPLY_TEST_MONGODB_URI = 'mongodb://127.0.0.1:37481/shopreply_test'
npm --prefix backend run setup:multilingual
npm --prefix backend run setup:reranker
npm --prefix frontend run lint
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix backend test
npm --prefix backend run load:phase10
npm --prefix backend run evaluate:phase11
npm --prefix backend run report:phase11 -- offline
```

The reranker is the quantized [MS MARCO MiniLM cross-encoder](https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2). ShopReply uses the existing ONNX runtime locally. The browser harness uses Playwright from the host, without changing the application's package dependencies. If necessary point `NODE_PATH` at the directory containing the installed Playwright package.

For the separate FAQ benchmark, check the [UC San Diego public product Q&A corpus](https://mcauleylab.ucsd.edu/public_datasets/data/amazon/qa/) and applicable terms before downloading. Source credit goes to Julian McAuley and collaborators. The script checks compressed archive hashes. These files are test inputs only and should be removed from the local cache when finished.

```powershell
$folder = New-Item -ItemType Directory -Force backend/.tmp/phase11/corpus
foreach ($group in 'Appliances','Arts_Crafts_and_Sewing','Office_Products','Pet_Supplies') {
  Invoke-WebRequest "https://mcauleylab.ucsd.edu/public_datasets/data/amazon/qa/qa_$group.json.gz" -OutFile (Join-Path $folder.FullName "$group.gz")
}
npm --prefix backend run evaluate:phase11 -- --retail
npm --prefix backend run report:phase11 -- retail offline
```

Only the synthetic PDF run supports live Gemini. The existing backend-only `SHOPREPLY_AGENT_GEMINI_API_KEY` and `SHOPREPLY_AGENT_MODEL` settings are read when explicitly requested. This run can consume quota. The harness limits attempts to 54, spaces provider turns and stops further calls on a long cooldown or after three throttles. Public corpus mode rejects the live flag.

```powershell
npm --prefix backend run evaluate:phase11 -- --live
npm --prefix backend run report:phase11 -- live retail offline
```

Append `--recheck` to an evaluation to retain a separate result. For an interrupted offline run, add `--resume` to the same command. It checks complete shop boundaries and repeats the interrupted shop on both surfaces. The files appear in `backend/.tmp/phase11`. Rerunning the current code cannot recreate historical bugs. Stop the temporary MongoDB process after testing.

To reproduce the extra controls and assemble the four-run report after the main live and offline runs, run

```powershell
npm --prefix backend run evaluate:phase11 -- --retail --recheck
npm --prefix backend run evaluate:phase11 -- --policies
npm --prefix backend run report:phase11 -- live retail-recheck policies offline
```

The policy control repeats the opening FAQ and following policy question with external calls blocked. A separate optional `npm --prefix backend run evaluate:phase11 -- --live --permissions` uses up to four more Gemini attempts to recheck two businesses with explicit restrictions. Keep those replies separate from first-pass scores.

The runner enables the agent and multilingual path only in its own process, with per-shop test budgets of 100 on each surface and a five-second model budget. To avoid waiting through thousands of requests on a single loopback address, it resets in-memory test rate windows after small batches. The separate load check exercises throttling without that reset. Neither is a production traffic simulation.

