# ShopReply Phase 12 implementation and verification

See the [accuracy report](PHASE_12_ACCURACY.md) and [paired browser results](phase12-results.html) for observed outcomes. The private Agent preview and agent-enabled installed widget share the new logic. The standard private preview remains a separate mode.

## Implementation

| Milestone | Implementation and boundary |
| --- | --- |
| 12.1 · Provider latency | For a single supported policy question, the router can skip the classifier. A compact selector returns one ID or zero. A high-confidence local decision needs a complete sentence, a clear cross-encoder margin, explicit topical support, agreement with multilingual retrieval and a gap over the second passage. The five-second deadline, attempt caps and provider cooldown remain in force. Provider latency can still exceed that deadline. |
| 12.2 · Retrieval | Rewrites remove enquiry framing while retaining technical qualifiers and unit distinctions. The optional local cross-encoder and multilingual ranker rerank the signed-in or installed shop's published evidence. The policy path removes unrelated price rows and keeps eligible FAQ entries. |
| 12.3 · Multiple documents | An estimate can include independently verified details from the current PDF rate, separate policy text, an exact catalogue item and an FAQ. Each clause is verified separately. Compound calculations remain bounded to three parts, and an unsupported part can trigger human help. A single request reuses a single catalogue read. |
| 12.4 · Intent | A total spending limit differs from a per-unit price filter. The new path checks explicit use labels and minimums, identifies a shortfall and can present up to three comparable options. A broader use is qualified and requires the customer to check suitability. |
| 12.5 · Multilingual | Quantity and affordability questions with English item names can use Telugu or Hindi units and Roman Telugu or Hinglish phrasing. Server-rendered calculation labels change language. Figures, names and independent source caveats are preserved. Full translation of arbitrary PDFs, transliteration of every product name and every dialect remain outside this coverage. |
| 12.6 · Grounded wording | Total-budget replies explain the minimum, shortfall or number of whole units covered, with additional-charge caveats. The selector has no authority to set a price, declare live inventory, confirm a slot or issue a refund. Policy replies use approved passages verbatim. |
| 12.7 · Memory | The current conversation can raise, reduce or double the spending limit. A follow-up reads published rates again and respects unpublishing. Two optional booleans on the expiring chat context distinguish overall spending and qualified use. The workflow stores a matched use label and structured references. It does not store raw prompts as memory. |
| 12.8 · Clarification | Reject mismatched units, differing rates, unsupported uses and contradictory policy sentences with the same wording but different polarity or numeric limits. Require a valid ID and a relevant timing statement for compact time questions. This guard cannot detect every semantic contradiction. Exact published FAQs retain priority. |
| 12.9 · Evaluation | Chrome, isolated shops, a separate signed-out storefront origin and real HTTP. The retail benchmark denies model traffic. The separate synthetic test permits the configured Gemini endpoint. A provider-blocked control uses the same policy questions and FAQ context. |

## Files

- The backend changes are in `src/server.js`, `src/models/ChatMemory.js` and the services `budgetAdvice.js`, `estimateLanguage.js`, `businessReasoning.js`, `priceTables.js`, `mixedChat.js`, `chatMemory.js`, `chatGraph.js`, `policySearch.js` and `ownerAgent.js`.
- `backend/src/services/previewReasoning.js` distinguishes physical preparation questions from prices and recognizes questions about required equipment. This adjustment followed the first browser run.
- The fixtures and checks are in `backend/test/phase12.test.js`, `backend/scripts/phase12/` and the shared browser/report tools under `backend/scripts/phase11/`. The new commands are in `backend/package.json`. No new runtime dependency or credential was added.

## Reproduce using PowerShell

From the repository root, with Node, Chrome, installed project dependencies and Playwright available to Node, start an empty MongoDB process in a separate terminal. Use a different dedicated loopback port if this one is occupied. Never use customer data.

```powershell
$db = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("shopreply-p12-" + [guid]::NewGuid()))
mongod --dbpath $db.FullName --bind_ip 127.0.0.1 --port 37482
```

In another terminal at the repository root, run the following. If Playwright is installed outside the project, point `NODE_PATH` at its parent node_modules directory. The setup commands provision local models if absent.

```powershell
$env:NODE_ENV = 'test'
$env:SHOPREPLY_TEST_MONGODB_URI = 'mongodb://127.0.0.1:37482/shopreply_test'
npm --prefix backend run setup:multilingual
npm --prefix backend run setup:reranker
npm --prefix frontend run lint
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix backend test
npm --prefix backend run evaluate:phase12 -- --policies
```

To repeat the local customer-question test, review the terms of the [UC San Diego Amazon Q&A corpus](https://mcauleylab.ucsd.edu/public_datasets/data/amazon/qa/) from Julian McAuley and collaborators. This test verifies archive digests and accepts only the pinned input files. Download them for local evaluation only.

```powershell
$dir = New-Item -ItemType Directory -Force backend/.tmp/phase12/corpus
foreach ($group in 'Home_and_Kitchen','Patio_Lawn_and_Garden','Sports_and_Outdoors','Musical_Instruments') {
  Invoke-WebRequest "https://mcauleylab.ucsd.edu/public_datasets/data/amazon/qa/qa_$group.json.gz" -OutFile (Join-Path $dir.FullName "$group.gz")
}
npm --prefix backend run evaluate:phase12 -- --retail
```

The next command uses live Gemini on fictional shops and consumes provider quota. It reads only the agent settings needed from the existing backend configuration. Use the existing `SHOPREPLY_AGENT_GEMINI_API_KEY` and `SHOPREPLY_AGENT_MODEL` on the server. The runner limits the live run to 80 outbound attempts and respects long throttles. Do not combine `--retail` and `--live`. Without a configured provider, use the default offline test and report the offline results separately.

```powershell
npm --prefix backend run evaluate:phase12 -- --live
npm --prefix backend run report:phase12
# Optional focused retests. The last two make additional live calls.
npm --prefix backend run evaluate:phase12 -- --retail --missed
npm --prefix backend run evaluate:phase12 -- --live --preparation
npm --prefix backend run evaluate:phase12 -- --live --probe
```

The report command uses complete runs under `backend/.tmp/phase12` and writes CSVs, Markdown tables and a standalone `comparison.html`. No raw public questions or product identifiers are included. The browser harness uses ephemeral HTTP ports, randomized databases, and test-only rate-window resets to avoid loopback throttling. It checks for unexpected lead, appointment and conversation writes, then removes only the database for that run. Stop the temporary MongoDB process and discard temporary benchmark archives after testing. These checks do not simulate production concurrency or certify provider capacity.

## Browser smoke test

1. In a fictional shop enable the agent for the widget. Publish a selectable-text price table with headings `Item | Common uses | Price (INR/m) | Min. (m)` and row `Polyester | Uniforms | 105 | 1000`. Keep an edit to the price as an unpublished draft.
2. In Chat Preview turn on Agent mode. Ask “I have ₹50,000. What fabric would you recommend for school uniforms?” Check for the broader-use caveat, the ₹1,05,000 minimum and ₹55,000 shortfall.
3. In the same thread ask “What if I increase my budget to 1.5 lakh?” Check for 1,428 metres costing ₹1,49,940 before extra charges. No order or booking should be created.
4. Ask “5 మీటర్లు Polyester ధర ఎంత?” and “5 मीटर Polyester का दाम कितना है?” Check the ₹525 estimate and the minimum warning. Start a new chat and check that the old budget cannot be reused.
5. Install that fictional shop's existing script on a separate local storefront and repeat in a signed-out Chrome window. Verify that only published information appears. Disable the agent for the widget after the test if it is still a private pilot.

