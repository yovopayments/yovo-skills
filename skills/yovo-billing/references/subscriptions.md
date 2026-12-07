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
 "trial_start": null,
 "trial_end": null,
 "credit_balance": 0,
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
| `trial` | In trial period; first recurring charge deferred (`trial_end`) | Your trial policy |
| `active` | Billing on schedule (not proof of payment) | Per `paid_through` |
| `past_due` | A renewal invoice failed; yovo is retrying | Your grace policy (common: keep until `uncollectible`) |
| `paused` | No invoices issued | Your policy (usually no paid features) |
| `canceled` | Ended. Terminal. | No (after any already-paid time) |

`credit_balance`: integer minor units of unused-time credit from downgrades/proration; applied to future invoices, never auto-refunded via PSP.

## Start with checkout (normal path)

```http
POST {API_BASE}/checkout/sessions
Idempotency-Key: acct-42-subscribe-pro
Content-Type: application/json

{
 "mode": "subscription",
 "customer": "cus_…",
 "line_items": [{ "product": "prod_…", "quantity": 1 }],
 "subscription_data": { "trial_period_days": 14 },
 "success_url": "https://app.example/billing/done?session_id={CHECKOUT_SESSION_ID}",
 "metadata": { "account_id": "acct_42" }
}
```

- Exactly one line item: a recurring `product`, or inline `name`/`amount`/`currency`/`quantity` + `interval_unit`/`interval_count`.
- Embedded: `ui_mode: "embedded"` + `return_url` instead of `success_url`.
- Optional trial via `subscription_data.trial_period_days` or `subscription_data.trial_end` (mutually exclusive when both non-null). Product default trial also applies. Cardless trial: shopper can finish without a card; collect one before `trial_end`.
- Promotion codes work here; `billing_mode` on the code decides how many periods it discounts (`yovo-checkout` → `promotion-codes.md`).
- With a card on file, it is saved for renewals after trial.
- After the first `payment.paid` (or at trial end for cardless), `GET /checkout/sessions/{id}` returns `subscription: "sub_…"`. Store it on the account. Grant the first paid period on `payment.paid` / `invoice.paid`.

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
| `default_payment_method` | Required for immediate paid start. Optional while `status` is `trial` (cardless trial). A `pm_…` of that customer (`GET /payment_methods?customer=`) |
| `product` | Recurring product. Or inline `name`, `amount`, `currency`, `interval_unit`, `interval_count` instead. |
| `amount` | Optional override of the product's amount (minor units) |
| `trial_period_days` | Optional; or `trial_end` (mutually exclusive when both non-null). Product default `trial_period_days` applies if omitted. |
| `trial_end` | Optional unix timestamp when trial ends |
| `starts_at` | Optional ISO date to defer the first period (default: now) |
| `ends_at` | Optional ISO date when the subscription should end |
| `metadata` | Your keys (appear on `subscription.*` webhooks) |

Paid start: subscription is `active` immediately but **nothing has been paid**. There is no checkout and no `payment.paid`; the first charge is an invoice → grant on `invoice.paid`.

Trial start: `status` is `trial`; no invoice until `trial_end` unless you convert early. Grant trial access per your policy.

No saved card? Collect one with a setup session (`yovo-checkout` → `setup-mode.md`), use subscription checkout (card optional during trial), or start cardless trial if allowed.

## Change

```http
PATCH {API_BASE}/subscriptions/sub_…
Content-Type: application/json

{ "product": "prod_…", "proration_behavior": "create_prorations" }
```

Fields: `default_payment_method`, `cancel_at_period_end`, `product` (or `price` alias for same `prod_…`), `amount`, `interval_unit`, `interval_count`, `trial_end` (while status is `trial`; `"now"` ends trial immediately), `proration_behavior`, `proration_date`, `metadata`.

Effective `proration_behavior`: request → product `pricing.proration_behavior` → `none`.

