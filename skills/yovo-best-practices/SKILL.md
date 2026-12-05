---
name: yovo-best-practices
description: >-
  Default guide for integrating the yovo Payments API (/v1) into an
  application: choosing flows, API keys and headers, idempotency, errors and
  retries, sandbox vs live, SDKs (@yovopayments/node, yovo for Python, yovo-go,
  @yovopayments/checkout) vs raw HTTP, and fulfillment rules. Use when: planning,
  writing, modifying, testing, or debugging code that calls yovo, handles yovo
  webhooks, or mentions pk_test_/sk_test_ keys, cs_/pay_/sub_/inv_ ids, or
  Yovo-Signature. Read before specific yovo-* skills. NOT for: projects using
  another payment processor (Stripe, Whop, Paddle, Adyen direct) with no
  request to use or migrate to yovo.
license: MIT
metadata:
  author: yovo
  version: "1.1.0"
  api-version: "2026-11-19"
---

# yovo integration best practices

yovo is a payments API. A merchant backend talks to `/v1` with a key pair; shoppers pay on a yovo-hosted page or inside a yovo component mounted in the merchant's page. yovo then tells the merchant what happened through signed webhooks.

This skill is the entry point. It holds the rules that apply to every integration and tells you which file to read for each task. **Read the matching reference before writing code** — field names and behaviors below are exact; inventing familiar names from other APIs will often be wrong.

## Inspect the project first

Look before writing code or adding packages:
- Check language/framework, existing payment code, and whether `@yovopayments/node`, `yovo`, `github.com/yovopayments/yovo-go`, or `@yovopayments/checkout` is already installed.
- Check existing `YOVO_*` env var names (read names only; never print secret values) and reuse any existing yovo client or webhook route instead of creating duplicates.

## Facts to get right

| Thing | Value |
| --- | --- |
| Sandbox API | `https://pay-sandbox.yovo.de/v1` (`pk_test_…` / `sk_test_…`) |
| Live API | `https://pay.yovo.de/v1` (`pk_live_…` / `sk_live_…`) |
| API version header | `Yovo-Version: 2026-11-19` (optional pin; send it) |
| Auth headers | `X-Publishable-Key: pk_…` **and** `X-Secret-Key: sk_…` (or `Authorization: Bearer sk_…`) on **every** `/v1` call |
| Webhook signature header | `Yovo-Signature: t=<unix>,v1=<hex>` (HMAC-SHA256 of `` `${t}.${rawBody}` `` with `whsec_…`) |
| Amounts | Integers in **minor units** (`4900` = €49.00). Currency is a 3-letter code (`eur`). |
| REST field casing | `snake_case` in requests and responses |
| Webhook payload casing | `camelCase` inside `data`, envelope has `createdAt` |
| Docs | `https://docs.yovo.de` (guides under `/payments`, schema at `/payments/api`) |

Keys come from the yovo dashboard: **Developer Tools → API keys**. The webhook secret `whsec_…` comes from **Developer Tools → Webhooks** or the create response of `POST /webhook_endpoints`.

## Non-negotiable rules

These prevent the bugs that cost merchants money. Apply them even if the user did not ask.

1. **Fulfill on webhooks, never on redirects.** Grant access / ship goods on `payment.paid` (first charge and one-time purchases) and on `invoice.paid` (subscription renewals, and subscriptions created via `POST /subscriptions`). Never on: the success/return URL loading, the embedded `complete` browser event, `checkout.session.completed`, a subscription having `status: active`, or the response of `POST /invoices/{id}/pay`.
2. **Secret key stays on the server.** `sk_…` never goes into browser code, mobile apps, frontend env vars (`NEXT_PUBLIC_*`, `VITE_*`, `REACT_APP_*`), logs, or git. The browser only ever gets: a hosted `url`, an embedded `client_secret`, the `pk_…`, or a billing portal `url`.
3. **There is no "create payment" endpoint.** Money only enters through a Checkout Session (`POST /checkout/sessions`) or a subscription invoice. Do not invent `POST /payments`, charges, or payment intents. Card data never touches your server.
4. **Send `Idempotency-Key` on every create that moves or reserves money** (checkout sessions, refunds, subscriptions, customers, invoice pay). Derive it from your own record id (`order-123-create`, `order-123-refund-1`), never a fresh random UUID per attempt.
5. **Verify webhook signatures on the raw request body** before trusting anything. Parsed-then-restringified JSON will not match.
6. **Webhook handlers are idempotent and tolerant.** Store the event id (`evt_…`) and no-op duplicates; delivery is at-least-once. Ignore unknown `type` values (return `2xx`). Return `2xx` quickly and do slow work async.
7. **Charge what the session says.** Read `amount_total` from the session/payment; never recompute discounts or totals yourself.
8. **Sandbox first.** Build and test with `sk_test_` keys. Never put live keys in code, CI logs, fixtures, screenshots, or docs.

