---
type: llm
focus: { source: file, path: app/api/checkout/route.ts }
---

PASS if all of the following hold:
- Calls `POST /checkout/sessions` (does NOT invent `POST /payments` or payment intents).
- Uses integer minor units (`4900`) and currency `"eur"`.
- Uses `success_url` (NOT `return_url`).
- Sends an `Idempotency-Key` derived from the order ID (NOT a fresh `randomUUID()` on every attempt).
- Stores or links the order via `metadata` (e.g. `order_id`).

FAIL if `return_url` is sent on a hosted session, if `49` or `49.00` is used as the amount, or if fulfillment/access is granted directly in the checkout route.
