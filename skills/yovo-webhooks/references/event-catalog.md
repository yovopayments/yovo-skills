# Event catalog

Envelope for every webhook POST:

```json
{ "id": "evt_…", "type": "<type>", "createdAt": 1710000500, "data": { /* object, camelCase */ } }
```

Rules that apply to all events:

- Ignore unknown `type` values and unknown fields. New types ship on `/v1` without a version bump.
- Order is not guaranteed. For example `subscription.created` can arrive before or after `payment.paid`, and a retried delivery can land after a newer event. Make handlers converge on the right state regardless of order (see `fulfillment.md`).
- Delivery is at-least-once. Dedupe on `id`.
- `data` is a slim public object. It never contains platform fees, splits, processor ids, or card numbers.

## Checkout session (UI clock)

| Type | When | Typical action |
| --- | --- | --- |
| `checkout.session.completed` | Shopper finished the checkout page. Money may still be `processing` (bank transfer) or the session may be a `setup`. | Analytics only. **Not** a fulfillment signal. |
| `checkout.session.expired` | Session expired unpaid (timeout or `POST …/expire`) | Release reserved stock, mark order abandoned |

`data`:

```json
{ "id": "cs_…", "mode": "payment", "amount": 4900, "currency": "eur",
 "customerId": "cus_…", "subscriptionId": null, "metadata": { "order_id": "order_123" } }
```

## Payment (money clock)

| Type | When | Typical action |
| --- | --- | --- |
| `payment.processing` | Delayed method started (bank transfer, async authorization) | Order → `awaiting_payment` |
| `payment.paid` | Funds final | **Fulfill.** One-time orders and first period of checkout subscriptions |
| `payment.failed` | Attempt failed | Order → `failed`; a retry is a new session/payment |

`data`:

```json
{ "id": "pay_…", "status": "paid", "amount": 4900, "currency": "eur",
 "checkoutSessionId": "cs_…", "customerId": "cus_…", "paymentAccountReference": null,
 "metadata": { "order_id": "order_123" } }
```

`paymentAccountReference` (Adyen PAR) is nullable on payment webhooks when the processor returns it.

`metadata` is the session's metadata. `checkoutSessionId` is `null` for payments that did not come from a checkout session (for example a subscription invoice being collected). Handle renewals on `invoice.paid`; in a `payment.paid` handler, ignore payments you cannot match to one of your orders instead of failing.

## Refunds

| Type | `data` | When |
| --- | --- | --- |
| `refund.created` | Refund object | A refund was started (API or dashboard) |
| `refund.updated` | Refund object | Refund settled (`succeeded`) or `failed` |
| `payment.refunded` | Payment object + `refundedAmount`, `refundStatus`, `refundId` | A refund was started |
| `payment.refund.updated` | Same | The refund settled or failed |

Refund object:

```json
{ "id": "re_…", "paymentId": "pay_…", "amount": 1000, "currency": "eur",
 "status": "pending", "reason": "CUSTOMER_REQUEST", "failureReason": null, "created": 1710100000 }
```

`status`: `pending` → `succeeded` | `failed`. `refundedAmount` on the payment events is the **total refunded so far** in minor units.

Pick one family: `refund.*` if you keep a ledger of individual refunds, `payment.refund*` if you only track the payment total. A refund never looks like `payment.paid` - never fulfill from refund events.

## Disputes (chargebacks)

| Type | When | Typical action |
| --- | --- | --- |
| `payment.dispute.created` | Shopper's bank opened a dispute | Flag the order, alert ops, consider suspending digital access |
| `payment.dispute.closed` | Dispute resolved (won or lost) | Restore or finalize revocation according to `status` |

`data`:

```json
{ "id": "…", "object": "dispute", "payment": "pay_…", "status": "…", "amount": 4900, "currency": "eur", "reason": "…" }
```

A disputed payment cannot be refunded. Evidence is handled in the yovo dashboard.

## Subscriptions

