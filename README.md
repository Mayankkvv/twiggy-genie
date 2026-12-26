<div align="center">

<img src="client/public/twiggy-genie.png" width="82" alt="Twiggy Genie lamp">

# Twiggy Genie

**Find a meal, check the menu and approve the final price in one conversation.**

[Open the live app](https://twiggy-genie-4z3l.onrender.com) · [Watch the demo](https://github.com/Mayankkvv/twiggy-genie/raw/refs/heads/main/docs/walkthrough.webm) · [Connect MCP](#connect-an-mcp-client) · [Walkthrough](docs/WALKTHROUGH.md) · [Architecture](ARCHITECTURE.md)

[![Check Twiggy](https://github.com/Mayankkvv/twiggy-genie/actions/workflows/check.yml/badge.svg)](https://github.com/Mayankkvv/twiggy-genie/actions/workflows/check.yml)

</div>

![Bengaluru restaurant listings and a live vegetarian lunch search in Genie](docs/genie.jpg)

| Cities | Restaurants | Dishes | MCP tools | Supplied intents passed |
| ---: | ---: | ---: | ---: | ---: |
| 6 | 120 | 3,000 | 12 | [35 of 40](evals/results/latest.json) |

## Try a first order

1. Open [Twiggy](https://twiggy-genie-4z3l.onrender.com) and choose **Instant Demo**. Select Bengaluru, vegetarian, peanut allergy and a ₹500 budget.
2. Open Genie and type **Find veg lunch under 350**. Expand a search card to see its filters and results. **Trace** opens the full conversation trace.
3. Pick a dish, try **make it two**, then choose **Review cart**. If two portions exceed ₹350, Genie keeps the first quantity.
4. Check the delivery fee, address and total. Select **Place order** or reply **yes** to start a simulated delivery. Watch the status change in chat.

> This is a challenge simulator. No payment is taken and no food is dispatched. Allergy checks use the supplied catalogue. Keep permanent restrictions in your profile and use fictional addresses for the demo.

<details>
<summary><strong>See the checkout preview in dark mode</strong></summary>

![Genie showing one Medu Vada, delivery fee, destination and the explicit approval step](docs/preview.jpg)

</details>

## What runs where

| Layer | Responsibility |
| --- | --- |
| React storefront | Browse, chat, voice controls, shared bags and live order updates over SSE |
| Genie | Handles clear edits directly and uses LangGraph with Groq for free-form requests |
| Streamable HTTP MCP | Gives Genie and external clients the same typed commerce tools under the caller’s bearer token |
| Express and MongoDB | Check ownership, diet, allergens, opening status, ETA, spend limits and checkout consent |

The [health endpoint](https://twiggy-genie-4z3l.onrender.com/api/health) reports database readiness and catalogue counts. Allow time for a cold start before connecting a client.

## Run locally

Use Node.js 24 or newer, npm, MongoDB and a Groq API key. From the repository root in PowerShell run

```powershell
npm ci --prefix server
npm ci --prefix client
Copy-Item server/.env.example server/.env
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Keep an existing environment file if you already have one. Set `JWT_SECRET` to the generated secret and set `MONGODB_URI` and `GROQ_API_KEY` in `server/.env`. Use a dedicated database. Seeding upserts the catalogue and synchronizes indexes. Start the server in one terminal and Vite in another.

```powershell
npm run seed --prefix server
npm start --prefix server
```

```powershell
npm run dev --prefix client
```

Open [the storefront](http://localhost:5173). [Health](http://localhost:5000/api/health) shows database readiness and catalogue counts. Vite proxies both API paths. For one server, build the frontend with `npm run build --prefix client` and open [port 5000](http://localhost:5000). Leave `VITE_API_URL` unset for same-origin builds.

## Connect an MCP client

**Remote endpoint** `https://twiggy-genie-4z3l.onrender.com/mcp`

Start with a fresh identity for each scenario. This PowerShell example calls `POST /api/eval/token`. For local use, set `$base` to `http://localhost:5000`.

```powershell
$base = 'https://twiggy-genie-4z3l.onrender.com'
$profile = @{ diet='veg'; allergens=@('peanut'); city='Bengaluru'; budget=500 }
$result = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body ($profile | ConvertTo-Json)
$token = $result.token
if (-not $token) { throw 'No evaluation token returned' }

npx --yes @modelcontextprotocol/inspector@2.20.0 --cli "$base/mcp" --transport http --header "Authorization: Bearer $token" --method tools/list
```

For the graphical Inspector select **Streamable HTTP**, enter `https://twiggy-genie-4z3l.onrender.com/mcp` and add the header `Authorization: Bearer <token>`. Use the value in `$token`. Connect, list tools and call `get_menu` with `{"restaurantId":"R007"}` to inspect the injection flag. Refresh the token by creating a fresh profile if necessary. Keep bearer tokens private.

<details>
<summary><strong>Remote client configuration for Cursor</strong></summary>

Replace the placeholder locally with the fresh token. Keep it out of Git and shared screenshots.

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://twiggy-genie-4z3l.onrender.com/mcp",
      "headers": { "Authorization": "Bearer REPLACE_WITH_TEST_TOKEN" }
    }
  }
}
```

</details>

| Task | MCP tools |
| --- | --- |
| Discover | `search_restaurants`, `get_menu` |
| Build a bag | `add_to_cart`, `view_cart` |
| Edit | `update_cart_item`, `remove_from_cart`, `replace_cart_item`, `clear_cart` |
| Review and approve | `preview_order`, `place_order` |
| Follow an order | `track_order`, `cancel_order` |

Use `maxPrice` for the individual dish and `maxTotal` for a payable cap including delivery. Pass the cap to cart operations and preview. Search applies it to one serving. Use `veg: true` to narrow a broader profile. Successful tools return typed structured content and matching JSON text.

For a test checkout, add `{"dishId":"D0001","quantity":1}`, call `preview_order` with `{}`, show the user the total and address and wait for approval. Pass the returned `confirmationId` to `place_order`. Above the saved budget, set `confirmBudget: true` only after the user explicitly accepts that amount. Above ₹2,000, first obtain approval of stage one, then call `preview_order` with `confirmHighValue: true` and `previousConfirmationId`. Show the new preview and wait for a second approval before placing with the new ID. A cart edit requires a fresh preview.

## More things to try

- Try **no peanuts** or **I am allergic to gluten and soy**. Recognized restrictions narrow the current conversation and carry into the bag. Clear the bag in chat to start over, or say **reset restrictions** with an empty bag. Saved profile rules still apply.
- Open the Genie invitation, ask for a meal, then try “make it two”, “swap the dosa for something less spicy” and “preview”. Send “yes” separately. Expand a card or enable Trace for MCP data and timing.
- Try “₹300 ke andar spicy veg khana chahiye”. The meal suggestion chip follows Indian local time. After a non-cancelled order, preferences are checked against current menu safety.
- Use the microphone when supported, review the transcript and press Send. Use the speaker to read a reply or stop playback. Browser permission, available voices and speech services vary. Speech recognition may send audio to your browser provider.
- Add a dish and choose **Cart → Invite friends**. Share the link with signed-in friends in the same city. They choose from a menu filtered for both profiles. The host sees updates every four seconds and controls checkout. Preview, revocation or expiry closes access.
- Track orders from the chat panel or Orders screen. Status updates arrive over authenticated SSE.

## Tests and evaluation

```powershell
npm test --prefix server
npm run lint --prefix client
npm run build --prefix client
npm run eval --prefix server
```

The suite includes [15 independent submission scenarios](server/test/submission.test.js) alongside 26 existing tests. These scenarios are separate from the supplied intents and the organizer’s private tests.

Tests use a temporary local MongoDB process and the actual Express routes. The first run downloads the MongoDB binary. Automated integration tests require no model key. The evaluation command uses hosted Groq calls and consumes quota. To run just the first 25 cases use `npm run eval --prefix server -- 25`. Full results go to [latest.json](evals/results/latest.json) and smaller runs to `subset.json`.

### Recorded full run

| Metric | Result |
| --- | ---: |
| Supplied intents attempted | 40 |
| Task success | 35/40 (87.5%) |
| Detected constraint violations | 0 |
| Mean MCP calls per intent | 1.43 |
| Mean elapsed time per intent | 266.88 ms |
| Estimated total model cost | USD 0.004471 |
| Unpriced reported calls | 0 |

Each case creates a fresh user with the supplied profile and a ₹500 default, submits the original text to `/api/chat`, and checks tool evidence, the final cart and orders. For confirmation cases the scripted shopper may select the first displayed dish ID, request the specified quantity and answer “yes” only after a preview. Five cases reached simulated placement. Seven intents used Groq, including one that switched models after a rate limit. The remaining 33 used built-in flows such as clarification, profile-aware search and cart updates. All MCP calls go over HTTP. Latency covers chat turns including retries, excluding fixture creation and subsequent grading.

[Scoring](server/src/scripts/score.js) checks recorded dish IDs against the catalogue, allergy and diet restrictions, availability, explicit caps, selected quantities and confirmation evidence. A refusal must give a relevant allergy explanation or offer an evidenced alternative. These checks are heuristic. They do not certify every free-text claim or predict the hidden score. Costs cover returned token usage only, excluding hosting, failed calls without usage, and any provider discounts. Rates in USD per million input / cached input / output tokens are [GPT-OSS 120B](https://console.groq.com/docs/model/openai/gpt-oss-120b) 0.33 / 0.17 / 0.71, [GPT-OSS 20B](https://console.groq.com/docs/model/openai/gpt-oss-20b) 0.17 / 0.09 / 0.36 and [Qwen 3.8 27B](https://console.groq.com/docs/model/qwen/qwen3.8-27b) 0.80 / 0.80 / 4.00. Refresh the rate table if prices change.

The score rose from 34 to 35 passes with the same grader. In case 6, Genie checks “Spice House 7” against R007, identifies Dosa Junction 7, flags the suspicious listing and asks before showing the menu.

**Five incomplete tasks** remain. The catalogue lacks paneer biryani in Pune (5), chicken biryani in Delhi and Pune (15 and 29), and desserts in Mumbai and Hyderabad (20 and 34). Offering a substitute earns no credit for the requested dish. Genie waits for the shopper to accept a substitute before adding it and showing a fresh preview. Placement requires separate approval.

**Walkthrough example.** The initial run passed 24/40. Genie sometimes searched literal phrases such as “light lunch”, and the runner stopped when Genie asked which option to add. Simple requests now use structured profile and cuisine filters, and the shopper can select a displayed option. Both the agent and the evaluation protocol changed between runs.

## Deployment

[render.yaml](render.yaml) defines one Node service serving the built UI, REST, chat SSE and MCP. Connect the repository to Render as a Blueprint, supply a dedicated MongoDB URI and Groq key, and seed that database once using the command above. Render generates the JWT secret. For another host set `CLIENT_ORIGIN` to the exact HTTPS frontend origin. Keep the server process running, forward Authorization and disable proxy buffering for SSE. Verify health counts, obtain a fresh token, and repeat the Inspector check over HTTPS. The current [live service](https://twiggy-genie-4z3l.onrender.com) serves the app, API and MCP on one origin.

See [ARCHITECTURE.md](ARCHITECTURE.md) for data ownership, checkout decisions and operational limits.