When proration is enabled (`create_prorations` / `always_invoice`): mid-period lines are unused old plan (credit) + remaining new plan (charge). A cadence change then credits unused old period, charges a full new period, resets the billing anchor, and invoices now. With `none`, there is no mid-period math — new price/cadence/product starts on the next invoice, with no unused-time credit and no immediate invoice.

| `proration_behavior` | Effect |
| --- | --- |
| `none` | New price/cadence/product on the **next** invoice only. No proration lines, no unused-time credit, no `credit_balance` change now. |
| `create_prorations` | Queue proration lines for the next invoice (cadence reset invoices now); no auto card refund |
| `always_invoice` | Same math; invoice net due now; net credit → `credit_balance` |

- Preview the same body with `POST /subscriptions/{id}/preview` before `PATCH`.
- `proration_date` optional; must fall inside the current billing period (default now).
- New `default_payment_method` must belong to the same customer.
- `metadata` replaces the whole object.
- Fires `subscription.updated`.

Upgrade/downgrade: preview first, then `PATCH` with `product` (preferred catalog swap) or `amount` / interval. Do not assume PSP refunds — only queued lines / `credit_balance`.

## Preview (before PATCH)

```http
POST {API_BASE}/subscriptions/sub_…/preview
Content-Type: application/json

{ "product": "prod_…", "proration_behavior": "create_prorations" }
```

Same body fields as `PATCH`. Response `object: "subscription.preview"`:

| Field | Meaning |
| --- | --- |
| `proration_behavior`, `proration_date` | What was simulated |
| `currency` | Subscription currency |
| `lines[]` | `description`, `amount`, `proration`, `period_start`, `period_end`, `product` |
| `subtotal` | Signed sum of lines before credit application |
| `credit_balance_available` | Current `credit_balance` on sub |
| `credit_balance_applied` | Credit used in this preview |
| `credit_added` | New credit when net is unused-time surplus |
| `amount_due_now` | Charge if applied now |
| `queued_for_next_invoice` | Amount rolled to next invoice |
| `next_renewal_amount` | Expected amount at next renewal |
| `new_period_start`, `new_period_end` | Period after change |

Read-only — does not mutate the subscription.

## Cancel, pause, resume

| Action | Request | Effect |
| --- | --- | --- |
| Cancel now | `POST /subscriptions/{id}/cancel` | `canceled` immediately; no more invoices; `subscription.canceled`. No refund. |
| Cancel at period end | `POST /subscriptions/{id}/cancel` with `{ "cancel_at_period_end": true }` (or `PATCH` the flag) | Stays `active` (or `trial`) until the next invoice would be minted, then cancels (no renewal) and fires `subscription.canceled` |
| Undo scheduled cancel | `PATCH { "cancel_at_period_end": false }` | Before the period ends |
| Pause | `POST /subscriptions/{id}/pause` | No invoices while paused; `subscription.paused` |
| Resume | `POST /subscriptions/{id}/resume` | Next invoice due right away; `subscription.resumed`. If an older invoice is unpaid it comes back `past_due`. Restore paid features on `invoice.paid`. |

Open invoices on a canceled or paused subscription stay collectible. yovo's automatic collector does **not** attempt collection for canceled/paused subs; merchants can still `POST /invoices/{id}/pay`.

UI copy that matches behavior: "Your plan stays active until {current_period_end}" for period-end cancels; "Canceled immediately - no refund is issued automatically" for immediate cancels.

## List and retrieve

```http
GET {API_BASE}/subscriptions?customer=cus_…&status=active
GET {API_BASE}/subscriptions/sub_…
```

Filters: `customer`, `status`, `product`, `limit`, `starting_after` (pass back the value from the previous page as-is).

## Installments

Subscriptions can represent installment plans; webhook `data.installment` is non-null for those. Installment plans cannot be canceled from the billing portal (the customer agreed to pay all installments).