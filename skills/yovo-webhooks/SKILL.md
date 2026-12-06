---
name: yovo-webhooks
description: >-
  Builds, tests, and debugs yovo webhook receivers: Yovo-Signature HMAC
  verification on the raw body (Express, Next.js, Fastify, Hono, Flask,
  FastAPI, Django, Go, PHP), the full event catalog and camelCase payload
  shapes, idempotent fulfillment on payment.paid and invoice.paid, local signed
  test delivery (scripts/send-test-event.mjs), webhook endpoint management via
  API, and replay/backfill with the Events API. Use when: writing a yovo
  webhook handler, fulfilling orders or granting access after payment, fixing
  signature mismatch errors, testing webhooks locally, handling duplicate or
  missing events, or registering webhook endpoints. NOT for: creating checkout
  sessions (yovo-checkout), subscription/portal management (yovo-billing), or
  non-yovo webhooks (Stripe, Whop).
license: MIT
metadata:
  author: yovo
  version: "1.2.0"
  api-version: "2026-11-19"
---

# yovo webhooks

Money is asynchronous. A redirect or a browser event says the shopper finished a page; only a webhook says money moved. Every yovo integration needs one webhook endpoint that verifies signatures, deduplicates, and drives fulfillment.

Before writing code, inspect the project for its server framework, ORM/DB, existing webhook routes, and whether `@yovopayments/node`, `yovo`, or `yovo-go` is installed. Keys and general rules live in `yovo-best-practices`.

## The handler contract

Implement exactly this sequence. Each step has a reason; skipping one causes a known production bug.

```text
POST /webhooks/yovo
  1. Read the RAW body bytes (signature is over raw bytes; parsed JSON will not match)
  2. Verify Yovo-Signature (invalid → 400, stop)
  3. Parse JSON → { id, type, createdAt, data }
  4. Insert event.id into processed_events with a UNIQUE constraint
     already there → return 200, stop (at-least-once delivery sends duplicates)
  5. switch (event.type) → call idempotent domain functions
     unknown type → do nothing (new types ship without notice)
  6. Return 200 fast (< ~10s). Heavy work (emails, provisioning) → background job
     business-state surprises are NOT errors → still 200
     only return 5xx if YOUR infrastructure failed (DB down) so yovo retries
```

## Events that grant and revoke

| Event | Meaning | Do |
| --- | --- | --- |
| `payment.paid` | Funds are final for a checkout payment | **Fulfill** the order / first subscription period |
| `invoice.paid` | A subscription invoice was paid | **Extend access** for the period (renewals; also first period of API-created subscriptions) |
| `payment.processing` | Delayed method in flight (bank transfer) | Mark "awaiting payment"; do not fulfill |
| `payment.failed` | Attempt failed | Mark failed; let the shopper retry with a new session |
| `invoice.payment_failed` | Renewal charge failed; yovo retries | Dunning email, "update card" prompt; keep access (grace) |
| `invoice.uncollectible` | Retries exhausted | **Revoke** access |
| `subscription.canceled` | Subscription ended | **Revoke** at the right moment (see `yovo-billing`) |
| `subscription.trial_will_end` | Trial ends within 3 days | Dunning / add-card reminder only |
| `customer.deleted` | Customer removed via API | Drop local `cus_…` mapping |
| `payment.refunded` / `refund.updated` | Money returned | Adjust/revoke per your policy |
| `payment.dispute.created` | Chargeback opened | Flag order, notify ops; consider suspending |

Never grant on `checkout.session.completed` (UI finished, money may not have), `subscription.created`/`subscription.updated` with `status: active` (scheduled, not paid), or a refund event.

Full catalog with payload fields: `references/event-catalog.md`.

## Payload shape (camelCase)

```json
{
  "id": "evt_…",
  "type": "payment.paid",
  "createdAt": 1710000500,
  "data": {
    "id": "pay_…",
    "status": "paid",
    "amount": 4900,
    "currency": "eur",
    "checkoutSessionId": "cs_…",
    "customerId": "cus_…",
    "paymentAccountReference": null,
    "metadata": { "order_id": "order_123" }
  }
}
```

