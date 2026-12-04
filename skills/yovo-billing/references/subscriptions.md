# Subscriptions

## Object

```json
{
 "id": "sub_…",
 "object": "subscription",
 "status": "active",
 "customer": "cus_…",
 "product": "prod_…",
 "default_payment_method": "pm_…",
 "amount": 2900,
 "currency": "eur",
 "interval_unit": "month",
 "interval_count": 1,
 "current_period_start": 1709990000,
 "current_period_end": 1712592000,
 "next_invoice_at": 1712592000,
 "start_date": 1709990000,
 "ended_at": null,
 "canceled_at": null,
 "cancel_at_period_end": false,
 "metadata": { "account_id": "acct_42" },
 "created": 1709990000
}
```

| `status` | Meaning | Access? |
| --- | --- | --- |
| `pending_activation` | Signup checkout started, first charge not settled | No |
| `active` | Billing on schedule (not proof of payment) | Per `paid_through` |
| `past_due` | A renewal invoice failed; yovo is retrying | Your grace policy (common: keep until `uncollectible`) |
| `paused` | No invoices issued | Your policy (usually no paid features) |
| `canceled` | Ended. Terminal. | No (after any already-paid time) |

## Start with checkout (normal path)

```http
POST {API_BASE}/checkout/sessions
Idempotency-Key: acct-42-subscribe-pro
Content-Type: application/json

{
 "mode": "subscription",
 "customer": "cus_…",
 "line_items": [{ "product": "prod_…", "quantity": 1 }],
 "success_url": "https://app.example/billing/done?session_id={CHECKOUT_SESSION_ID}",
 "metadata": { "account_id": "acct_42" }
}
```

- Exactly one line item: a recurring `product`, or inline `name`/`amount`/`currency`/`quantity` + `interval_unit`/`interval_count`.
- Embedded: `ui_mode: "embedded"` + `return_url` instead of `success_url`.
- Promotion codes work here; `billing_mode` on the code decides how many periods it discounts (`yovo-checkout` → `promotion-codes.md`).
- The card is saved automatically for renewals.
- After the first `payment.paid`, `GET /checkout/sessions/{id}` returns `subscription: "sub_…"`. Store it on the account. Grant the first period on `payment.paid`.

## Start server-side (customer already has a saved card)

```http
POST {API_BASE}/subscriptions
Idempotency-Key: acct-42-addon-seats
Content-Type: application/json

{
 "customer": "cus_…",
 "default_payment_method": "pm_…",
 "product": "prod_…",
 "metadata": { "account_id": "acct_42" }
}
```

| Field | Notes |
| --- | --- |
| `customer` | Required |
| `default_payment_method` | Required; a `pm_…` of that customer (`GET /payment_methods?customer=`) |
| `product` | Recurring product. Or inline `name`, `amount`, `currency`, `interval_unit`, `interval_count` instead. |
| `amount` | Optional override of the product's amount (minor units) |
| `starts_at` | Optional ISO date to defer the first period (default: now) |
| `ends_at` | Optional ISO date when the subscription should end |
| `metadata` | Your keys (appear on `subscription.*` webhooks) |

The subscription is `active` immediately but **nothing has been paid**. There is no checkout and no `payment.paid`; the first charge is an invoice → grant on `invoice.paid`.

No saved card? Collect one first with a setup session (`yovo-checkout` → `setup-mode.md`), or just use subscription checkout.

## Change

```http
PATCH {API_BASE}/subscriptions/sub_…
Content-Type: application/json

{ "amount": 3900 }
```

Fields: `default_payment_method`, `cancel_at_period_end`, `amount`, `interval_unit`, `interval_count`, `metadata`.

- Applies to the **next** invoice. No proration, nothing charged now.
- New `default_payment_method` must belong to the same customer.
- `metadata` replaces the whole object.
- Fires `subscription.updated`.

Upgrade/downgrade pattern (Pro → Business): `PATCH { "amount": <business price> }` (and cadence if different), update your own plan record, and decide whether the new features start now (customer gets them early) or at `current_period_end`. To charge the difference immediately, run a separate one-time checkout session.

## Cancel, pause, resume

| Action | Request | Effect |
| --- | --- | --- |
| Cancel now | `POST /subscriptions/{id}/cancel` | `canceled` immediately; no more invoices; `subscription.canceled`. No refund. |
| Cancel at period end | `POST /subscriptions/{id}/cancel` with `{ "cancel_at_period_end": true }` (or `PATCH` the flag) | Stays `active` until the next invoice would be minted, then cancels (no renewal) and fires `subscription.canceled` |
| Undo scheduled cancel | `PATCH { "cancel_at_period_end": false }` | Before the period ends |
| Pause | `POST /subscriptions/{id}/pause` | No invoices while paused; `subscription.paused` |
| Resume | `POST /subscriptions/{id}/resume` | Next invoice due right away; `subscription.resumed`. If an older invoice is unpaid it comes back `past_due`. Restore paid features on `invoice.paid`. |

UI copy that matches behavior: "Your plan stays active until {current_period_end}" for period-end cancels; "Canceled immediately - no refund is issued automatically" for immediate cancels.

## List and retrieve

```http
GET {API_BASE}/subscriptions?customer=cus_…&status=active
GET {API_BASE}/subscriptions/sub_…
```

Filters: `customer`, `status`, `product`, `limit`, `starting_after` (pass back the value from the previous page as-is).

## Installments

Subscriptions can represent installment plans; webhook `data.installment` is non-null for those. Installment plans cannot be canceled from the billing portal (the customer agreed to pay all installments).
