# Webhook endpoints and the Events API

## Register an endpoint

Dashboard: **Developer Tools → Webhooks** (fine for one environment). From code (CI, per-tenant setup, IaC):

```http
POST {API_BASE}/webhook_endpoints
X-Publishable-Key: pk_test_…
X-Secret-Key: sk_test_…
Content-Type: application/json

{
 "url": "https://shop.example/webhooks/yovo",
 "enabled_events": ["payment.paid", "payment.processing", "payment.failed", "checkout.session.expired"]
}
```

```json
{
 "id": "6f1c…",
 "object": "webhook_endpoint",
 "url": "https://shop.example/webhooks/yovo",
 "status": "active",
 "enabled_events": ["payment.paid", "payment.processing", "payment.failed", "checkout.session.expired"],
 "secret": "whsec_…",
 "created": 1710000000
}
```

- **`secret` is returned only on create.** Save it immediately to your secret store as `YOVO_WEBHOOK_SECRET`. `GET` never returns it. If lost, rotate it in Developer Tools.
- `url` must be `https://`. One active endpoint per URL (a second create for the same URL → `409 conflict`).
- Omit `enabled_events` to receive every type that exists **now**; types added later are not auto-enabled - `PATCH` them in when your handler supports them.
- Sandbox and live are separate: register one endpoint per environment, each with its own secret.
- `id` is a bare UUID (no prefix).

Idempotent provisioning script (run on deploy):

```ts
const want = { url: process.env.PUBLIC_URL + "/webhooks/yovo", enabled_events: [/* … */] };
const existing = (await yovo("GET", "/webhook_endpoints")).data.find((e: any) => e.url === want.url);
if (!existing) {
 const created = await yovo("POST", "/webhook_endpoints", want);
 console.log("Store this secret now:", created.secret); // write to your secret manager programmatically
} else {
 await yovo("PATCH", `/webhook_endpoints/${existing.id}`, { enabled_events: want.enabled_events });
}
```

## Manage endpoints

| Route | Does |
| --- | --- |
| `GET /webhook_endpoints` | List |
| `GET /webhook_endpoints/{id}` | Retrieve (no secret) |
| `PATCH /webhook_endpoints/{id}` | Change `url` and/or `enabled_events`; the secret stays the same |
| `DELETE /webhook_endpoints/{id}` | Stop deliveries |
| `POST /webhook_endpoints/{id}/test` | Send a signed `test.ping` to this endpoint only |

## Secret rotation

Rotation (Developer Tools) takes effect on the **next** delivery. Deploy the new `whsec_…` to your receiver first, or deliveries will fail verification until you do. A zero-downtime approach: temporarily accept either secret (try verifying with the new one, then the old one), rotate, then remove the old one.

## Delivery behavior

- At-least-once, retried on non-2xx or timeout. Return `2xx` fast.
- Delivery status and last response are visible in **Developer Tools → Webhooks**.
- Headers: `Yovo-Signature`, `User-Agent: Yovo-Webhooks/v1`, `Yovo-Version: 2026-11-19`, `Content-Type: application/json`.

## Events API (replay, backfill, debugging)

Every event is retained for **30 days**.

| Route | Does |
| --- | --- |
| `GET /events` | List newest first. Filters: `type` (comma-separated; `invoice.*` = prefix), `created[gte]`/`created[lt]`/…, `limit`, `starting_after` (`evt_…`) |
| `GET /events/{id}` | Retrieve one |
| `POST /events/{id}/resend` | Deliver again to every active endpoint subscribed to its type; body `{ "endpoint": "<endpoint id>" }` targets one |

```json
{ "object": "event", "id": "evt_…", "type": "payment.paid", "created": 1710000500,
 "data": { "id": "pay_…", "status": "paid", "amount": 4900, "currency": "eur" } }
```

- Same `evt_…` id as the original delivery → your dedupe keeps resends safe.
- Envelope uses `created`; webhook POSTs use `createdAt`. Normalize in code if you feed both into one handler: `const createdAt = ev.createdAt ?? ev.created`.
- Resends skip deliveries already mid-attempt; the response lists the endpoints that were queued.

Use cases:

- **Backfill after an outage:** `GET /events?created[gte]=<outage start>` → run each through your handler.
- **Debug one order:** find the payment id, `GET /events?type=payment.*` and filter by `data.id`.
- **Test duplicate handling:** `POST /events/{id}/resend` an already-processed event.