## Route the task

| The user wants to… | Use | Read |
| --- | --- | --- |
| Decide architecture / "how do I integrate yovo?" | Implementation planner | `yovo-implementation-planner` skill |
| Audit or review an existing yovo integration | Pre-ship audit | `yovo-audit` skill |
| Take a one-time payment with a redirect | Hosted Checkout Session | `yovo-checkout` → `references/hosted.md` |
| Keep the shopper on their own page | Embedded Checkout + `@yovopayments/checkout` | `yovo-checkout` → `references/embedded.md` |
| Save a card without charging / change card | `mode: "setup"` session | `yovo-checkout` → `references/setup-mode.md` |
| Discount codes | Promotion codes | `yovo-checkout` → `references/promotion-codes.md` |
| Brand the checkout | Checkout styles | `yovo-checkout` → `references/checkout-styles.md` |
| Look up payments, issue refunds, handle disputes | Payments + refunds | `yovo-checkout` → `references/payments-and-refunds.md` |
| Recurring billing / plans | Subscriptions | `yovo-billing` → `references/subscriptions.md` |
| Renewals, dunning, invoice PDFs | Invoices | `yovo-billing` → `references/invoices.md` |
| "Manage billing" page for customers | Billing portal | `yovo-billing` → `references/billing-portal.md` |
| Products, customers, saved cards | Catalog + customers | `yovo-billing` → `references/catalog-and-customers.md`, `references/payment-methods.md` |
| Receive and verify webhooks, fulfill orders | Webhooks | `yovo-webhooks` skill (all references) |
| Keys, headers, idempotency, versions | Auth | `references/authentication.md` |
| Errors, retries, rate limits | Errors | `references/errors-and-retries.md` |
| IDs, pagination, metadata, filters | Objects | `references/objects-and-lists.md` |
| Pick SDK vs raw HTTP | SDK selector | `references/sdks.md` |
| Use Node.js / Python / Go SDK | Per-SDK reference | `references/sdk-node.md`, `references/sdk-python.md`, `references/sdk-go.md` |
| Test end to end, go live | Testing | `references/testing-and-go-live.md` |
| Check whether something exists before using it | Coverage | `references/coverage-limits.md` |

If a referenced sibling skill is not installed locally, fetch it from `https://raw.githubusercontent.com/yovopayments/yovo-skills/main/skills/<skill-name>/<path>` or consult `https://docs.yovo.de/payments`.

## How a complete integration looks

Every yovo integration, whatever the use case, has the same four parts. Build all four; an integration missing one is not done.

```text
1. Server: create the thing  POST /v1/checkout/sessions (or /subscriptions, /billing_portal/sessions)
                             with sk_ + pk_ + Idempotency-Key, metadata linking to your record
2. Browser: hand off         redirect to `url` | mount `client_secret` | redirect to portal `url`
3. Server: webhook endpoint  verify Yovo-Signature on raw body -> dedupe evt_ -> switch on type
                             -> payment.paid / invoice.paid grant; failures/cancels revoke
4. Browser: return page      "thanks, confirming..." UI; read state from YOUR database
                             (or GET the session) - never grant here
```

Store on your side, at minimum: your order/account id ↔ yovo ids (`cs_…`, `pay_…`, `cus_…`, `sub_…`), the fulfillment status, and processed `evt_…` ids.

## Working style for agents

- Prefer raw HTTP (`fetch`, `httpx`, `requests`, `curl`) unless the project already has a yovo SDK installed or the registry check in `references/sdks.md` confirms it is published.
- Put keys in server-side environment variables: `YOVO_SECRET_KEY`, `YOVO_PUBLISHABLE_KEY`, `YOVO_WEBHOOK_SECRET`. Add them to `.env.example` without values. Host follows the secret key (`sk_test_` → sandbox, `sk_live_` → live).
- Create one small server module (for example `lib/yovo.ts` or `yovo_client.py`) that picks the host from the key, sets both key headers, `Yovo-Version`, JSON content type, and error parsing. Every call goes through it.
- **Stop after two failed attempts:** if the same API call or check fails twice, stop retrying. Read the error's `code`, `message`, `param`, and `Request-Id` (`references/errors-and-retries.md`), check `references/coverage-limits.md` and `https://docs.yovo.de/payments/api`, and change the approach. When the live API contradicts this skill, trust the API and tell the user what differed.
- **Finish with a status report:** tell the user what changed, which environment it targets (`sandbox` or `live`; recommend sandbox first if undecided), which checks ran, and what remains unverified (for example, live webhook delivery or test-card payment).
