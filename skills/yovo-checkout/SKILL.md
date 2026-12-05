---
name: yovo-checkout
description: >-
  Implements yovo Checkout Sessions end to end: hosted redirect checkout,
  embedded checkout mounted with @yovopayments/checkout, subscription signup
  sessions, saving a card without charging (mode setup), line items and
  products, promotion codes, checkout styles, expiring sessions, success and
  return pages, and post-payment operations (payments lookup, refunds,
  disputes). Use when: adding a "Pay"/"Buy"/"Checkout"/"Subscribe" button,
  creating a cs_ session, mounting @yovopayments/checkout, building a thank-you page,
  applying promo codes, or refunding a yovo payment. NOT for: webhook signature
  verification and fulfillment handlers (yovo-webhooks), subscription lifecycle
  or billing portal (yovo-billing), pre-ship security audits (yovo-audit), or
  non-yovo payment providers.
license: MIT
metadata:
  author: yovo
  version: "1.1.0"
  api-version: "2026-11-19"
---

# yovo Checkout

A **Checkout Session** (`cs_…`) is the only way money enters yovo. Your server creates it; the shopper pays on a yovo-hosted page (`url`) or inside a yovo component on your page (`client_secret`). Card data, 3-D Secure, wallets, and bank redirects all happen inside yovo's UI, never in your code.

Before writing code, inspect the project for existing yovo clients/SDKs (`@yovo/node`, `yovo`, `yovo-go`, `@yovopayments/checkout`), framework boundaries, and env vars (`YOVO_SECRET_KEY`, `YOVO_PUBLISHABLE_KEY`). Keys, headers, and SDK setup live in `yovo-best-practices`.

## Pick the surface

| Need | `ui_mode` | Browser receives | Post-payment URL field | Read |
| --- | --- | --- | --- | --- |
| Simplest, works everywhere (plugins, no-code, mobile web views) | `hosted` (default) | `url` → redirect | `success_url` (+ optional `cancel_url`) | `references/hosted.md` |
| Shopper stays on your page, checkout inside your layout | `embedded` | `client_secret` → mount with `@yovopayments/checkout` | `return_url` | `references/embedded.md` |

Default to **hosted** unless the user asks for an on-page form or the product clearly needs it. Before choosing embedded, confirm `@yovopayments/checkout` is installable (`npm view @yovopayments/checkout version`); if not, use hosted and tell the user why.

**URL field rule (enforced by the API):** hosted sessions take `success_url` and reject `return_url`; embedded sessions take `return_url` and reject `success_url`. Both expand `{CHECKOUT_SESSION_ID}`. Both must be absolute `https://` (plain `http://localhost` is accepted with test keys).

## Pick the mode

| `mode` | Use for | `line_items` | Grant on |
| --- | --- | --- | --- |
| `payment` (default) | One-time purchase | 1+ items, one currency | `payment.paid` |
| `subscription` | Recurring plan signup | Exactly 1 recurring item | `payment.paid` (first period), then `invoice.paid` (renewals) |
| `setup` | Save/replace a card without charging | None; `customer` required | Nothing to grant; `payment_method.attached` |

Details: `references/sessions-api.md` (all fields), `references/setup-mode.md`, and the `yovo-billing` skill for subscription lifecycle.

## Minimal hosted flow (server)

```ts
// POST /api/checkout (your route) - server only
const session = await yovo("POST", "/checkout/sessions", {
  mode: "payment",
  line_items: [{ name: "Weekend workshop", amount: 4900, currency: "eur", quantity: 1 }],
  success_url: `${APP_URL}/checkout/done?session_id={CHECKOUT_SESSION_ID}`,
  cancel_url: `${APP_URL}/cart`,
  customer_email: user?.email, // optional: prefill + lock email
  metadata: { order_id: order.id }, // how webhooks find your order
}, { idempotencyKey: `order-${order.id}-checkout` });

await db.orders.update(order.id, { yovo_checkout_session_id: session.id, amount_total: session.amount_total, currency: session.currency });
return redirect(session.url, 303);
```

Then: webhook handler fulfills on `payment.paid` (`yovo-webhooks`), and `/checkout/done` shows "confirming…" until your DB says paid.

## Rules specific to checkout

1. Create the session on the server at the moment the shopper clicks pay. Never pre-create and cache sessions in pages; they expire (`expires_at`) and the `client_secret` is a bearer token.
2. Create your own order row first (`pending`), then the session with `metadata.order_id` and an idempotency key derived from the order. Store `cs_…` and the session's `amount_total` on the order.
3. Prefer catalog products (`line_items: [{ product: "prod_…", quantity }]`) for things you sell repeatedly; inline `name`/`amount`/`currency` is fine for dynamic carts (yovo mints a product behind the scenes).
4. The success/return page and the embedded `complete` event are **UI signals only**.
5. If the cart changes after you created a session, `POST /checkout/sessions/{id}/expire` and create a new one with a new idempotency key.
6. Do not call yovo's internal `/pay/...` routes. Only `url` (hosted) or `@yovopayments/checkout` (embedded).
7. **Stop after two failed attempts:** if a session create or embed mount fails twice, read the full error (`code`, `message`, `param`, `Request-Id`) and change the approach instead of retrying blindly.

## References

| File | Contents |
| --- | --- |
| `references/hosted.md` | Full hosted flow in Next.js, Express, Python; success/cancel pages; expiry |
| `references/embedded.md` | `@yovopayments/checkout` install, mount, events, React component, CSP/CORS, redirect handling |
| `references/setup-mode.md` | Saving and replacing cards, then using `pm_…` for subscriptions |
| `references/sessions-api.md` | Every create field, validation rules, response fields, two clocks |
| `references/promotion-codes.md` | Creating codes, pre-applied vs shopper-entered, subscriptions durations |
| `references/checkout-styles.md` | Branding with style documents per surface |
| `references/payments-and-refunds.md` | Reading payments, refunds (partial/full, async), disputes |

Missing a sibling skill locally? Fetch from `https://raw.githubusercontent.com/yovopayments/yovo-skills/main/skills/<skill>/<path>` or check `https://docs.yovo.de/payments`.

## Finish

Report what changed, which environment it targets (`sandbox` or `live`; recommend sandbox first if undecided), which checks ran, and what remains unverified (for example, test-card checkout and `payment.paid` webhook delivery).