`data` is the object itself (no `data.object` wrapper). Webhook payloads are **camelCase** even though REST responses are `snake_case`. `metadata` is exactly what you set on the session.

## Mapping events to your records

| Event family | Find your record via |
| --- | --- |
| `payment.*` | `data.metadata.<your key>` (echoed from the session), fallback `data.checkoutSessionId` you stored at create |
| `checkout.session.*` | `data.metadata`, or `data.id` (`cs_…`) you stored at create |
| `invoice.*` | `data.subscriptionId` (`sub_…`) → your stored mapping. **Invoice payloads have no metadata and no customer.** |
| `subscription.*` | `data.id` (`sub_…`), `data.customerId`, or `data.metadata` (if you set metadata on the subscription) |
| `refund.*` | `data.paymentId` (`pay_…`) |
| `payment.dispute.*` | `data.payment` (`pay_…`) |
| `customer.*`, `payment_method.*` | `cus_…` (`data.id` / `data.customer`) |

So you **must** persist yovo ids as you learn them: `cs_…` when you create a session, `pay_…` on `payment.paid`, `sub_…` for subscription accounts. Patterns and race handling: `references/fulfillment.md`.

## Verify locally before tunneling

Run `scripts/send-test-event.mjs` (Node 18+, zero dependencies) against your local dev server — no tunnel or dashboard required:

```bash
node scripts/send-test-event.mjs --url http://localhost:3000/webhooks/yovo --repeat 2
node scripts/send-test-event.mjs --url http://localhost:3000/webhooks/yovo --tamper
node scripts/send-test-event.mjs --url http://localhost:3000/webhooks/yovo --stale
```

It reads `YOVO_WEBHOOK_SECRET` (or `--secret`), signs with `Yovo-Signature: t=<unix>,v1=<hex>`, and verifies `2xx` acceptance, duplicate delivery (`--repeat 2`), bad signature rejection (`--tamper`), and replay-window rejection (`--stale`). Use `--type <event>` or `--list-types` to exercise other events. Then confirm end-to-end with a sandbox tunnel + `POST /webhook_endpoints/{id}/test`.

## References & scripts

| File | Read / run when |
| --- | --- |
| `references/verify.md` | Writing the endpoint: signature algorithm + framework-specific raw-body code (Node, Python, Go, PHP) |
| `references/event-catalog.md` | Deciding which events to subscribe to and what each `data` contains |
| `references/fulfillment.md` | Designing tables, idempotent grant/revoke, ordering and race conditions, reconciliation |
| `references/endpoints-and-events-api.md` | Registering endpoints from code, secrets/rotation, test pings, replaying and backfilling events |
| `scripts/send-test-event.mjs` | Sending signed, tampered, stale, or repeated test events to a local webhook handler |

Missing a sibling skill locally? Fetch from `https://raw.githubusercontent.com/yovopayments/yovo-skills/main/skills/<skill>/<path>` or check `https://docs.yovo.de/payments/webhooks`.

## Debugging checklist

If signature verification or delivery fails twice, stop retrying blindly — inspect the raw body bytes, header string, and secret environment first.

| Symptom | Likely cause |
| --- | --- |
| Signature never matches | Body parsed before verification (Express `express.json()` globally, Next.js `req.json()`), wrong secret (sandbox vs live, or old secret after rotation), comparing against the whole header instead of `v1` |
| "Timestamp outside tolerance" | Server clock skew, or replaying a captured request older than 5 minutes in a test |
| Same order fulfilled twice | No unique constraint on `evt_…`, or grant function not idempotent, or success page also grants |
| Events never arrive | Endpoint not `https`, wrong environment (sandbox endpoint for live keys), event type not in `enabled_events`, firewall/auth middleware blocking yovo's POST, handler behind login/CSRF |
| Retries pile up | Handler returns 4xx/5xx for business reasons, or takes too long — return 200 and queue work |
| Renewal can't find the account | `sub_…` was never stored; see `references/fulfillment.md` |

## Finish

Report what changed, which environment it targets (`sandbox` or `live`), which checks ran (`send-test-event.mjs`, unit tests, `test.ping`), and what remains unverified (for example, live tunnel/sandbox delivery).
