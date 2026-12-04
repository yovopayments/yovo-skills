# Promotion codes

A promotion code (`cpn_…`) is a reusable discount rule ("SAVE10 = 10% off, until Dec 31, max 500 uses"). Checkout applies it and computes `amount_total`; never subtract prices yourself.

## Create

```http
POST {API_BASE}/promotion_codes
Content-Type: application/json

{
 "code": "SAVE10",
 "discount": { "kind": "percent", "value": 10 },
 "applies_to": "all",
 "max_redemptions": 500,
 "expires_at": "2026-12-31T23:59:59Z"
}
```

| Field | Meaning |
| --- | --- |
| `code` | What the shopper types / you pass. Matched case-insensitively. |
| `discount.kind` | `percent` (`value` = whole percent, `10` = 10%) or `fixed` (`value` = minor units, `500` = €5.00) |
| `applies_to` | `all`, or `products` with `product_ids: ["prod_…"]` |
| `max_redemptions` | Optional cap |
| `expires_at` | Optional ISO timestamp (responses return unix seconds) |
| `billing_mode` | Subscriptions: `once` (default, first charge only), `repeating` (first `duration_periods` periods), `forever` |
| `duration_periods` | With `billing_mode: "repeating"` |

Response: `{ "id": "cpn_…", "object": "promotion_code", "code": "SAVE10", "active": true, … }`.

## Apply: choose exactly one mode per session

| Mode | Send on session create | Behavior |
| --- | --- | --- |
| Pre-applied (your server decides) | `"promotion_code": "SAVE10"` (alias `discounts: [{ "promotion_code": "SAVE10" }]`) | Validated at create; invalid/expired/not-applicable → `400` with `param: "promotion_code"`. Session total is locked. |
| Shopper enters it | `"allow_promotion_codes": true` | Page/component shows a code field; total updates when a valid code is entered. |

Sending both → `400`. For a "code" field on **your** cart page, validate by trying to create the session with `promotion_code`; on `400` show "invalid code" and create without it (or let the shopper enter it in checkout with `allow_promotion_codes`).

```json
// Response with a pre-applied code
{ "id": "cs_…", "amount_subtotal": 4900, "amount_discount": 490, "amount_total": 4410, "allow_promotion_codes": false }
```

Reconcile with `amount_total` from the session/payment.

## Manage

| Route | Does |
| --- | --- |
| `GET /promotion_codes?active=true` | List (filter `active`) |
| `PATCH /promotion_codes/{id}` | Change `active`, `expires_at`, `max_redemptions` |

The discount itself is immutable - create a new code for a new offer. Codes are never deleted (old payments still explain their totals); retire with `PATCH { "active": false }`.
