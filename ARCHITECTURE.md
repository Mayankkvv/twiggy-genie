# Twiggy Genie architecture

```mermaid
flowchart LR
  Web[React storefront] -->|REST| API[Commerce routes]
  Web -->|Chat SSE| Agent[Genie controller and LangGraph]
  Agent -->|Tool selection| Groq[Groq]
  Agent -->|Bearer over HTTP| MCP[MCP SDK at /mcp]
  External[Inspector or MCP client] -->|Bearer over HTTP| MCP
  API --> Services[Commerce services and guardrails]
  MCP --> Services
  Services --> DB[(MongoDB)]
  Services -->|Order status SSE| Web
```

## Ownership and transport

Express mounts the routes in [app.js](server/src/app.js). The production entry point connects MongoDB before listening. Tests and evaluations import the same app, bind a loopback port, and load the shipped catalogue into a disposable database. The isolated harness overrides its signing secret and internal MCP endpoint.

Sign-up stores a bcrypt password hash. Bearer middleware loads the user from the signed token on each request. Profiles supply diet, allergens, default budget, saved location and address. The eval endpoint creates a new account with a locked password and its own bearer. Cart ownership is unique per user. Order, memory, audit, conversation and checkout lookups use authenticated ownership. Restaurant and dish IDs are stable dataset keys.

The stateless SDK transport handles each authenticated MCP request separately. The server advertises input and output schemas. Success responses include structured content and JSON text. Tool errors include an error code and explanation. Genie forwards the same user token through the official SDK client. It traces arguments, elapsed time and results without exposing the bearer.

## Ask, search or act

1. Resolve a standalone approval against a pending server-side preview in the same conversation. A new turn consumes the old prompt. Chat history is only context.
2. Ask one question if a simple request lacks a target. Unambiguous edits and simple searches use the same MCP tools directly. Multiple matching cart lines require clarification.
3. Free-form requests go to LangGraph with the profile, recent conversation and revalidated preferences. A bounded tool loop can query menus, edit a cart or obtain a first preview. The model cannot call placement or advance a high-value confirmation. Successful preview ends the loop and the server formats the review.
4. The browser receives tool start/end events, model reply deltas and a final authoritative message. A new model attempt resets provisional text. Deterministic replies may arrive as a single final event. The chat cart refreshes after mutations.
5. Memory ranks dishes from the latest 20 non-cancelled orders and checks current diet, allergens and open status. A previous order never authorizes a repeat purchase.

## Commerce and checkout

Genie extracts explicit temporary restrictions from the current message in [restrictions.js](server/src/services/restrictions.js). It combines supported diets by taking the stricter diet and combines allergens by union. The internal MCP client sends only these extra labels in `X-Twiggy-Exclusions`. The server recognizes a fixed vocabulary and always starts from the authenticated profile. The header is optional for external clients. It cannot remove a saved rule or grant access to another account.

The conversation keeps these exclusions for up to 24 hours of inactivity. New restrictions invalidate an existing bag preview. Once attached to a bag they apply across sessions, group contributions, menu requests, edits and checkout until the bag is emptied. The saved profile is unchanged. Clearing the bag in chat also resets the conversation rules. With an empty bag, **reset restrictions** clears them directly. A new chat starts fresh unless the shared bag already has rules.

Parsing covers common English and Hinglish expressions for the catalogue’s seven allergens. Unsupported ingredients, cross-contact and arbitrary paraphrases cannot be verified from the dataset. A vegan request narrows the search to vegetarian food without recorded dairy or egg, which cannot certify vegan ingredients.

ETA adds dish preparation time to estimated travel. Travel uses great-circle distance adjusted by 1.2 for roads, a 25 km/h speed, two minutes for handoff and a three-minute minimum. The cart uses the longest preparation time. Delivery costs ₹20 below ₹500 and is free otherwise.

The services check open status, diet and allergens before adding dishes and repeat validation against live catalogue data for checkout. Restaurant descriptions pass through a directive filter and remain untrusted data. The filter logs suspicious text. Genie removes even unflagged restaurant descriptions from model input while preserving the MCP trace. Pattern matching cannot recognize every possible injection. Server checks enforce commerce restrictions even when a tool request comes from an external client.

Menu and dish suggestions belong to one user and conversation. They expire after five minutes and are consumed on the next turn. Accepting one can show a menu or add a dish for review. Only a valid checkout confirmation can authorize placement.

**Why the confirmation ID lives in code.** A model or replayed browser history can assert that someone approved a purchase. Neither is evidence of a valid checkout. The server issues a random, expiring, single-use ID tied to user, cart hash, saved address, budget, prices and approval stage. Only the active cart preview can be placed. Changes invalidate it. Checkout enforces the tighter explicit total cap including delivery. An over-budget default requires explicit approval. Above ₹2,000 the second preview must descend from an active first preview for the same snapshot.

The service atomically claims the confirmation and conditionally updates the matching cart before creating an order. Cleanup checks the cart timestamp to protect later edits. These writes span multiple documents. A process crash between writes may require reconciliation. A production payment integration would need durable idempotency and recovery. External MCP clients must present previews and collect genuine consent themselves. The endpoint validates protocol state but cannot observe a human using another client.

**Sharing.** The owner creates a random 30-minute invitation. Only a digest and expiry are stored. The link carries the capability in the fragment and the signed-in guest sends it in a POST body. Only same-city guests can request the intersection of both menus. Each addition rechecks the invitation, item, host restrictions, total cap and cart version. The guest cannot access the host's address, approval or order. Creating a link invalidates an earlier preview. Preview closes sharing. Anyone with a valid link and a compatible account can contribute until revocation.

**Tracking.** The simulator derives PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED from elapsed time and records intervening history. Cancellation is terminal. Authenticated order SSE checks ownership before subscribing and sends updates every two seconds when state or countdown changes. The browser aborts subscriptions when the panel closes.

## Operational boundaries

Use HTTPS, protect signing and model credentials, restrict CORS, and apply suitable rate limits to public token creation, chat and invite requests on the hosting edge. The evaluation token endpoint is intentionally public for the challenge. Treat the app as a simulated ordering environment. Keep real payment and delivery systems disconnected. The included CI workflow runs isolated tests, lint and the frontend build without external model credentials.
