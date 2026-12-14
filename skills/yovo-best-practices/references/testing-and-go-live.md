# Testing and going live

Sandbox is the same `/v1`, same objects, same events — only the keys (`pk_test_` / `sk_test_`) and the host (`https://pay-sandbox.yovo.de/v1`) differ. Build everything against sandbox first. Live is `https://pay.yovo.de/v1`.

## 1. Local webhook verification (no tunnel required)

Before setting up a tunnel or dashboard endpoint, test your local handler directly with `yovo-webhooks/scripts/send-test-event.mjs` (Node 18+, zero dependencies):

```bash
node skills/yovo-webhooks/scripts/send-test-event.mjs --url http://localhost:3000/webhooks/yovo --repeat 2
node skills/yovo-webhooks/scripts/send-test-event.mjs --url http://localhost:3000/webhooks/yovo --tamper
node skills/yovo-webhooks/scripts/send-test-event.mjs --url http://localhost:3000/webhooks/yovo --stale
```

Confirm: valid delivery returns `2xx` fast, `--repeat 2` fulfills only once, and `--tamper` / `--stale` return `400`.

## 2. Real sandbox webhook delivery

yovo must reach your webhook URL over HTTPS. For local development, tunnel to your machine:

```bash
ngrok http 3000 # or: cloudflared tunnel --url http://localhost:3000
```

Register `https://<tunnel-host>/webhooks/yovo` (dashboard **Developer Tools → Webhooks**, or `POST /webhook_endpoints` — see `yovo-webhooks`), store the returned `whsec_…` as `YOVO_WEBHOOK_SECRET`, then send a ping:

```http
POST https://pay-sandbox.yovo.de/v1/webhook_endpoints/{endpoint_id}/test
X-Publishable-Key: pk_test_…
X-Secret-Key: sk_test_…
```

Your handler should receive a signed `test.ping` event, verify it, and return `2xx`. Delivery status shows in Developer Tools → Webhooks.

## Test plan (run all of these before go-live)

| # | Scenario | How | Expected |
| --- | --- | --- | --- |
| 1 | Happy path card payment | Create session, pay on the page with a **test card** (e.g. `4111 1111 4555 1142`, expiry `03/2030`, CVC `737`) | `checkout.session.completed` then `payment.paid`; order fulfilled exactly once |
| 2 | Success page before webhook | Load the success/return URL, block/delay webhooks | Page says "confirming…"; **no** access granted |
| 3 | Duplicate webhook | `send-test-event.mjs --repeat 2` or `POST /events/{evt_id}/resend` for a processed event | Handler returns `2xx`; no second grant/email |
| 4 | Bad signature / stale timestamp | `send-test-event.mjs --tamper` and `--stale` | Handler returns `400`; nothing processed |
| 5 | Idempotent create | Repeat `POST /checkout/sessions` with same key + body | Same `cs_…` returned |
| 6 | Idempotency misuse | Same key, different body | `409 idempotency_conflict` (proves your keys are per-operation) |
| 7 | Declined payment | Pay with any test card and cardholder name `DECLINED` (see Test cards docs) | `payment.failed`; order marked failed, retry possible with a new session |
| 8 | Expired / abandoned session | `POST /checkout/sessions/{id}/expire` | `checkout.session.expired`; reserved stock released |
| 9 | Unknown event type | `POST /webhook_endpoints/{id}/test` (`test.ping`) | Ignored with `2xx` |
| 10 | Refund (if used) | `POST /payments/{id}/refund` with `Idempotency-Key` | `refund.created` → `refund.updated` (`succeeded`); access adjusted |
| 11 | Subscription (if used) | Subscription session, then wait for / trigger a renewal | `payment.paid` for period 1, `invoice.paid` for renewals |
| 12 | Failed renewal (if used) | Detach card or use a declining card on renewal | `invoice.payment_failed` → dunning UI; `invoice.uncollectible` → revoke |

Full sandbox card numbers, 3-D Secure cards, and refusal triggers: https://docs.yovo.de/payments/test-cards. Never type real card numbers into sandbox.

If you hit `401`, you mixed test and live keys or used the wrong base URL. If you hit `404` on an id, you are probably on the other environment.

## Go-live checklist

Run the `yovo-audit` skill over your integration before switching to live keys, then verify:

1. **Keys:** live `pk_live_` / `sk_live_` in the production secret manager only (SDKs and `@yovopayments/checkout` follow the key to the live host).
2. **Webhook endpoint:** create a **separate live endpoint** (live and sandbox are separate environments; a sandbox endpoint does not receive live events). Store its own live `whsec_…`.
3. **Enabled events:** at minimum `payment.paid`, `payment.processing`, `payment.failed`; plus `invoice.*` and `subscription.*` for subscriptions; `refund.*` / `payment.refund*` and `payment.dispute.*` if you refund or need dispute alerts.
4. **HTTPS URLs:** `success_url`, `return_url`, `cancel_url`, portal `return_url`, webhook URL are all absolute `https://` on your production domain.
5. **Embedded checkout:** your production `https://` origin is added to the live API key's **Allowed origins** and matches `return_url`'s origin; CSP allows the yovo loader, pay host, checkoutshopper hosts, and wallets; and for **Apple Pay**, yovo's domain association file (`https://pay.yovo.de/.well-known/apple-developer-merchantid-domain-association` — not a file from another PSP) is hosted at `/.well-known/apple-developer-merchantid-domain-association` (`200`, `text/plain`, no redirects/auth/SPA fallback) on every checkout domain/subdomain before registering the origin (see `yovo-checkout` → `embedded.md`).
6. **Idempotency keys** derive from durable ids; no random per-attempt keys remain.
7. **Logging:** `Request-Id` logged on every error; no keys, `client_secret`, or `whsec_` in logs.
8. **Reconciliation:** a daily job (or on-demand) that lists `GET /events?created[gte]=…` or `GET /payments?created[gte]=…` and repairs anything your webhook missed.
9. **Small live transaction:** make one real low-value purchase, confirm `payment.paid` fulfillment, then refund it.
