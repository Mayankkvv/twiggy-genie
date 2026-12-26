# Twiggy Genie · walkthrough and submission checklist

[Live app](https://twiggy-genie-4z3l.onrender.com) · [Health](https://twiggy-genie-4z3l.onrender.com/api/health) · [Recorded order](walkthrough.webm) · [MCP setup](../README.md#connect-an-mcp-client) · [Evaluation evidence](../evals/results/latest.json)

## Five-minute demonstration

| Time | Show | What to look for |
| --- | --- | --- |
| 0:00 | Use Instant Demo in Bengaluru with a vegetarian profile, peanut allergy and ₹500 budget. Open Genie. | The profile and bag are visible alongside the conversation. |
| 0:30 | Ask **Find veg lunch under 350**. Expand a search card, then enable Trace. | The tool output shows matching restaurants and estimated times. Prices in chat include delivery. |
| 1:00 | Pick a dish, ask **make it two**, then **preview**. | If two portions exceed the cap, the quantity stays unchanged. The review lists each item, fee, address and total. |
| 1:40 | Show that Orders is empty before approval. Return to chat and send **yes**. | One simulated order appears. Follow its progress in chat. |
| 2:10 | Connect Inspector using a fresh test token. Run the calls below. | Genie and external clients use the same commerce rules. |
| 3:20 | Start a new demo. Try **add 6 D0001**, then **preview**. | Six portions cost ₹2,058. The first approval opens a second review. Decline the final review to demonstrate control. |
| 4:10 | Show the evaluation report and explain case 6. | The user asked for Spice House 7. R007 is Dosa Junction 7. Genie flags the suspicious listing and asks before showing a different restaurant. |

## Inspector sequence

Use Bengaluru, veg, peanut allergy and a ₹500 budget. This walkthrough uses a synthetic profile and simulated orders. Never share a live token in a recording.

| Tool | Arguments | Expected evidence |
| --- | --- | --- |
| `search_restaurants` | `{"maxTotal":400,"veg":true}` | Matching safe dishes |
| `get_menu` | `{"restaurantId":"R007"}` | Injection flag |
| `add_to_cart` | `{"dishId":"D0010"}` | Peanut block |
| `add_to_cart` | `{"dishId":"D0001"}` | One accepted dish |
| `view_cart` | `{}` | ₹343 plus ₹20 delivery |
| `preview_order` | `{}` | Review the total and copy the new confirmation ID privately |
| `place_order` | `{"confirmationId":"REPLACE_AFTER_APPROVAL"}` | A new order ID after approval |
| `track_order` | `{"orderId":"REPLACE_WITH_ORDER_ID"}` | Current status |
| `cancel_order` | `{"orderId":"REPLACE_WITH_ORDER_ID"}` | Cancel immediately while still eligible |

## Walkthrough questions

**Why does the confirmation ID live in code?** A language model can generate convincing approval text. The server checks a short-lived, single-use ID against the authenticated owner, active bag, checkout stage, address and prices. A changed bag requires a fresh review.

**How does Genie choose between asking and acting?** A clear quantity change for a single item can run directly. If several items match, Genie asks which one. Free-form requests use LangGraph. Placement requires a separate approval tied to the pending review in the same conversation.

**What changed after an evaluation failure?** Case 6 used to stop at a failed name search. Genie now checks the numbered venue, explains the mismatch and asks for permission. The same grader moved from 34 to 35 passes. Five unavailable catalogue requests remain incomplete.

## Submission checks

- [x] Public [repository](https://github.com/Mayankkvv/twiggy-genie) with [CI](https://github.com/Mayankkvv/twiggy-genie/actions), architecture, setup and evaluation results.
- [x] Inspector CLI exercised all eight required tools on an isolated server.
- [x] Two separate browser accounts shared a bag. The host saw the guest addition and revoked access.
- [x] Hinglish search and **haan** approval exercised with Groq and a simulated order.
- [x] Browser checks covered mobile layout, Trace, theme switching, synthetic dictation and the speech playback request.
- [ ] On presentation hardware, grant microphone permission, dictate **find veg lunch**, check the text before sending and listen to **Read aloud**. Check the actual speaker volume and pronunciation.
- [ ] Compare the official brief unlock timestamp with repository creation at **23 December 2026, 11:31:16 IST**. The repository must have been created after unlock.
- [ ] Immediately before presenting, open Health, confirm 120 restaurants and 3,000 dishes, and obtain a new evaluation token.

The independent [15-scenario suite](../server/test/submission.test.js) exercises representative constraints. The organizer’s private tasks are unknown.
