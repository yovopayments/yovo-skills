# Saved payment methods (`pm_…`)

Cards saved by subscription checkout, `mode: "setup"` sessions, or the billing portal. You only ever see display data (brand, last4, expiry) - never card numbers. There is no API to add a card directly; collecting a card always goes through yovo's UI.

## Object

```json
{
 "id": "pm_…",
 "object": "payment_method",
 "type": "card",
 "customer": "cus_…",
 "card": { "brand": "visa", "last4": "4242", "exp_month": 3, "exp_year": 2028 },
 "payment_account_reference": null,
 "created": 1710000400
}
```

`card` is `null` for non-card types. `payment_account_reference` (Adyen PAR) is nullable; present when the processor returns it.

## Routes

| Route | Does |
| --- | --- |
| `GET /payment_methods?customer=cus_…` | List a customer's methods (`customer` is required) |
| `GET /payment_methods/{id}` | Retrieve |
| `POST /payment_methods/{id}/detach` | Remove; fires `payment_method.detached` |

## Common flows

**Show "Visa •••• 4242, expires 03/28"**: list by customer, show `card.brand`, `card.last4`, `card.exp_month`/`exp_year`. Mark the subscription's `default_payment_method` as "used for renewals".

**Replace the card on a subscription**:

1. Setup session with `customer` (hosted or embedded) - `yovo-checkout` → `setup-mode.md`.
2. On `payment_method.attached` (or after the return page, by listing methods), `PATCH /subscriptions/{id} { "default_payment_method": "pm_new" }`.
3. If a renewal is past due, `POST /invoices/{id}/pay` and wait for `invoice.paid`.
4. Optionally detach the old card.

**Remove a card**: before detaching, make sure no active subscription uses it as `default_payment_method` - renewals on that subscription would fail until it gets a new card. Swap first, then detach.

Simplest option for all of the above: the billing portal (`billing-portal.md`) with `update_payment_method` enabled.

Events: `payment_method.attached`, `payment_method.detached` (`data` = the payment method object).
