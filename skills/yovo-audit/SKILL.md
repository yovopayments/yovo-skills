---
name: yovo-audit
description: >-
  Read-only security and correctness review of an existing yovo Payments API
  integration. Checks for leaked keys, unverified webhooks, fulfillment bugs,
  missing idempotency keys, wrong checkout URL fields, subscription access bugs,
  and invented endpoints, reporting findings with file:line by severity. Use
  when: "audit my yovo integration", "review yovo code", "check yovo before go
  live", "check my yovo webhook handler", "security review yovo". NOT for:
  building a new integration from scratch (use yovo-implementation-planner and
  yovo-best-practices) or auditing unrelated payment providers (Stripe, Whop,
  Paddle).
license: MIT
metadata:
  author: yovo
  version: "1.2.1"
  api-version: "2026-11-19"
---

# yovo integration audit

Review an existing codebase's yovo integration and report concrete bugs and security risks. **Read-only by default:** inspect files and report findings with `file:line` before editing anything; only apply fixes after the user asks.

## Step 1 - Map the integration

Search the repository before reviewing:

- Dependencies and SDKs: `@yovopayments/node`, `@yovopayments/checkout`, `yovo` (Python), `github.com/yovopayments/yovo-go`, or raw HTTP calls to `pay-sandbox.yovo.de` / `pay.yovo.de`.
- Environment variables and secrets: `YOVO_`, `sk_test_`, `sk_live_`, `pk_test_`, `pk_live_`, `whsec_`. Check whether any `.env` file with values is tracked in git.
- Routes and handlers: checkout creation, return/success pages, webhook endpoints (`Yovo-Signature`, `webhooks/yovo`), billing portal routes, refund routes, and database schema/migrations for orders, subscriptions, and processed events.

Only audit areas the codebase actually implements. Do not invent findings you cannot tie to a specific `file:line`.

## Step 2 - Audit checklist

### Secrets & environment (critical)

- `sk_test_` / `sk_live_` or `whsec_` present in client code (`"use client"`, browser bundles, mobile apps), public env vars (`NEXT_PUBLIC_`, `VITE_`, `REACT_APP_`, `EXPO_PUBLIC_`), logs, or hardcoded in source/git.
- `client_secret` logged, cached across sessions, or placed in shareable URLs.
- Missing `X-Publishable-Key` on `/v1` calls (both `X-Publishable-Key` and `X-Secret-Key` are required on every call).
- Hardcoded sandbox or live URL instead of deriving host from the key prefix (`sk_test_` vs `sk_live_`), or mixing test keys with live URLs.

### Webhooks & fulfillment (critical / high)

- Webhook handler parses JSON before verifying `Yovo-Signature` (e.g. `req.json()`, global `express.json()` before the webhook route), or skips signature verification entirely.
- Signature comparison is not constant-time, ignores replay timestamp tolerance (`|now - t| > 300`), strips `whsec_`, or checks only one `v1` instead of any `v1`.
- Fulfillment happens on `success_url` / `return_url` load, embedded `complete` browser event, `checkout.session.completed`, `subscription.created` / `status: "active"`, or `POST /invoices/{id}/pay` response instead of `payment.paid` / `invoice.paid`.
- Missing durable deduplication on `event.id` (`evt_…`) with a unique constraint (in-memory `Set` does not survive restarts or multiple instances).
- Handler returns `4xx`/`5xx` for unknown `event.type` or business-state mismatches instead of `2xx`, or runs slow work synchronously instead of queuing/returning `2xx` quickly.
- Webhook route sits behind auth middleware, CSRF protection, or locale redirects.
- Reading `snake_case` fields from webhook `data` (webhooks use `camelCase`: `checkoutSessionId`, `customerId`, `subscriptionId`, `createdAt`) or assuming `data.object` wrapper exists.
- Assuming `invoice.*` webhooks carry `metadata` or `customerId` (they only carry `subscriptionId`; `sub_…` must be stored on the account).

### Checkout & money (high)

- Amounts sent as floats or major units (e.g. `49.00`) instead of integer minor units (`4900`).
- Recomputing totals/discounts instead of trusting `amount_total` from the session/payment.
- Using `return_url` on `ui_mode: "hosted"` or `success_url` on `ui_mode: "embedded"` (API rejects with `400`).
- Missing `Idempotency-Key` on money-moving creates (`POST /checkout/sessions`, `POST /payments/{id}/refund`, `POST /subscriptions`, `POST /customers`, `POST /invoices/{id}/pay`), or generating a fresh random UUID per retry attempt instead of deriving from a durable record ID.
- Passing both `promotion_code` and `allow_promotion_codes: true` on the same session.
- Calling internal `/pay/...` routes directly, or reusing an expired/completed `client_secret`.
- Embedded checkout page hosted on a different origin than `return_url`, origin missing from the API key's **Allowed origins**, missing required CSP directives (including `https://applepay.cdn-apple.com` / `https://pay.google.com` for wallets), or missing/wrong-provider `/.well-known/apple-developer-merchantid-domain-association` file when Apple Pay is enabled on embedded checkout.

### Subscriptions & billing (high / medium)

- Granting access solely on `subscription_status === "active"` instead of tracking `paid_through > now()` moved forward only on `payment.paid` / `invoice.paid`.
- Assuming `PATCH /subscriptions/{id}` auto-refunds on downgrade or uses status `trialing` (status is `trial`; unused time → queued lines / `credit_balance`, not PSP refunds — use `product` or amount/interval + `proration_behavior` and `POST …/preview`).
- Assuming plan changes only credit unused time or always defer to the next invoice (upgrades also charge remaining/full new time; `always_invoice` / cadence reset can bill now).
- Assuming `PATCH /subscriptions/{id}` merges `metadata` (it replaces; customer `PATCH` merges).
- Minting billing portal links ahead of time or without verifying the signed-in user owns that `cus_…`.
- Calling non-existent endpoints (`POST /payments`, `PATCH /products/{id}`, `POST /payment_methods`) — cross-check `yovo-best-practices` → `references/coverage-limits.md`.

### Operational readiness (medium / low)

- Missing `Yovo-Version` header on raw HTTP calls or not logging `Request-Id` on errors.
- Retrying `4xx` errors unchanged (except `409 idempotency_in_progress` and `429` respecting `retry_after`).
- Missing periodic reconciliation job (`GET /events` or `GET /payments`) for missed webhooks.
- `@yovopayments/node` deep camelCase metadata mismatch when non-Node services read the same `metadata` keys.

## Step 3 - Report format

Start with one sentence stating what was reviewed (files, stack, SDK vs raw HTTP, target environment if visible). Then list findings grouped by severity:

| Severity | Location | Problem | Fix | Skill |
| --- | --- | --- | --- | --- |

- **critical**: leaked secret, unverified webhook, or granting access without proof of payment.
- **high**: double fulfillment/charges, wrong amounts, broken signature check, rejected API fields, or missing idempotency keys.
- **medium**: fragile dedupe, missing reconciliation, wrong retry behavior, or metadata mismatch.
- **low**: missing `Yovo-Version`, missing `Request-Id` logging, or cleanup.

End by listing:
1. Which areas were **not** checked (e.g. runtime webhook delivery, live dashboard config, or code outside this repo).
2. What checks ran (if any) and what remains unverified.
3. Ask the user which findings they want fixed before editing files.

## Rules

- **Do not loop:** if a check or command fails twice, stop and report the blocker clearly.
- **Cross-check before flagging:** if unsure whether an endpoint or field exists, check `yovo-best-practices` → `references/coverage-limits.md` or `https://docs.yovo.de/payments/api`.
