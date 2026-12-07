---
name: yovo-implementation-planner
description: >-
  Plans a yovo payments integration before code is written: inspects the
  codebase, asks a few targeted questions about product, stack, and payment
  model, then produces a concrete integration plan (surfaces, endpoints,
  webhooks, database changes, files to create, test plan) and points to the
  right yovo-* skills. Use when: "integrate yovo", "add payments with yovo",
  "set up subscriptions/checkout with yovo", "migrate payments to yovo", or
  the scope of a yovo integration is unclear. NOT for: narrow tasks like fixing
  a webhook signature error, changing one API field, auditing existing code
  (yovo-audit), or answering a single docs question (go straight to
  yovo-best-practices, yovo-checkout, yovo-billing, or yovo-webhooks).
license: MIT
metadata:
  author: yovo
  version: "1.2.1"
---

# yovo implementation planner

Turn "add yovo payments" into a complete, correct plan in a few minutes. The output is a plan the user approves; then you implement it with the other `yovo-*` skills.

## Step 1 - Read the project before asking

Look first; ask only what the code cannot tell you.

- Stack: framework (Next.js, Remix, Nuxt, SvelteKit, Express, NestJS, Django, FastAPI, Flask, Rails, Laravel, Go…), language, ORM/DB, where server routes live, how env vars and secrets are loaded.
- Existing payments: grep for payment SDKs, `checkout`, `webhook`, `subscription`, `price_`, `plan`, billing portal routes. A migration reuses existing order/plan tables and webhook routes.
- Auth/accounts: user vs team billing; where a "billing account" would live.
- Deployment: public HTTPS URL for webhooks? Serverless (route handlers) vs long-running server? Background job system?
- yovo already present: `@yovopayments/node`, `yovo` (Python), `yovo-go`, `@yovopayments/checkout`, `YOVO_*` env vars.

## Step 2 - Ask only the missing decisions (one at a time)

Use the agent's question tool if available. Typical questions, in priority order; skip any the code already answers:

1. **What is being sold?** One-time purchases (goods, tickets, credits) / recurring plans (SaaS, memberships) / both / just saving cards for later.
2. **Checkout surface?** Redirect to a yovo-hosted page (fastest, works everywhere) / embedded in your own page (`npm i @yovopayments/checkout`). Default: hosted.
3. **Who pays?** Signed-in users (create yovo customers up front) / guests (email on the checkout page).
4. **Self-service billing?** Use the yovo billing portal (recommended) / build your own screens / not needed.
5. **Post-payment operations needed now?** Refunds from an admin tool, dispute alerts, invoice history.
6. **Discounts?** Codes entered by shoppers / applied by your server / none.

Do not ask about things with a single correct answer (where to fulfill, key handling, idempotency) — those are fixed by `yovo-best-practices`.

## Step 3 - Map answers to surfaces

| Answer | Surfaces to build | Skill |
| --- | --- | --- |
| One-time, hosted | `POST /checkout/sessions` (`mode: payment`, `success_url`) + redirect | `yovo-checkout` → `hosted.md` |
| One-time, embedded | Same with `ui_mode: embedded` + `return_url`; mount `client_secret` | `yovo-checkout` → `embedded.md` |
| Recurring | Products seed, customers, subscription session, `invoice.*` + `subscription.*` handling, `paid_through` access model | `yovo-billing` |
| Self-service billing | `POST /billing_portal/sessions` on a "Manage billing" button | `yovo-billing` → `billing-portal.md` |
| Saved cards only | `mode: setup` session + `payment_method.*` events | `yovo-checkout` → `setup-mode.md` |
| Refunds | Admin action → `POST /payments/{id}/refund` with idempotency; `refund.updated` handling | `yovo-checkout` → `payments-and-refunds.md` |
| Discounts | Promotion codes; `promotion_code` XOR `allow_promotion_codes` | `yovo-checkout` → `promotion-codes.md` |
| Always | Webhook endpoint, signature verification, event dedupe table, fulfillment functions, reconciliation | `yovo-webhooks` |
| Before go-live | Read-only security & correctness review | `yovo-audit` |

## Step 4 - Produce the plan

Use `references/plan-template.md`. Fill every section with concrete names from this codebase (file paths, table names, route paths). A plan is complete only if it includes all four parts of a yovo integration: create (server), hand-off (browser), webhook (server), return page (browser).

## Step 5 - After approval

Implement in this order so each step is testable:

1. Env vars + server yovo client module (`yovo-best-practices` → `authentication.md` or `sdk-node.md` / `sdk-python.md` / `sdk-go.md`).
2. Database changes (orders/accounts yovo id columns, `yovo_events` table).
3. Webhook route with verification + dedupe + dispatcher skeleton (`yovo-webhooks`). Verify locally with `scripts/send-test-event.mjs`, then register the sandbox endpoint and send `test.ping`.
4. Seed products (if recurring) and the customer helper.
5. Checkout creation route + button + return page.
6. Event handlers for each event in the plan.
7. Portal / refunds / discounts as planned.
8. Run the test plan in `yovo-best-practices` → `testing-and-go-live.md` and run `yovo-audit` before switching to live keys.

## Migrating from another payment provider

Concept map (do not assume identical field names — check the `yovo-*` references):

| Common concept elsewhere | In yovo |
| --- | --- |
| Hosted / embedded checkout session | Checkout Session (`cs_…`), `ui_mode` hosted or embedded |
| Charge / payment intent | Payment (`pay_…`), read-only; created only by checkout or invoices |
| Separate price + product objects | Product with `pricing` (no separate price object) |
| Session-completed as fulfillment | **`payment.paid`** (session completed is UI only) |
| Invoice paid for renewals | `invoice.paid` (data has `subscriptionId`, no customer/metadata) |
| Webhook signature header | `Yovo-Signature` (`t=…,v1=…`, HMAC-SHA256 of `t.rawBody`) |
| Secret key only on server calls | Secret **and** publishable key on every server call |
| Customer self-serve portal | Billing portal (`/billing_portal/sessions`, 30-minute links) |
| Save-card-without-charge flow | `mode: "setup"` checkout session |
| Mid-period proration | Optional via `proration_behavior` (request → product default → `none`); `product` or amount/interval; optional `proration_date`; unused old + remaining/full new lines; `always_invoice` / cadence reset can bill now; net credit may hit `credit_balance` (not PSP refund); `POST /subscriptions/{id}/preview` before `PATCH` |
| Local webhook forwarding CLI | Local `scripts/send-test-event.mjs` first, then tunnel (`ngrok`/`cloudflared`) + `POST /webhook_endpoints/{id}/test` |

Keep both providers behind one internal interface during migration. Existing subscriptions on the old provider keep billing there until customers re-subscribe or are migrated (card data cannot be moved by the agent — that is a provider-side process the merchant must arrange).

## Finish

Present the concrete plan targeting `sandbox` first, clearly call out any assumptions or unanswered questions, and wait for user approval before writing implementation code.
