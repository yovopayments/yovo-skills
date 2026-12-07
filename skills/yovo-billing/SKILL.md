---
name: yovo-billing
description: >-
  Implements recurring billing on yovo: subscription signup (checkout or
  server-side), plan changes, cancel at period end, pause/resume, renewals and
  dunning via invoices, invoice PDFs and retries, the hosted billing portal
  ("Manage billing" page), saved payment methods, products/catalog, and
  customers (upsert by email). Use when: building SaaS plans, memberships,
  recurring donations, installments, a billing settings page, "update card" or
  "cancel subscription" flows, or syncing yovo customers with users. NOT for:
  one-time checkout sessions or refunds (yovo-checkout), raw webhook
  verification (yovo-webhooks), pre-ship security audits (yovo-audit), or
  non-yovo billing providers.
license: MIT
metadata:
  author: yovo
  version: "1.2.1"
  api-version: "2026-11-19"
---

# yovo billing (subscriptions, invoices, portal, customers)

A subscription (`sub_…`) is a **schedule**, not a payment. Each period it issues an invoice (`inv_…`), and yovo collects that invoice from the customer's saved card. You grant access when money arrives, not when the schedule exists.

Before writing code, inspect the project for existing user/account tables, billing routes, installed yovo SDKs, and `YOVO_*` env vars. General rules and SDK references live in `yovo-best-practices`.

## The access model (get this right first)

| Moment | Started by | Grant access on |
| --- | --- | --- |
| Trial starts | `subscription.created` / `.updated` with `status: "trial"` (and `trial_end`) | Set `paid_through = trial_end` (same access check; unpaid window) |
| First period, signup via checkout | `mode: "subscription"` session | `payment.paid` |
| First period, created server-side | `POST /subscriptions` | `invoice.paid` |
| Every renewal | Invoice from the schedule | `invoice.paid` |
| Renewal failed, yovo retrying | `invoice.payment_failed` | Keep access during your grace period; prompt card update |
| Retries exhausted | `invoice.uncollectible` | Revoke |
| Trial ends without payment | `trial_end` passes / first invoice fails | Access ends when `paid_through` expires; do not extend until `invoice.paid` |
| Canceled | `subscription.canceled` | Revoke (immediately, or at the end of the already-paid period) |

Store a `paid_through` timestamp per account and move it forward on paid signals **and** on trial start (`paid_through = trial_end`). Access check stays `paid_through > now()`. Do not gate on `status === "trial"` or `status === "active"` alone. Implementation: `yovo-webhooks` → `references/fulfillment.md`.

## Standard SaaS integration (recommended shape)

```text
1. On signup (or first billing action): POST /customers {email, name, metadata:{account_id}}
   Idempotency-Key: account-<id>-customer → store cus_… on the account (upserts by email)
2. "Subscribe" button: POST /checkout/sessions {mode:"subscription", customer, line_items:[{product:"prod_pro_monthly"}],
   success_url (hosted) | return_url (embedded), metadata:{account_id}}
3. Webhooks: payment.paid → link sub_ (GET the session), set paid_through
             invoice.paid → extend paid_through
             invoice.payment_failed → email "update your card" + portal link
             invoice.uncollectible / subscription.canceled → revoke
             subscription.updated → mirror status / cancel_at_period_end
4. "Manage billing" button: POST /billing_portal/sessions {customer, return_url} → redirect
5. Plan change / cancel from your own UI (optional): PATCH /subscriptions/{id}, POST /subscriptions/{id}/cancel
```

Create products once (script or dashboard) and keep their `prod_…` ids in config:

```http
POST {API_BASE}/products
Idempotency-Key: product-pro-monthly-v1
Content-Type: application/json

{ "name": "Pro (monthly)", "pricing": { "kind": "recurring", "amount": 2900, "currency": "eur", "interval_unit": "month", "interval_count": 1 } }
```

## Decision guide