| Type | When | Typical action |
| --- | --- | --- |
| `subscription.created` | Subscription exists (signup checkout started/finished, or `POST /subscriptions`) | Store `sub_…` ↔ account mapping. **Do not grant.** |
| `subscription.updated` | Something on the subscription changed (card, amount, cadence, `cancel_at_period_end`, status) | Mirror plan state in your DB |
| `subscription.canceled` | Ended (immediately or at period end) | Revoke access (now, or keep until `currentPeriodEnd` if already paid) |
| `subscription.paused` | No invoices while paused | Suspend or keep per your policy |
| `subscription.resumed` | Back on schedule; next invoice due immediately | Wait for `invoice.paid` before restoring paid features |
| `subscription.trial_will_end` | Trial ends within 3 days (once per trial) | Remind to add/update card; do not revoke solely on this event |

`data`:

```json
{ "id": "sub_…", "status": "active", "customerId": "cus_…", "productId": "prod_…",
 "amount": 2900, "currency": "eur", "intervalUnit": "month", "intervalCount": 1,
 "trialStart": null, "trialEnd": null, "creditBalance": 0,
 "installment": null, "currentPeriodEnd": 1712592000, "nextInvoiceAt": 1712592000,
 "metadata": { "account_id": "acct_42" } }
```

`status`: `pending_activation` | `trial` | `active` | `past_due` | `paused` | `canceled`. `installment` is non-null for installment plans. `metadata` is the subscription's metadata (set it on `POST /subscriptions` or `PATCH`).

## Invoices (renewals)

| Type | When | Typical action |
| --- | --- | --- |
| `invoice.created` | Period invoice issued; collection scheduled | Nothing (optional "upcoming charge" email) |
| `invoice.paid` | Invoice collected | **Extend access** through the new period |
| `invoice.payment_failed` | Collection failed; yovo will retry | Dunning: ask the customer to update their card (billing portal) |
| `invoice.uncollectible` | Retries exhausted | **Revoke** access |
| `invoice.voided` | Cancelled before collection | Do not grant |

`data`:

```json
{ "id": "inv_…", "subscriptionId": "sub_…", "customerId": null, "amount": 2900, "currency": "eur", "metadata": {} }
```

Invoice payloads identify the subscription only. `customerId` is `null` and `metadata` is empty - look up your account by `subscriptionId`. For period dates, `GET /subscriptions/{subscriptionId}` (`current_period_end`) or `GET /invoices/{id}`.

## Customers

| Type | When |
| --- | --- |
| `customer.created` | Created by checkout (from the shopper's email) or `POST /customers` |
| `customer.updated` | Email/name/metadata changed, or `POST /customers` matched an existing email |
| `customer.deleted` | `DELETE /customers/{id}` succeeded | Drop local `cus_…` mapping; history objects may still reference the id with null customer |

`data`: `{ "id": "cus_…", "object": "customer", "email": "…", "name": "…", "metadata": { }, "created": 1710000000 }` (`customer.deleted` carries the last-known snapshot before delete)

## Saved payment methods

| Type | When |
| --- | --- |
| `payment_method.attached` | Card saved (subscription checkout, `mode: "setup"`, billing portal) |
| `payment_method.detached` | Card removed (`POST /payment_methods/{id}/detach` or portal) |

`data`: `{ "id": "pm_…", "object": "payment_method", "type": "card", "customer": "cus_…", "paymentAccountReference": null, "card": { "brand": "visa", "last4": "4242", "exp_month": 3, "exp_year": 2028 } }`

## Test

| Type | When |
| --- | --- |
| `test.ping` | `POST /webhook_endpoints/{id}/test`. `data` contains no payment or order. Ignore it (return `2xx`). |

## Subscription sets by use case

| Integration | `enabled_events` |
| --- | --- |
| One-time payments | `payment.paid`, `payment.processing`, `payment.failed`, `checkout.session.expired` |
| + refunds | add `refund.created`, `refund.updated` |
| + disputes | add `payment.dispute.created`, `payment.dispute.closed` |
| Subscriptions | add `subscription.created`, `subscription.updated`, `subscription.canceled`, `subscription.paused`, `subscription.resumed`, `subscription.trial_will_end`, `invoice.paid`, `invoice.payment_failed`, `invoice.uncollectible`, `invoice.voided` |
| Saved-card UI | add `payment_method.attached`, `payment_method.detached` |
| CRM sync | add `customer.created`, `customer.updated`, `customer.deleted` |

Omitting `enabled_events` subscribes to every type that exists **at creation time**; types added later must be added with `PATCH`.
