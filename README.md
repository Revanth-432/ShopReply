# ShopReply

ShopReply is a JavaScript/JSX React frontend with a local Express API. Each owner gets a private shop, FAQ set and Knowledge Base stored in MongoDB.

See [Owner authentication setup](docs/AUTHENTICATION_SETUP.md) before signing up. Password signup and the first password login on older unverified accounts require mailbox verification. Verified owners sign in with a password or a linked Google account.

## Requirements

- Node.js 22.13+ or 24+ (required by the PDF reader)
- A MongoDB Atlas connection string

## Run the ShopReply demo

After installing dependencies in both folders, open **three PowerShell terminals**. Run one row per terminal and leave all three running. Both Vite servers use the same `frontend` folder. The storefront loads the widget from the dashboard server, which proxies `/api` to the backend.

| Terminal | Change directory | Start | Check |
| --- | --- | --- | --- |
| 1 · Backend | `cd D:\Projects\ShopReply\backend` | `npm run dev` | [API health · 3001](http://127.0.0.1:3001/api/health) should show a connected database |
| 2 · Dashboard | `cd D:\Projects\ShopReply\frontend` | `npm run dev` | [Owner dashboard · 5173](http://127.0.0.1:5173/) |
| 3 · Storefront | `cd D:\Projects\ShopReply\frontend` | `npm run dev:demo` | [Demo storefront · 4174](http://127.0.0.1:4174/demo.html) |

The two npm scripts use separate Vite modes and dependency caches. Both bind to loopback on fixed ports. Stop any previous copy in its own terminal first. For the optional Gemini pilot only, open [install-test.html on 4174](http://127.0.0.1:4174/install-test.html). Opening that page on 5173 skips the pilot.

**Backend settings** in `backend/.env` (placeholders only). Restart terminal 1 after configuration changes.

- **Core demo** requires `MONGODB_URI=<Atlas connection string>`. Set `SESSION_SECRET=<long random secret>` to keep sessions stable across restarts. `PORT` defaults to 3001.
- **Gemini pilot · local test only** requires `SHOPREPLY_WIDGET_PILOT_ENABLED=<true to opt in>`, `SHOPREPLY_WIDGET_PILOT_ID=<one fictional shop’s public widget ID>` and `SHOPREPLY_AGENT_GEMINI_API_KEY=<Gemini key>`. The model and timeout have defaults.
- **Email · optional local test only** requires `SHOPREPLY_PUBLIC_URL=<dashboard origin>`, `SHOPREPLY_EMAIL_SECRET=<stable random secret of at least 32 characters>`, `SHOPREPLY_EMAIL_FROM=<verified sender>` and `RESEND_API_KEY=<sending key>`. A configured provider sends real mail. Use only a controlled inbox or leave email unchecked.

**Before the timer starts**, use the fictional Haircut salon shop. Match its install snippet to the pilot ID, enable the widget, callbacks and appointments, and set the shop timezone. Publish a saved haircut FAQ and a **Parking** source containing “Complimentary parking is behind the building.” Refresh Knowledge Base and verify **Published**. Keep parking out of the FAQs.

### Three-minute walkthrough

1. **0:00–0:30 · Saved FAQ** — Open the storefront chat and ask the exact published haircut question. Compare the reply with the saved answer.
2. **0:30–1:00 · Gemini parking** — Ask “Is there somewhere to leave my car?” Show the saved parking sentence and check terminal 1 for `gemini_invoked` followed by `matched`.
3. **1:00–2:00 · Ask a person** — Ask an unsupported question such as “Do you repair umbrellas?” Choose **Ask a person**, review the question, enter fictional details and consent. Leave email unchecked. Submit, reply from **Leads → Open conversation**, then watch the reply appear automatically in the widget.
4. **2:00–3:00 · Appointment status** — Request a future appointment with fictional details and consent. Copy **Check appointment status** and open it to show **Pending**. Confirm in **Appointment requests**, then reopen the original link to show **Confirmed**.

## Configure and run the backend

In PowerShell, open the first terminal:

```powershell
cd D:\Projects\ShopReply\backend
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
npm install
npm run dev
```

Set `MONGODB_URI` to your Atlas connection string and replace `SESSION_SECRET` with a long random secret. Keep `.env` private. The API listens only on `127.0.0.1:3001`.

Semantic matching is optional. To enable it, set `SEMANTIC_MODEL_API_KEY` in `backend/.env`; the configured model endpoint must support OpenAI-compatible chat completions and JSON mode. `SEMANTIC_MODEL_BASE_URL` defaults to `https://api.openai.com/v1`, `SEMANTIC_MODEL_NAME` defaults to `gpt-4o-mini`, and `SEMANTIC_MODEL_TIMEOUT_MS` defaults to `3500` (clamped to 500–5000 ms). Leave the key blank to use FAQ and local text matching only.

## Configure and run the frontend

Open a second terminal:

```powershell
cd D:\Projects\ShopReply\frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173/#login`. First-time owners continue to plan selection and onboarding. Returning owners open their dashboard. Use **Profile → Account & Security** to verify a legacy email, manage sign-in methods or sign out on every device. Use **Profile → Sign out** for this device.

## Run the regression suite safely

Use a dedicated disposable MongoDB instance. Tests require `SHOPREPLY_TEST_MONGODB_URI` and never fall back to `MONGODB_URI`. The runner refuses a shared host and port, even with different database names. Use a separate cluster if your app runs on Atlas. Use only test credentials with no access to application data. The guard cannot identify every alias for a server.

For a local test server, open a separate PowerShell terminal with MongoDB installed. Change the MongoDB version folder if needed.

```powershell
cd D:\Projects\ShopReply
$db = Join-Path $env:TEMP ("shopreply-tests-" + [guid]::NewGuid())
New-Item -Type Directory -Path $db
& "C:\Program Files\MongoDB\Server\8.3\bin\mongod.exe" --dbpath $db --bind_ip 127.0.0.1 --port 27018
```

In a second terminal, after installing dependencies in each folder, run the following commands.

```powershell
cd D:\Projects\ShopReply\backend
$env:SHOPREPLY_TEST_MONGODB_URI = 'mongodb://127.0.0.1:27018/shopreply_test'
npm test
cd ..\frontend
npm test
npm run lint
npm run build
```

Stop the disposable server with Ctrl+C when done. Tests create separate databases with generated names and some fixtures leave their databases on that instance. The PDF watch test starts a child server using only the validated test address. Integration tests disable configured live providers before loading the app. The suite uses mock model calls, a fake mailbox, the real local embedding model and local PDF/OCR workers.

## Knowledge Base

Open **Knowledge Base** in the dashboard navigation to add or upload, preview, edit, replace, publish, unpublish, or delete a source. Plain-text sources are limited to 20,000 characters. PDF uploads support selectable text and English scans, up to 10 MB, 50 pages and 20,000 extracted characters. The backend runs OCR locally on pages without readable text. If a page has selectable headings over scanned content, select **Use OCR on every page** before uploading or replacing it. The OCR language data is installed by `npm ci` in the backend. Check the extracted draft for errors, especially in prices and names. Use **Edit source** to make corrections, then choose **Publish for widget** or **Publish edits**.

The parser allows 8 seconds for ordinary PDFs and up to 90 additional seconds for OCR. Unlock encrypted files first and split long scans into smaller PDFs. The backend discards each PDF after extraction. Sources belong to the signed-in owner's shop and are private by default, including older sources. Publish is an explicit action. Editing or replacing a published source updates its draft only; the previous approved snapshot remains live until **Publish edits** is chosen. Unpublishing clears that snapshot immediately, and deleting a source removes it from public answers. Replacing a PDF asks for confirmation because it overwrites the source's current draft text.

### Save a conversation reply

In **Leads**, open a visitor conversation. **Save Q&A to Knowledge Base** starts checked when the latest message is from the visitor. Uncheck it for personal replies. For a longer thread, choose which visitor message the answer addresses. **Send reply** saves the message and the private draft together. A follow-up after an owner message defaults to sending only.

Choose **Review in Knowledge Base** to open the saved draft. Edit both the question and the full answer to remove names, contact information and case-specific details. Choose **Publish for widget** when the answer is suitable for everyone. The widget continues to use the approved pair until you publish edits or unpublish. Editing or deleting a source leaves the original conversation intact.

The dashboard reuses a valid security token across tabs. If the server rejects a reply because the token expired, the dashboard requests a fresh token and retries once using the same message key. An expired login requires signing in again. To run the integration test, set `SHOPREPLY_TEST_MONGODB_URI` to an isolated MongoDB instance and run `node --test test/reply-knowledge.test.js` in `backend`.

### Free local search

From `backend`, run `npm ci`, then `npm run test:local-search` and `npm run dev`. The install includes the English MiniLM sentence model (about 23 MB) and ONNX Runtime for CPU. Windows users need no GPU or additional server. On Linux x64, set `ONNXRUNTIME_NODE_INSTALL_CUDA=skip` before installing to skip an optional GPU download. The first semantic query loads the model into memory. No paid API, model key or vector database is required. For local-only chat leave `SEMANTIC_MODEL_API_KEY` blank, `SHOPREPLY_AGENT_ENABLED=false` and `SHOPREPLY_WIDGET_PILOT_ENABLED=false`.

The public widget searches the shop’s published FAQs and Knowledge Base snapshots. Standard owner preview can also see drafts and shows the source title. For multiple Q&As in a single text source, use alternating lines starting with `Q:` and `A:`. Keep each answer on one line. Blank lines between pairs are fine. Publish the source when all the answers are ready for customers. Mixed notes use plain-text search.

```text
Q: Can I pay by card?
A: We accept debit and credit cards.

Q: Do you have parking?
A: Free parking is available behind the shop.
```

New shops start without FAQs. In **Knowledge Base → Manage FAQs**, save your own questions and answers. Select public questions in **Embed Widget**. Publish PDFs and text sources separately in Knowledge Base.

### Shared chat and retrieval

#### Enable the intelligent widget for one shop

From the repository root run the following once after updating dependencies. The second command downloads the pinned multilingual E5 small tokenizer and ONNX weights (about 135 MB), verifies the files and stores them under the ignored `backend/.tmp` directory. Search runs locally. Without these files, the app still uses lexical matching and the bundled MiniLM encoder.

```powershell
cd D:\Projects\ShopReply
npm --prefix backend ci
npm --prefix backend run setup:multilingual
```

1. Configure the existing private agent key and enable flag described below. Restart the backend and frontend in separate terminals with `npm --prefix backend run dev` and `npm --prefix frontend run dev`.
2. Open **Chat Preview** and check **Agent preview**. In **Embed Widget**, select at least one safe FAQ, enable the public widget, check **Enable intelligent chat**, and save. This setting starts off for every shop. Existing snippets and widget IDs continue to work. Refresh the embedded page after saving.
3. Only enable this for a business that approves processing visitor questions and relevant published evidence with Gemini. Visitors see a disclosure. Keep personal details out of chat. The app excludes form fields and chat transcripts and screens for common contact patterns. This screening cannot detect every kind of personal information.
4. Turn off **Enable intelligent chat** to return the shop to local matching. Set `SHOPREPLY_PUBLIC_AGENT_ENABLED=false` and restart to stop the shared agent for all widgets. The separate fictional install-test pilot has its own switch. Turn off both for local-only public chat.

#### Check both chat surfaces

With the fictional rates below, open a fresh signed-out browser at `http://127.0.0.1:5173/embed/<public-widget-id>` and repeat the same questions in the signed-in agent preview. Start a new chat in each. Verify an exact published FAQ, then try the following.

| Question | Check |
| --- | --- |
| Which costs less per metre, linen or cotton? | Cotton costs ₹175 less per metre. |
| What about 4 metres? | The previous lower rate gives ₹580. |
| 2 metres cotton and 3 metres linen | The combined base estimate is ₹1,250. |
| I need fabric for windows. Which option is suitable for curtains and what is its rate per metre? | The selected evidence names linen and ₹320 per metre. |

For a delivery check, use a separate test source with a simple price table without pricing disclaimers and a separate line reading “Free delivery on orders over ₹500.” Ask for an estimate and then “Is delivery free?” The server rechecks the amounts and distinguishes strict and inclusive thresholds. It declines ambiguous rules, unsupported units and mixed rates. Calculations cover up to five named lines, integer product counts and supported measured quantities. They are estimates, with no order, booking or stock guarantee.

The memory window is 30 minutes. The agent can retain selected item names, units, quantities and list positions. It resolves them against current visibility and pricing each turn. Starting a new chat changes the conversation key. The visitor widget always filters out catalogue items hidden from customers.

#### Evaluation and limits

With the isolated test database described above, run `npm --prefix backend run test:shared-chat`. This exercises both HTTP surfaces, grounded responses, multilingual ranking, conflicting rates, withdrawal, shop isolation, expiry and budget controls. The multilingual ranking test requires the local model. `npm --prefix backend run evaluate:live` explicitly makes real Gemini requests using the backend key, a separate disposable database and fictional fixtures. It checks the expected recommendation, evidence count and provider activity. It can consume quota. Ordinary tests mock Gemini.

The additional E5 pass combines lexical and cosine ranks over at most 48 candidates after the initial lookup. Its separate process can warm up while a request uses lexical evidence. Set `SHOPREPLY_MULTILINGUAL=false` to disable that pass. Up to eight short passages can go to the selection step. The server accepts only valid references, checks compatible units and does arithmetic locally. A valid reference can still be irrelevant. Evaluate with representative shop questions before general rollout.

MongoDB's `chatusages` collection holds 31-day aggregate counters by shop, surface and UTC day, including latency totals, evidence counts, reranking, errors, misses, calls and reported token counts. It contains no messages. `SHOPREPLY_WIDGET_DAILY_CALLS` defaults to 100 and `SHOPREPLY_PREVIEW_DAILY_CALLS` to 200 per shop. A zero cap blocks that surface's shared-agent calls. Each request can reserve at most three calls including retries and translation. A failed call can consume a reservation. These are usage limits, not a currency invoice. A high answer rate alone does not establish accuracy.

All three chat surfaces run a bounded LangGraph workflow with LangChain tools for knowledge, catalogue and availability. The server picks the shop and visibility. Exact FAQs take priority. Follow-ups reuse a short-lived reference and look up the current data again. A booking suggestion can prefill an appointment form. Only the reviewed form can submit a request.

| Surface | Eligible information |
| --- | --- |
| Standard preview | Saved FAQs, current draft text, customer-visible catalogue |
| Configured agent preview | Approved FAQs and source snapshots, including catalogue items published for the private agent |
| Signed-out widget | Only approved questions, approved source snapshots and customer-visible items from the enabled shop |

The price and duration lookup checks the complete item name and retains conditions. PDF.js reads selectable text. English OCR handles unreadable pages, or every page when explicitly selected. Review the extracted rows before publishing. A clear table works best with one item per row, named columns and an explicit currency, for example `Service | Duration | Price (INR)` followed by `Trial lesson | 30 minutes | 450`. A previously saved source is searched using its existing text. If extraction omitted a row, replace the PDF or edit the draft and publish it again.

Text search considers the full eligible content. For semantic retrieval the server ranks passages by word overlap and compares up to 512 distinct candidates with local MiniLM cosine similarity. Weak or competing results can fall back. Exact prices do not rely on similarity alone. The optional private selector receives at most 15 ranked candidates, including at most 12 source passages.

MongoDB stores derived vectors on demand in `passagevectors`, keyed by shop, visibility, encoder version and passage content. Local memory holds up to 1,024 vectors. A 30-day TTL expires unused stored entries. Every lookup rebuilds eligibility from the current shop, so withdrawn passages stop qualifying immediately. No separate Atlas Search index or hosted embedding API is required. The first semantic search may take longer while vectors are built. The search declines incomplete rankings when the embedding time budget is exhausted.

### Retrieval checks

From `backend`, set `SHOPREPLY_TEST_MONGODB_URI` to a **separate disposable test server** with database `shopreply_test` and run `npm run test:retrieval`. It checks the sample PDF through the upload and chat routes, reports the number of correct prices out of 18, and tests multilingual variants, conflicting rows, publication, isolation, vector reuse, follow-ups and appointment offers. This is a labelled regression score. The production answer rate alone cannot measure correctness.

In development, look for `[shopreply.retrieval]` in the backend terminal. It reports the surface, path, outcome, elapsed time and available vector counters without chat text or IDs. Production logging of these events is off unless `SHOPREPLY_RETRIEVAL_METRICS=true`. The provider attempt count describes the private classifier only.

For a browser check, use an isolated fictional shop. Upload `backend/test/fixtures/shopreply-sample-salon-menu.pdf`, inspect the extracted draft, then choose **Publish for widget**. Enable the widget with a fictional published FAQ. Ask “How much do you charge for a fringe trim?” and “Fringe trim ధర ఎంత?” in both preview modes and the signed-out widget. Each should show ₹149. Edit the draft, leave it unpublished, and check that only standard preview sees the edit. Try “Can I speak to a person?” with callbacks enabled. With scheduled appointments enabled, ask to book the configured service tomorrow at an open time and verify the form requires review and consent.

Try publishing a fictional policy such as “We accept cash, cards and UPI. We deliver to your doorstep within 2 days.” Ask “what r ur payment options?” and “Will you ship it to my house?” in the widget. After unpublishing the policy, try again. If there is no other evidence, the widget should decline to confirm the answer.

If configured separately, the optional external semantic selector can still run after a local miss in owner preview. The public widget never uses that selector.

## Private owner agent preview

The dashboard’s **Use the opt-in agent preview** checkbox enables additional Gemini classification and translation in the private preview. Clear price questions and supported appointment checks can run locally. With agent mode disabled or its key missing, the dashboard indicates that standard preview is active. If a configured model fails, the agent falls back to local published evidence. To opt in locally, configure the following settings in `backend/.env`.

```dotenv
SHOPREPLY_AGENT_ENABLED=true
SHOPREPLY_AGENT_GEMINI_API_KEY=your-Gemini-API-key
SHOPREPLY_AGENT_MODEL=gemini-3.5-flash-lite
SHOPREPLY_AGENT_TIMEOUT_MS=4500
```

These are separate settings. Do not replace `SEMANTIC_MODEL_API_KEY`, `SEMANTIC_MODEL_BASE_URL`, or `SEMANTIC_MODEL_NAME`; those continue to control the existing semantic preview. The agent accepts a maximum 500-character question, with a configurable 500–5,000 ms provider budget. Simple service or product lists with an explicit ceiling can use the local catalogue tool directly. Other questions use structured Gemini classification and may need a translation call. A temporary HTTP 502, 503 or 504 during classification can trigger one retry within the remaining time. Throttled, invalid or timed-out responses do not trigger a classifier retry. It runs at most four graph nodes (with a recursion limit of five) and is limited to six agent requests per owner per minute. Its read-only tools are `searchKnowledge` for published FAQs and Knowledge Base text, `checkAvailability` for the shop's service schedule, and `searchCatalogue` for published product and service names and INR prices. The app formats verified slot details and booking status directly. Translation uses only the selected published excerpt, preserves numeric facts such as prices, and falls back to the original excerpt if the translation fails its checks. Contact forms submit directly to ShopReply. Without an API key, the standard preview is used with a clear note.

To check the budget filter, use a fictional service priced at ₹400 and compare **400 se kam services** with **400 tak services**. The first excludes it and the second includes it. An empty result is valid. In development, look for `path` equal to `local_budget` and `attempts` equal to 0 in the agent diagnostic. The `used` outcome means the agent completed the request. It does not prove a Gemini call. For a failure, match the response's `X-ShopReply-Diagnostic-Id` to `requestId` and inspect the duration, stage, timeout, provider status when supplied and fallback reason. Never share credentials or chat content.

### Grounded answers in the opt-in preview and intelligent widget

The private agent uses the signed-in shop's published snapshots. Exact FAQs, simple price calculations, explicit handoff and common introductions can run without Gemini. The assistant uses the shop name and checks for published catalogue items and enabled appointment availability before describing those capabilities. Standard preview retains draft access. The intelligent widget uses the same reasoning engine with public visibility restrictions.

For harder questions the agent can rewrite the lookup or split it into two searches. It ranks the original and rewritten terms against published FAQs, Knowledge Base passages (including extracted PDF rows) and up to 100 eligible catalogue items. Gemini can receive the current question and up to eight relevant excerpts of up to 420 characters each. A question with a clearly stated use can skip classification. The selector chooses an action and up to three evidence IDs. ShopReply checks those IDs, displays saved facts, and calculates differences between comparable INR prices on the server. A partial answer can identify missing information and offer **Ask a person**. An invalid response or timeout cannot create a knowledge gap. The graph never submits the handoff form.

To test with fictional data, sign in to a test shop, open **Knowledge Base**, save the following text as a source and publish it.

```text
Prices are examples before tax and delivery.
Fabric | Common uses | INR/m
Cotton | Shirts | 145
Linen | Curtains | 320
```

1. In **Chat Preview**, turn on **Agent preview** and ask “How can u help me?” Check for your shop's name and the features you have enabled.
2. Ask “Which costs less per metre, linen or cotton?” Cotton should be ₹175 less per metre. Check that the rates and the tax and delivery note are preserved.
3. Ask “What is the linen rate and is it in stock?” Check for ₹320 per metre, no stock claim and an **Ask a person** offer.
4. Edit the saved rate without publishing. Start a new chat and check that the approved rate still applies. Ask “Speak to a person” to check that no request is submitted without review and consent.

Use the development retrieval log to distinguish a local hit from a completed evidence selection (`path` of `reasoning`). A model can still miss relevant evidence. These checks with a real provider require the configured key. The automated tests in `backend/test/preview-reasoning.test.js` use mocked Gemini responses and a separate test database.

### Start the apps and run the browser smoke test

In the first PowerShell terminal:

```powershell
cd D:\Projects\ShopReply\backend
npm run dev
```

In the second PowerShell terminal:

```powershell
cd D:\Projects\ShopReply\frontend
npm run dev
```

Open the Vite URL (normally `http://127.0.0.1:5173`) and sign in. Add and explicitly publish a fictional price FAQ or Knowledge Base source. In **Embed widget**, set the shop timezone, one service, and future weekly hours. In **Chat preview**, enable **Use the opt-in agent preview** and ask a knowledge-only price question, an availability question for a future time, and a mixed Telugu/English question asking for both. Check that a published price and configured service time appear only when supported by saved data, the availability response says it is not booked, and an unrelated question is not invented. Disable `SHOPREPLY_AGENT_ENABLED` or leave the Gemini key blank and retry; the standard preview should appear with an agent-unavailable note. This browser test requires a Gemini key; automated tests use a mocked model.

Automated mock coverage runs with:

```powershell
cd D:\Projects\ShopReply\backend
npm run test:agent
npm run test:agent-route
npm run test:semantic
npm run test:knowledge
```

The agent suite uses two fictional shops with different prices and schedules, verifies published FAQ precedence, mixed Telugu/English classification, no-match behavior, timezone and future/out-of-hours boundaries, shop isolation, provider-failure fallback, and no changes to shop data. It makes no Gemini network call. The route suite uses a timestamped isolated MongoDB database to verify agent-mode requests reach the private preview route, and that disabled configuration, a missing agent key, and standard preview requests are reported separately; it drops only its isolated test database afterward.

In development, agent preview responses include `X-ShopReply-Agent-Request` (`requested` or `standard`) and `X-ShopReply-Agent-Outcome` (`disabled`, `missing_api_key`, `used`, or `agent_failure`). The backend also writes a safe `[shopreply.agent_preview]` diagnostic with configuration booleans and whether the effective process environment differs from `backend/.env`; it never logs the key or request/content text. `dotenv` loads `backend/.env` before requests are handled, but existing process variables take precedence by default. If the diagnostic reports a mismatch, remove or correct the inherited `SHOPREPLY_AGENT_*` variable and restart `npm run dev`. A provider failure is reported as `agent_failure`, not as missing configuration.

### Knowledge Gaps browser check

1. Start both apps and sign in as a fictional shop owner. In **Chat preview**, enable **Use the opt-in agent preview** and ask “Do you offer student discounts?” before any published FAQ or source answers it. Click **Flag knowledge gap**, review the question, and click **Cancel**. Verify that **Knowledge Gaps** is empty.
2. Return to the preview and flag the question. Remove any names, phone numbers, emails, or order details, confirm the review, and click **Save knowledge gap**. Open **Knowledge Gaps** and verify that the reviewed question is **Open**, with a count of 1 and a last seen time.
3. Ask again and flag it again. In the review field, change only capitalization, extra spaces, or the final question mark. Verify that the list still has one entry and that the count is 2.
4. In **Shop setup**, manually add and save a FAQ for the question. In **Embed widget**, select the FAQ under **FAQs to publish** and save. The widget can stay disabled. Ask the same question in the opt-in preview and verify the published answer appears without **Flag knowledge gap**. Return to **Knowledge Gaps**, click **Mark resolved**, and verify the same entry remains visible as **Resolved** with a count of 2.
5. Sign in as a second fictional shop owner and verify their gap list is empty. An explicit request to speak to a person, a booked or closed appointment slot, or a preview provider failure should not offer a flag.

Run `npm run test:knowledge-gaps` from `backend` to check the workflow using mocked Gemini and isolated shops. Set `SHOPREPLY_TEST_MONGODB_URI` to use a local MongoDB instance for this test. Resolving a gap changes its status only. A later flag of the same normalized question updates the count and last seen time while preserving that status.

### Customer catalogue

**Shop setup** checks saved FAQs and compares published information when opened or saved. Warnings flag likely incomplete questions, different answers to the same question, conflicting simple INR prices and appointment hours outside explicit opening times. These are review prompts. Resolve the conflict in the original FAQ, Knowledge Base, catalogue or schedule. Review and publish your changes manually. The checker reads the approved text of PDF and text sources, which share the same storage. It cannot reliably interpret every condition, discount, timetable or document layout.

Keep distinct services fully named, including age groups. For a list without a catalogue, publish a plain-text source such as `Services: Trial lesson, Group lesson.` or use a `Services:` heading followed by consecutive bullet lines. An exact manual FAQ takes priority in knowledge lookup. Equivalent simple price statements can match together. Different prices for one subject without a clear authoritative FAQ are left unanswered.

When adding an item, select **Show in customer chat** to publish it immediately. Otherwise it starts as a draft. On existing items choose **Visibility → Customer chat**. Items previously published to the private agent stay private until you change this setting. **Private agent only** hides an item from customers and the standard preview. **Draft** also hides it from the agent. Edits to visible items apply on the next question. An enabled widget is still required. **Delete** asks for confirmation and removes only that item from the current shop. It leaves the appointment setup unchanged.

For a recovery check, open the dashboard in a separate browser profile with a fictional account. Remove only the `shopreply.csrf` cookie and add a test catalogue item. The dashboard checks the account and refreshes the token once after an explicit rejection. Confirm there is just one item after refresh. Remove the `shopreply.sid` cookie and open Catalogue again. Sign in again to continue. A network error or ambiguous save result does not cause an automatic resubmission.

Try “Show me the catalogue”, “What services do you offer?”, “Products under ₹500” and “How much is a haircut?”. Results show names, types, prices and descriptions, with more items available through **Show more**. The catalogue does not track live stock or appointment availability.

### Follow-up questions in the widget and standard chat preview

Start with **Agent preview** off. Make at least two services visible in customer chat, then try these in order.

1. Ask “What services do you offer?” and “How much is it?” The assistant should ask which item you mean.
2. Say “The second one”, then “How much does it cost?” and “How long does it take?” Prices and descriptions come from the current catalogue. A missing duration can be referred to the shop.
3. Try “Anything cheaper?” to see lower-priced items of the same type. A question like “Under ₹500?” filters the previous results.
4. For a selected service, “Can I book it?” points to the existing appointment form if enabled for that service. In the widget, open the form to review the service. Nothing is booked by a chat message alone.
5. Try “What are your opening hours?” and “What about Sunday?” or “What payment methods do you accept?” and “And UPI?” Answers depend on the shop’s saved information.
6. Click **New chat** and ask “How much is it?” again. The bot should ask which item. New chat only resets the bot. Existing human conversations and requests stay separate.

### English, Telugu, Roman Telugu, Hindi and Hinglish

For a fictional shop, try “Haircut price?”, “Haircut ధర ఎంత?”, “Haircut ki entha charge chestaru?”, “Haircut की कीमत कितनी है?” and “Haircut ka price kitna hai?”. Compare the saved amount and check that a kids-only price cannot answer a general service question. Ask “మీ దగ్గర ఏ సేవలు ఉన్నాయి?” or “आप क्या सेवाएँ देते हैं?” to see a localized list. Common question frames, lists, prices and fallback messages are handled locally. Item names and custom policies can stay in their original language.

With an item at exactly ₹500, “500 se kam services” and “500 ke andar services” exclude it. “500 tak services” includes it. These are the same boundaries as “under” and “up to”. A budget-only follow-up filters the current list when there is one.

Use the same English chat box with **Agent preview** off or in the public widget. Ask “mi store eppudu open?”, “mee shop ekkada undi?” or “aapki dukaan kab khulti hai?”. To try a follow-up, ask “hair spa unda?” and then “dani price entha?” with Hair Spa in the visible catalogue.

Each message is checked locally for common Roman Telugu and Hindi expressions. Recognized questions use existing search and conversation memory. The widget still uses only published knowledge and visible catalogue items. Familiar replies use the same writing style. Custom answers and descriptions keep the shop’s wording. This covers common shopping questions and spelling variants. No language settings, extra packages or API keys are needed.

From the backend, run `node --test test/mixed-chat.test.js` for the standalone checks. The API checks in `test/mixed-chat-api.test.js` also require an isolated `SHOPREPLY_TEST_MONGODB_URI`.

### Chat memory and privacy

The optional external agent is separate. The page keeps a random chat ID in memory. New chat, reload or a different tab starts fresh. The server scopes temporary MongoDB context to the shop and widget or signed-in preview. It stores up to 50 ordered catalogue references, the selected reference, or a topic or short service label from a shop answer. It does not archive the bot transcript. Context expires after 30 minutes of inactivity even if MongoDB has not yet removed it via its TTL index. New chats leave old context to expire. Requests without a valid chat ID remain stateless.

Run `node --test test/chat-memory.test.js` in the backend with `SHOPREPLY_TEST_MONGODB_URI` set to an isolated test database.

### Private Sales Agent browser check

1. Start both apps as above and sign in as a fictional shop owner. In **Catalogue**, add Haircut (Service, ₹400), Styling session (Service, ₹650), and Draft trim (Service, ₹300). Give each a short description. Confirm they all start unpublished, then set **Visibility** to **Private agent only** for Haircut and Styling session.
2. In **Chat preview**, enable **Use the opt-in agent preview** and ask “What services can I get under ₹500?” The reply should list only **Haircut — ₹400**. It should give no stock or appointment status. For a term-based check, ask it to recommend a haircut service.
3. Return to **Catalogue** and set Haircut to **Draft**. Ask the budget question again and verify that there is no match. Edit the unpublished item, save, and verify the new price appears in preview only after you publish the item again. Changes to an already published item are visible to the private agent as soon as they are saved.
4. Sign in to a second fictional shop, publish a ₹350 Trial lesson there, and ask the same budget question. Verify that this shop lists only Trial lesson and that its owner cannot see the first shop’s items in **Catalogue**. The catalogue has no connection to the appointment schedule.

Run `npm run test:catalogue` from `backend` to exercise the owner endpoints, customer widget and private preview with isolated shops and a mocked classifier. To use a local MongoDB instance, set `$env:SHOPREPLY_TEST_MONGODB_URI = 'mongodb://127.0.0.1:27018/shopreply_test'` in that PowerShell session.

### Multilingual replies in the private preview

1. In a fictional shop, publish the FAQ “How much does a haircut cost?” with the answer “A haircut costs ₹400.” Configure Haircut, the `Asia/Kolkata` timezone, and tomorrow’s working hours to include an unreserved 10:30 a.m. slot. Open **Chat preview** and enable **Use the opt-in agent preview**.
2. Ask “How much is a haircut? Is there a slot tomorrow at 10:30 a.m.?”, “హెయిర్‌కట్ ధర ఎంత? రేపు ఉదయం 10:30కి స్లాట్ ఉందా?”, and “Haircut entha? Repu 10:30 ki slot undha?” The answers should use English, Telugu script, and Roman Telugu in that order. Each should show ₹400 and the same date, local time, timezone, and available status, with no booking made.
3. Append “Reply in English” to the Roman Telugu question and verify the answer switches to English. Ask “మీ దగ్గర సైకిల్ రిపేర్ చేస్తారా?” and verify a Telugu reply about the missing answer and an **Ask a person** option. Ask “Shop lo evarithonaina matladacha?” and verify a Roman Telugu handoff reply. Use fictional details only in the contact form if you submit a request.
4. In **Appointment requests**, verify the banner explains that confirming a scheduled appointment reserves its slot and confirming a request-only appointment records the owner’s decision.

### Assisted appointment requests in the private preview

1. Start both apps as above and sign in with a fictional demo owner. In **Embed widget**, save **Allow appointment requests**, a timezone, one service such as Haircut, and working hours that include two upcoming half-hour slots. The public widget can stay disabled.
2. Enable **Use the opt-in agent preview** and ask “Is Haircut available tomorrow at 10:30 a.m.?” using an actual future slot within those hours. The preview should report availability without opening the form. Open **Appointment requests** and verify that the list is still empty.
3. Return to **Chat preview**, then ask “Please book a Haircut tomorrow at 10:30 a.m.” Verify the form shows the service, date, local time, and shop timezone. Enter fictional contact details such as Fictional Visitor and `+1 202 555 0147` in the form. Try submitting with the consent box unchecked, then click **Cancel**. Verify the list is still empty.
4. Ask to book the same slot again. Fill in the fictional contact details, check the consent box, and click **Submit request**. Verify the preview says “Request sent. Your appointment isn’t confirmed yet.” In **Appointment requests**, verify there is exactly one **Pending** request. Ask about availability for that time again to verify that a Pending request still leaves the slot available.
5. For a stale-slot check, use two tabs signed in as the same demo owner. Open a form for a second slot in both tabs. Submit from one tab and confirm that request in **Appointment requests**. Submit the form in the other tab and verify it shows a slot-unavailable error. Sign into a second fictional owner account and verify neither request appears there.

Run `npm run test:assisted-appointments` from `backend` for the HTTP integration test. It uses a separate test database and a mocked Gemini classifier, including two concurrent submissions with the same idempotency key. To use a local MongoDB instance, set `$env:SHOPREPLY_TEST_MONGODB_URI = 'mongodb://127.0.0.1:27018/shopreply_test'` in that PowerShell session first.

### Assisted human handoff in the private preview

1. Start both apps as above and sign in to a fictional demo shop. Publish one saved FAQ in **Embed widget**, such as “What are your opening hours?” The public widget can stay disabled. In **Chat preview**, enable **Use the opt-in agent preview**.
2. Ask “Can I speak to a person?” Click **Ask a person** and check that **Your question** contains only that message and that consent starts unchecked. Click **Cancel**, then check **Leads** is empty.
3. Return to **Chat preview** and ask a shop question with no published answer, such as “Does the shop repair bicycle frames?” Click **Ask a person**, edit the question, and enter a fictional name and phone number such as Fictional Visitor and `+1 202 555 0168` in the form. Try submitting with consent unchecked. Then check consent, click **Submit**, and verify the preview says “Your request was sent to the shop.”
4. In **Leads**, verify there is one **Needs human help** lead. Open its conversation, check that only the edited question arrived, then write a test reply and refresh to verify it was saved. Sign in to a second fictional shop and verify the lead is absent there.
5. Ask the published FAQ in the first shop’s opt-in preview. Verify the saved answer appears without an **Ask a person** button. For HTTP checks covering concurrent retries, authorization, and owner replies, run `npm run test:assisted-handoff` from `backend`. This test uses an isolated database and mocked Gemini, with the same `SHOPREPLY_TEST_MONGODB_URI` option as the appointment test.

## Read-only public widget demo

In the dashboard, open **Embed widget**, select the FAQs that are safe to publish, then explicitly enable the widget and save. Widgets start disabled. The public chat considers selected FAQs first, then explicitly published Knowledge Base snapshots. Unpublished sources and drafts stay private; source answers return only a relevant excerpt. Weak or conflicting matches use the existing fallback, which keeps the **Ask a person** option available when callbacks are enabled. The private semantic matcher is never used for anonymous traffic. The owner page shows a unique public widget ID and a copyable iframe snippet. Disabling the widget makes its public endpoint unavailable.

For a local demo, leave the backend running, then open a second terminal for the dashboard:

```powershell
cd D:\Projects\ShopReply\frontend
npm run dev:demo
```

Open the [demo storefront](http://127.0.0.1:4174/demo.html). Paste one or two widget IDs from the owner dashboard (comma separated) and choose **Load widgets**. The storefront embeds widgets from the [dashboard origin](http://127.0.0.1:5173). Public chat uses the shared graph with locally verified answers, catalogue results and eligible form offers. Requests are rate limited. Gemini is optional through the shop's intelligent chat setting or the separate restricted pilot.

The one-line installation loader is served at `http://127.0.0.1:5173/widget.js`. On **Embed widget**, choose **Copy install script**. It includes your public widget ID and loads the existing `/embed/<id>` iframe route; its origin comes from the loader URL. The iframe snippet remains available as a fallback.

Callback requests are separate from FAQ answering. In **Embed widget**, explicitly enable **Allow callback requests**; this is off by default and is only effective while the widget itself is enabled. Visitors can then submit a name, phone, optional short message, and required consent. Leads are stored under that shop, and the signed-in owner can view them on **Leads**. Each lead moves only New → Contacted → Closed; the owner must click the next action and the dashboard changes status only after the server confirms. Closed leads remain visible. The public create endpoint returns only success and provides no lead read or update route. It does not trigger calls, messages, emails, or follow-ups.

When the public widget returns its standard FAQ fallback and callback requests are enabled, visitors can choose **Ask a person**. The existing request form opens with only their latest unanswered question prefilled; the visitor can edit it and must consent to share that question and their contact details before sending. The public response contains no contact details or question text. On the owner’s **Leads** page these are marked **Needs human help** and show the reviewed question. They are New leads and use the same manual status flow.

### Owner notifications

The dashboard bell lists new callback requests, **Ask a person** conversations and appointment requests, newest first. The count refreshes every 30 seconds while the dashboard is visible, when you return to the tab and when you open the bell. Previews show only the type and time. Existing records are not backfilled.

To check locally, submit one of each request in a fictional shop. Verify that the unread count rises by three. Choose **Mark read** on one notification and reload. Open the others and check that the corresponding conversation or request gets selected. Lead and appointment statuses should remain unchanged. Sign in as another owner to check that the first shop’s notifications are absent.

### Optional owner email alerts

Use the existing Resend sender, API key, stable email secret and dashboard origin described in **Configure Resend** below. Alerts start off. Open the dashboard bell → **Email alerts for Ask a person** → **Send verification code**. Enter the eight-digit code sent to your sign-in address within 15 minutes and choose **Verify and enable alerts**. Use **Turn off alerts** to stop them. Enabling again requires a fresh code.

Each new **Ask a person** conversation, including one submitted from the private preview, triggers at most one generic alert for the verified shop. The link opens the owner dashboard and requires sign-in. Open Leads to read the conversation. Follow-up messages, ordinary callbacks and appointments do not trigger this alert.

Delivery is best effort. A failed or interrupted send does not replay when the visitor retries. The saved conversation and bell notification remain available. To check without sending mail, run `node --test backend/test/owner-alerts.test.js` with `SHOPREPLY_TEST_MONGODB_URI` pointing to a disposable test MongoDB. The test injects a fake inbox.

### Shared inbox browser checklist

1. Use two isolated test owners with their own widgets enabled and callback requests turned on. Open Shop A’s install script on a signed-out storefront, ask a question that gets the fallback, choose **Ask a person**, review or edit the question, enter fictional contact details, check consent, and submit.
2. Sign in as Shop A and open **Leads**. Confirm the request is marked **Needs human help** and only the reviewed question is shown. Select **Open conversation** and verify the conversation starts with that question only, not the prior chat or the optional callback message.
3. Keep the widget and owner conversation visible. Send a plain-text owner reply and wait a few seconds for it to appear in the widget without clicking **Refresh**. Send a visitor response and check that it appears automatically in Leads. Try leaving a reply half typed on either side and check that an incoming message preserves it.
4. Sign in as Shop B and confirm Shop A’s lead and conversation are absent. A signed-out owner request, a Shop B owner request using Shop A’s conversation ID, a visitor request using only a widget/conversation ID, and a visitor request using the wrong token must all be denied. The visitor token is held only in the open widget session; closing the widget or switching devices does not provide recovery.
5. Submit a normal **Request a callback** separately and confirm it still appears as a regular New lead, without a shared conversation. Try an empty message and verify a clear error; refresh and retry a sent message to confirm it is not duplicated.

The owner conversation endpoints require the signed-in shop and CSRF protection for writes. Visitors use an unguessable token held in widget memory and sent in a request header, along with the public widget and conversation IDs. The server stores only its hash. Conversation responses contain message text and timestamps only; they do not contain contact details. Messages are plain text, limited to 2,000 characters, and public and owner conversation requests are rate limited.

Open conversations in Leads, the widget and the private conversation link check for replies about every four seconds. Checks pause when the tab is hidden or the widget is collapsed and resume when visible. Temporary failures slow down retries. **Refresh** remains available for an immediate check.

### On-demand conversation summary browser check

1. In the local fictional widget, submit an **Ask a person** request asking “Can you do a group haircut?” Use fictional contact details. In the owning shop’s **Leads**, open that conversation and reply “How many people are coming?” Leave the question unanswered.
2. Click **Summarize conversation**. Review the excerpt, which includes up to four messages of up to 240 characters each. Replace any private text still visible with `[redacted]`, or clear a message to omit it. Click **Cancel** to discard the review, then open it again to verify it starts from the conversation.
3. Confirm the review and click **Send excerpt for summary**. **Customer request** should show the group haircut request. **What the shop has already said** should show the shop’s question. **Still open** should show that the shop is waiting to know how many people are coming. The sections display supporting excerpts, with no new booking or promise inferred.
4. Refresh the visitor’s conversation and confirm the messages are the same. Go back to **Leads** and verify the status is unchanged. Reopen the owner conversation and verify the summary was not saved. Sign in as a second fictional owner and verify the conversation is absent from their Leads.

The summary uses the backend’s existing `SHOPREPLY_AGENT_GEMINI_API_KEY`, `SHOPREPLY_AGENT_MODEL`, and `SHOPREPLY_AGENT_TIMEOUT_MS` settings. Opening the review stays inside ShopReply. Only the approved excerpt goes to Gemini, and the returned summary stays in the current owner view. Run `npm run test:conversation-summary` from `backend` to check cross-shop denial, redaction, output validation, and provider failure using fictional data and a mocked model. Set `SHOPREPLY_TEST_MONGODB_URI` to use an isolated local MongoDB instance.

Appointment requests are independently controlled in **Embed widget**. Set a valid IANA timezone (for example `Asia/Kolkata`) and explicitly enable **Allow appointment requests**. For request-only shops, visitors can submit a preferred service, future date/time, name, phone, and consent as before. To offer actual availability, configure one staff member, your own service name, and weekly working hours on a fixed 30-minute grid, then enable **Use scheduled availability**. Each shop offers its own configured service; the public widget lists its future, unreserved slots in that shop’s timezone. The public availability response contains no customer data. Pending requests do not hold slots. New requests are **Pending** and are not bookings. An owner’s **Confirm** action reserves an enabled slot atomically with the status change; **Decline** never reserves it. If the schedule changes and a Pending slot no longer fits, it cannot be confirmed. Older decisions remain recorded decisions and are not converted into reservations. Appointment setup is optional and does not affect FAQ editing or publishing. No slot is confirmed automatically, and no notifications, reminders, or messages are sent.

For a plain HTML page that tests only the generated scripts, open `http://127.0.0.1:4174/install-test.html`. Replace the two placeholder script tags in `frontend/public/install-test.html` with the install snippets copied for two separate owners. This page has no React, ID input, or owner login. Each script creates one keyboard-accessible launcher and does not duplicate its launcher if the same script tag is repeated. The widget stays on ShopReply’s origin inside an iframe, including on narrow screens. These are localhost demos only; production deployment is not included.

### Optional Gemini pilot on install-test.html

The pilot defaults to off. Leave **Enable intelligent chat** unchecked for this pilot test. The shared agent takes precedence when enabled. Use one dedicated fictional shop containing only test material. Do not assume the example ID in the HTML belongs to a test shop.

1. Enable that shop's widget and callbacks. Publish a Knowledge Base source containing “Complimentary parking is behind the building.” Keep any matching FAQ unpublished for this check. Published PDF extracts work through the same approved text snapshot.
2. Use that shop's install snippet in `frontend/public/install-test.html`. Leave one launcher active to avoid overlapping buttons.
3. In a PowerShell terminal from the repo root, opt in for this backend process only. Replace the placeholder with the same single 32-character public widget ID. The existing `SHOPREPLY_AGENT_GEMINI_API_KEY`, `SHOPREPLY_AGENT_MODEL` and `SHOPREPLY_AGENT_TIMEOUT_MS` settings in `backend/.env` supply the provider configuration independently of the private agent switch.

   ```powershell
   cd backend
   $env:SHOPREPLY_WIDGET_PILOT_ENABLED = 'true'
   $env:SHOPREPLY_WIDGET_PILOT_ID = '<fictional-shop-widget-id>'
   npm run dev
   ```

4. In two other terminals run `cd frontend` and then `npm run dev` in one and `npm run dev:demo` in the other. Open [the local install test](http://127.0.0.1:4174/install-test.html). Ask “Is there somewhere to leave my car?” and look for the exact saved parking sentence. Ask “Do you rent bicycles?” with no relevant evidence and check the fallback and **Ask a person**. The third supported test question is “Can I bring my dog?”.
5. Stop the pilot backend and close its terminal. Starting normally in a new terminal leaves the pilot off with the default settings.

Only those exact examples are eligible after published FAQ and local knowledge matching miss. The server sends its own preset text and up to 12 published passages of up to 420 characters from the newest 24 published sources. The browser marker is public and cannot authorize free-form input or select another pilot shop. The selector has no tools. It can choose an ID or return no match. Invalid output, missing configuration, a timeout, or exceeding six model attempts per minute per backend process keeps the usual fallback. Production mode disables the pilot.

For automated checks set `SHOPREPLY_TEST_MONGODB_URI` to a disposable MongoDB instance and run `node --test backend/test/widget-pilot.test.js` from the root. The test mocks Gemini's HTTP response.

### Review a callback lead

1. Use a fictional shop with **Enable public widget** and **Allow callback requests** turned on. In its signed-out widget, choose **Request a callback**. Enter fictional details, consent and send “How much would it cost to book a guided tour for four people? Reference ABC.”
2. In the owner dashboard, open **Leads → Review lead** on that callback. This action is separate from **Open conversation** for handoffs. Opening the review does not call Gemini.
3. Review the first 240 characters of the redacted message. Replace “Reference ABC.” and any remaining private details with `[redacted]`. Editing clears approval. Cancel to discard the review or check the approval box and click **Generate suggestion**.
4. Look for a pricing suggestion and a relevant missing detail such as the preferred date. The suggestion is advisory. Closing it leaves the lead and its status unchanged. Sign in as a second fictional shop and verify the callback is absent.

Lead review uses the existing server-side Gemini agent key and model with a separate 12-second deadline. Only the approved excerpt is shared as customer input. No suggestion is saved or sent to visitors. On failure, the development backend prints `[shopreply.lead_review]` with the stage, elapsed time, timeout flag and HTTP error status when available. Run `node --test test/lead-agent.test.js` from `backend` for an isolated two-shop test with mocked Gemini responses.

### Draft a callback follow-up

1. Submit a fictional callback with “How much is a guided tour for four people?” Open **Leads → Draft follow-up** as that shop’s owner.
2. Review the short message excerpt. Replace private details with `[redacted]`. Editing clears approval. Check the approval box and click **Generate draft**.
3. Check that the **Not sent** draft asks for a preferred date without quoting a price. Edit it, click **Copy**, and paste into a blank local editor to verify the edited text.
4. Click **Discard**. Verify the lead status and message are unchanged. Leaving the page also clears the draft. Copying puts the text on the clipboard, where it remains until replaced.

The owner-only `POST /api/leads/:leadId/follow-up` uses the same redaction, approval, CSRF checks, rate limit and Gemini settings as lead review. Gemini selects the topic and missing detail from the approved excerpt. ShopReply uses fixed wording to avoid unverified claims. Drafts are never sent to customers, scheduled or saved.

### Visitor appointment status

After sending a new request in the public widget, use **Check appointment status** or **Copy link**. If the host blocks clipboard access, select and copy the displayed link manually. Save it before closing the widget or starting another request. Anyone with the full link can read this one request's status. Keep it private. There is no sign-in, phone lookup, link recovery, or automatic notification.

1. In two fictional shops, enable appointment requests and publish a test FAQ. Enable scheduled availability in only the first shop.
2. Open each widget signed out. Submit with fictional contact details and consent, keep the links, and verify **Pending**. Close the visitor tabs.
3. In each owner's **Appointment requests**, confirm the request. Reopen each saved link in a new private window. The first should show **Confirmed** with the reserved slot. The second should show acceptance without a reservation. Check the time in the original shop timezone.
4. Submit a separate request and decline it. Reopen that link to check **Declined**. Changing the shop or a character of the secret should give the same unavailable message. No status page should show visitor contact details.

The widget generates an independent 256-bit secret and keeps it with the retry key until submission succeeds. MongoDB stores a shop-bound hash. The link uses a URL fragment on `/appointment-status`. A lookup sends the credential in the JSON body, omits cookies and referrers, and reads the current request and reservation together. Keep request bodies out of logs. Existing links have no automatic expiry and remain usable if new submissions are disabled. Older requests and private preview submissions have no status link.

From `backend`, run `node --test test/appointment-status.test.js test/assisted-appointments.test.js test/public-widget.test.js` with a test MongoDB connection. Set `SHOPREPLY_TEST_MONGODB_URI` for all three suites.

## Build and health check

```powershell
cd D:\Projects\ShopReply\frontend
npm run build
```

The backend health route remains available without MongoDB and reports `database: not connected`. Auth and shop data operations require MongoDB and return a clear error when it is unavailable.

## API and security

- `GET /api/health` — API and database status.
- `GET /api/auth/csrf` — secure session CSRF token.
- `GET /api/auth/me` — current session owner.
- `POST /api/auth/register` starts email verification. `POST /api/auth/register/verify` completes signup. `POST /api/auth/login` signs in with a password.
- `POST /api/auth/logout` — destroy the current session.
- `GET /api/shop` and `PUT /api/shop` — load and save only the signed-in owner's shop.
- `GET /api/knowledge-sources` — list the signed-in owner's sources.
- `POST /api/knowledge-sources` — add a titled plain-text source.
- `POST /api/knowledge-sources/upload-pdf` — extract text from a PDF into a private draft. Send `X-PDF-OCR: all` to scan every page on upload or replacement.
- `PUT /api/knowledge-sources/:sourceId/replace-pdf` — replace only that owner's source draft text from a PDF, retaining the published snapshot.
- `PATCH /api/knowledge-sources/:sourceId` — edit a source draft without changing its published snapshot.
- `PATCH /api/knowledge-sources/:sourceId/publication` — explicitly publish the saved text or unpublish it.
- `DELETE /api/knowledge-sources/:sourceId` — delete a source only when it belongs to the signed-in owner's shop.
- `POST /api/chat/preview` — answer from an exact saved FAQ first, then local text and semantic search, then optional external selection; otherwise return the existing fallback.
- `GET /api/leads` — list leads and handoff conversation links for the signed-in owner's shop.
- `GET /api/appointment-requests` and `PATCH /api/appointment-requests/:requestId/status` — read the signed-in owner's appointments and record Pending → Confirmed/Declined decisions; scheduled confirmations reserve their slot atomically.
- `POST /api/public/appointment-status` — read one appointment using the widget ID and private token. Limited to 30 lookups per IP per minute. Returns the shop name, service, requested instant and timezone, decision and reservation status.
- `GET /api/conversations/:conversationId` and `POST /api/conversations/:conversationId/messages` — read and append plain-text messages only within the signed-in owner's shop; writes require CSRF.
- `GET /api/conversations/:conversationId/summary-excerpt` and `POST /api/conversations/:conversationId/summary` — prepare and summarize an owner-reviewed excerpt. The summary request requires CSRF and does not write to the conversation.
- `GET /api/public/widgets/:widgetId/conversations/:conversationId` and `POST /api/public/widgets/:widgetId/conversations/:conversationId/messages` — read and append messages only with the widget ID, conversation ID, and the visitor's conversation token in `X-Conversation-Token`; the token is never returned by the API.

Passwords are hashed, sessions are stored in MongoDB, and session cookies use `HttpOnly`, `SameSite=Lax`, and `Secure` when `NODE_ENV=production`. State-changing requests require the session CSRF token. Sign-in and account creation attempts are rate limited. The old ownerless demo record is left untouched and is not accessible through these routes.

## Knowledge Base integration test

With `SHOPREPLY_TEST_MONGODB_URI` configured, run:

```powershell
cd D:\Projects\ShopReply\backend
npm run test:knowledge
```

The test creates two isolated owners and shops in a new database named `sr_kb_api_<timestamp>` on the dedicated test server. It tests separate private-preview haircut prices, signed-out access denial, sign-in persistence, cross-owner list/delete denial, and per-owner source deletion. It also verifies public KB publication defaults off, separate ₹299/₹499 published answers from signed-out widgets, FAQ precedence, draft edits staying private until republished, unpublishing and deletion removing answers, unrelated-question fallback, and cross-shop publish denial. The generated test database is intentionally left in place; it does not modify the app's existing `test` database or demo shops.

The same test uploads selectable-text PDF fixtures for two isolated shops, publishes the ₹299/₹499 text, replaces one source with a ₹399 PDF, verifies its public answer remains ₹299 until republished, and verifies a failed replacement preserves a different unpublished draft and the published version. It also checks cross-shop replacement denial and same-source replacement. A separate route case sends a normal ReportLab-generated PDF with embedded selectable Unicode text through the authenticated raw-PDF HTTP upload route, verifies `Fringe trim` and `₹149` are extracted into a private draft, and checks the error for a blank PDF. English scans are supported by the local OCR worker.

PDF parser checks can run without MongoDB:

```powershell
cd D:\Projects\ShopReply\backend
npm run test:pdf
```

This suite checks Unicode text, separate price columns, mixed text and scanned pages, and OCR with selectable headers. It also checks error codes for invalid, blank, over-page, oversized, and wrong-type PDFs.

To exercise the authenticated upload route under the same Node watch runtime used by `npm run dev`, run:

```powershell
cd D:\Projects\ShopReply\backend
npm run test:pdf-watch-route
```

This test starts a temporary development server against a fresh `sr_pdf_watch_<timestamp>` database and uploads the representative selectable-text PDF through the HTTP route. It requires `SHOPREPLY_TEST_MONGODB_URI` and does not use existing shops.

### PDF upload browser checklist

1. Sign in as two isolated owners and open each **Knowledge Base**. Upload a selectable-text PDF titled `Haircut prices` containing `A haircut costs ₹299.` for Shop A and `A haircut costs ₹499.` for Shop B. Check each source appears as Private and preview the extracted text.
2. Publish both sources, enable the two public widgets, and ask `How much does a haircut cost?` in each signed-out widget. Verify A returns ₹299 and B returns ₹499.
3. In Shop A, choose **Replace PDF** and select a valid PDF containing `A haircut costs ₹399.`. Confirm the replacement warning. Verify the draft now shows ₹399 while the public widget still answers ₹299.
4. Try replacing A’s source with a non-PDF or encrypted PDF. Verify an error appears and the draft and published preview remain unchanged. Sign in as Shop B and try replacing A’s source; verify it is denied.
5. Choose **Publish edits** for A and verify the public answer changes to ₹399. Unpublish A’s source and confirm A falls back while B still returns ₹499.

Run semantic matcher tests with:

```powershell
cd D:\Projects\ShopReply\backend
npm run test:semantic
```

These tests use a mocked candidate selector and never call a real model. They cover paraphrased FAQ selection, both shop-specific haircut excerpts, fallback for unrelated/invalid/timeout results, exact/local matching precedence, candidate bounds, and shop-specific candidate isolation.

## Public widget integration test

With `SHOPREPLY_TEST_MONGODB_URI` configured, run:

```powershell
cd D:\Projects\ShopReply\backend
npm run test:public-widget
```

The test creates two isolated owners and shops in a new database named `sr_public_widget_<timestamp>`. It checks their distinct published FAQ answers, unpublished FAQ and private-source fallback, disabled/unknown widget behavior, and authentication on owner controls. It leaves this generated test database in place and does not modify existing shops.

The same test now checks callback request consent and phone validation, disabled callback capture, same-key retry deduplication, signed-out lead-read denial, and that a saved lead appears only in its owning shop. It uses fictional test contact details in the isolated test database. It also tests handoff-to-conversation creation and retry deduplication, the visitor → owner reply → visitor reply flow, explicit visitor refresh, message retry deduplication, empty-message validation, and signed-out, wrong-token, and cross-shop access denial.

### Public Knowledge Base browser checklist

1. Sign in as two isolated shop owners. In each **Knowledge Base**, add a source titled `Haircut prices` with `A haircut costs ₹299.` for Shop A and `A haircut costs ₹499.` for Shop B. Confirm each source starts Private.
2. In **Embed widget**, publish an unrelated FAQ and enable both widgets. Keep the haircut-price FAQ unpublished or absent.
3. In a signed-out storefront at `http://127.0.0.1:4174/demo.html`, load both public widget IDs and ask `How much does a haircut cost?`. Verify each widget returns only its own published price.
4. Publish a matching haircut FAQ in Shop A with a different answer. Verify the FAQ answer takes precedence over its source. Unpublish that FAQ and verify the source answer returns again.
5. Edit Shop A’s published source to `A haircut costs ₹399.` and save. Verify the public answer remains ₹299 until **Publish edits** is selected, then changes to ₹399.
6. Unpublish the source and verify the fallback returns; publish it again, delete it, and verify the fallback remains. Confirm Shop B still returns ₹499, an unrelated question falls back, and **Ask a person** remains available when callback requests are enabled.

### Callback browser checklist

1. Enable and save the widget and **Allow callback requests** for two test shops.
2. Open each install script on a separate browser profile/window with no owner account signed in. Check that **Request a callback** appears only for the enabled shop.
3. Submit fictional contact details with consent checked. Try submitting without consent and with an invalid phone number; both should be rejected.
4. Confirm the request and timestamp appear in that shop’s **Leads** page after owner sign-in, and do not appear in the other shop’s Leads page.
5. Disable callback requests and verify the form is no longer offered and a direct submission is rejected. Ask a published FAQ to confirm it still answers; ask about a private Knowledge Base detail and confirm the standard fallback.
6. On **Leads**, use **Mark contacted** and then **Close lead**. Refresh the page and confirm the lead remains visible as Closed. Verify a second owner cannot change it.
7. Ask an unsupported question in one widget, choose **Ask a person**, review/edit the question, and submit with consent. Confirm the owner sees only that submitted question with the **Needs human help** label, while the other shop owner sees no such lead.
8. Set a timezone and enable appointment requests for a test shop. As a signed-out visitor, submit a future service request and verify the success text says it is not confirmed. Confirm it appears once as Pending with the chosen timezone for that owner only. Try a past date, missing consent, a disabled setting, and repeating the same submission.
9. On the owner’s **Appointment requests** page, confirm one Pending request and decline another. Refresh and verify both decisions persist and the rows remain visible without actions. Try a stale decision and verify it is rejected; an expired request cannot be confirmed but can be declined.
10. Configure two isolated businesses with different service names (for example, Haircut and Trial lesson), one staff member each, and weekly 30-minute hours. Confirm each public widget shows only its owner’s service and that shop’s available times. In a signed-out widget, choose a future date and available time, then submit two Pending requests for the same slot in Shop A. Confirm both concurrently in Shop A; only one should become Confirmed, and the slot should disappear from A’s public availability while remaining available in Shop B. Also try a past and out-of-hours time, then change A’s schedule so another Pending request no longer fits and verify it remains Pending and cannot be confirmed. Verify FAQ publishing works for a shop with appointment availability left off.

## Browser smoke test

With MongoDB and a semantic model key configured, run both apps and sign in as an owner. Save the FAQ `Do you offer home delivery?` with a known answer, then ask `Is home delivery available?` in the private chat preview; the preview should show the saved FAQ answer. Add a source titled `Haircut prices` with `A haircut costs ₹299`, ask `How much does a haircut cost?`, and confirm the reply includes the saved title and price. Ask an unrelated question and confirm the existing fallback. Sign in as a second owner with a `₹499` source and verify that preview returns only that owner’s price. This is a manual smoke-test procedure; the automated checks above use a mocked selector.

## Optional public appointment emails

Use the Resend settings below, including a stable `SHOPREPLY_EMAIL_SECRET`. Serve
`/verify-appointment-email` and `/appointment-status` from the same frontend origin
as the widget. No additional provider or credentials are required.

1. In a signed-out widget, request a future appointment, check **Email me the shop’s decision** and enter a controlled test address. Keep the private status link.
2. Open the verification email and click **Confirm email** within 15 minutes. Each request requires a separate verification, even for the same address.
3. In **Appointment requests**, confirm or decline. The email goes out once both verification and the decision are saved, in either order. Open the emailed status link and compare it with the receipt. Only a confirmed request with a matching reservation should say the slot is reserved.
4. If verification fails, use the original receipt. If the decision email fails, the owner can use **Retry email** within 23 hours of the first delivery attempt. Refresh after a minute if an attempt was interrupted. Retrying never changes the decision. Provider acceptance does not guarantee inbox delivery.

For a fake mailbox test, set `SHOPREPLY_TEST_MONGODB_URI` to a disposable MongoDB instance and run `node --test backend/test/appointment-email.test.js` from the repo root. A configured server uses real email.

## Optional email replies for Ask a person

Only public handoffs offer email. The existing widget still works without email.
The visitor opts in and clicks **Confirm email** within 15 minutes. Only subsequent
owner replies are emailed. Earlier messages stay in the conversation. The mail
contains the shop name, that saved reply and a private link. Reply on ShopReply,
not by email. Anyone with the link can read and respond to that conversation.
Keep it private. The page clears the fragment on open, so reopen the email link
after a reload. The widget must remain enabled.

### Local inbox test for Ask a person

1. Create a sending key at https://resend.com/api-keys. Keep it private. The Resend test sender can only send to your own Resend account address.
2. Stop the backend. In the backend folder run `npm.cmd run email:setup` on Windows or `npm run email:setup` elsewhere. Paste the key into the hidden terminal prompt. The command fills missing settings in the existing ignored `.env`, including a random secret and the test sender `onboarding@resend.dev`. It preserves configured values. It does not contact Resend or verify the key.
3. Run `npm.cmd run dev` and keep the frontend running at the configured URL. Check **Embed widget → Allow callback requests** for setup status. Refresh the embedded widget. Email is unavailable until the backend has all four settings.
4. Start a new **Ask a person** request and opt into email. Enter the address you use for Resend. Open the newest link on the same laptop and click **Confirm email**. Return to the conversation and wait for the email status to update. Future owner replies to this conversation can now be emailed.
5. If no message arrives, check spam, Resend's email logs and the backend terminal. An HTTP 403 may mean a sender or recipient restriction. For other recipients use a verified sender as described below. Never share keys, raw links or your environment file.

### Configure Resend

The dashboard checks key format, a single sender mailbox (optionally with a display name), a secret of at least 32 characters, and a dashboard origin without a path, query or credentials. Use HTTPS except on localhost or 127.0.0.1. These checks do not verify sender ownership, account permissions or deliverability. ShopReply allows `onboarding@resend.dev` only for local setup. [Resend limits test mail to your account address](https://resend.com/docs/api-reference/errors). For other recipients use your own verified sending domain. Keep real sending credentials out of test environments.

1. Verify a sending domain in Resend, disable email link tracking and use a sending-only API key. Use a dedicated no-reply address on that domain.
2. In `backend/.env` set `RESEND_API_KEY`, `SHOPREPLY_EMAIL_FROM` (sender address), and
   `SHOPREPLY_PUBLIC_URL` (trusted frontend origin, locally `http://127.0.0.1:5173`; use HTTPS for non-local access).
   Set `SHOPREPLY_EMAIL_SECRET` once with the output of
   `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
   Keep it stable across restarts and instances. Changing it breaks generation of further links for previously verified conversations.
3. Restart with `cd backend` then `npm run dev`. From another terminal at the root run
   `cd frontend` then `npm run dev`. The frontend must serve the SPA at
   `/verify-email` and `/conversation` and proxy `/api`. Never log request headers or mail payloads.
   Local links work only on the machine running the app.

Owner **Send reply** saves the message first. Refresh to see pending, not enabled,
failed or accepted by provider. Acceptance does not confirm inbox delivery.
**Retry email** reuses the saved message and provider idempotency key. After a
process interruption refresh after one minute to retry. Retries stop after 23 hours
to stay within [Resend's idempotency window](https://resend.com/docs/dashboard/emails/idempotency-keys).
If verification mail fails the visitor can still use the widget. Keep the widget open. The original visitor can request up to three more verification emails, one per minute, to the same address. A successful resend replaces the previous link. A failed resend leaves an earlier unexpired link usable.

### Check with fictional data

Run `node --test backend/test/conversation-email.test.js` with
`SHOPREPLY_TEST_MONGODB_URI` pointing to a disposable MongoDB instance. This test
injects a fake mail transport and uses two fictional shops. Normal configured
servers send real mail, so use only controlled test addresses for manual checks.

1. Enable the widget and callbacks. In a signed-out widget ask an unsupported question, choose **Ask a person**, review the question, consent and check **Email me replies**. Enter a test address and submit.
2. Check the verification email has no question or conversation link. Confirm once and close the widget.
3. In **Leads → Open conversation**, send a unique reply. Check that only one email arrives with exactly that reply. Open **Continue conversation** in a fresh Incognito window and respond. Verify that the response appears automatically in the open Leads conversation.
4. Repeat without opt-in and with an unconfirmed address. Neither should receive reply mail. Check that a second shop has no access.