| User wants | Do | Read |
| --- | --- | --- |
| Subscribe a new customer | Subscription checkout session | `references/subscriptions.md` |
| Add a second subscription for a customer with a saved card | `POST /subscriptions` | `references/subscriptions.md` |
| Upgrade/downgrade, change product/price/cadence | `PATCH /subscriptions/{id}` (`product` or amount/interval + `proration_behavior`; preview first) | `references/subscriptions.md` |
| Free trial (cardless or with card) | `trial_period_days` / `trial_end` on create; checkout uses `subscription_data`. `PATCH` changes only `trial_end`. | `references/subscriptions.md` |
| Preview plan-change charges / credits | `POST /subscriptions/{id}/preview` (same body as `PATCH`) | `references/subscriptions.md` |
| Cancel now / at period end / undo | `POST …/cancel` (`cancel_at_period_end`) / `PATCH` | `references/subscriptions.md` |
| Pause / resume | `POST …/pause` / `POST …/resume` | `references/subscriptions.md` |
| Dunning, retry after card update, invoice list/PDF | Invoices | `references/invoices.md` |
| Let customers self-serve card/cancel/invoices | Billing portal | `references/billing-portal.md` |
| Show/replace/remove saved cards in your UI | Payment methods + setup session | `references/payment-methods.md` |
| Products, customers, metadata sync | Catalog & customers | `references/catalog-and-customers.md` |

Missing a sibling skill locally? Fetch from `https://raw.githubusercontent.com/yovopayments/yovo-skills/main/skills/<skill>/<path>` or check `https://docs.yovo.de/payments/subscriptions`.

## Rules specific to billing

1. One subscription session = exactly one recurring line item. Bundles → one product priced for the bundle.
2. Plan changes (`PATCH`): effective `proration_behavior` = request → product `pricing.proration_behavior` → `none`. With `none`, commercial changes apply on the next invoice only (no unused-time credit). When proration is on, mid-period math credits unused old time and charges remaining new time; cadence change also resets the anchor and invoices now. `create_prorations` queues lines for the next invoice (unless cadence reset); `always_invoice` bills net due now and can add net credit to `credit_balance`. Never auto-refunds via PSP. Swap plans with `product` (`price` alias) or patch `amount` / interval. Optional `proration_date` must fall in the current period. Preview with `POST /subscriptions/{id}/preview` (same body).
3. Trials: status `trial` (not `trialing`). `default_payment_method` optional while on trial (cardless trials); required for immediate paid subscriptions. Create accepts `trial_period_days` or `trial_end` (mutually exclusive when both non-null); checkout puts them under `subscription_data`; `PATCH` can change `trial_end` while still in trial (`"now"` ends it). Product recurring pricing may set default `trial_period_days`. On trial start, set `paid_through = trial_end` so the usual `paid_through > now()` check covers the unpaid window; when the trial ends without payment, access expires with that timestamp until `invoice.paid` / `payment.paid` extends it.
4. Canceling never refunds. Open invoices stay collectible; yovo's automatic collector does not retry canceled/paused subs — merchants can still `POST /invoices/{id}/pay`. Refund explicitly if your policy requires it (`yovo-checkout` → `references/payments-and-refunds.md`).
5. `PATCH` subscription `metadata` **replaces** the object; read, merge, then write. Customer `metadata` **merges**.
6. Invoice webhooks only carry `subscriptionId`; you must have stored `sub_…` (or `cus_…`) on your account.
7. Billing portal links are bearer URLs valid 30 minutes: mint on click, redirect immediately, only for the signed-in user's own `cus_…`.
8. Interval units: `day`, `week`, `month`, `year`; `interval_count ≥ 1`.
9. **Stop after two failed attempts:** if the same billing API call fails twice, read `code`, `message`, `param`, and `Request-Id` and adjust instead of retrying unchanged.

## Finish

Report what changed, which environment it targets (`sandbox` or `live`; recommend sandbox first if undecided), which checks ran, and what remains unverified (for example, live renewal/dunning webhooks).
