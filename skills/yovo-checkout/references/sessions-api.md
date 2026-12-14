# Checkout Sessions API reference

## Routes

| Route | Does |
| --- | --- |
| `POST /checkout/sessions` | Create (send `Idempotency-Key`) |
| `GET /checkout/sessions/{id}` | Retrieve current state |
| `POST /checkout/sessions/{id}/expire` | Expire an open, unpaid session |

## Create body

| Field | Type | Applies to | Rules |
| --- | --- | --- | --- |
| `mode` | `payment` \| `subscription` \| `setup` | all | Default `payment`. |
| `ui_mode` | `hosted` \| `embedded` | all | Default `hosted`. |
| `line_items` | array | payment, subscription | Required. `payment`: 1+ items. `subscription`: exactly 1 recurring item. All items same currency. Not used for `setup`. |
| `success_url` | https URL | hosted | **Required for hosted; rejected for embedded.** `{CHECKOUT_SESSION_ID}` expanded. |
| `return_url` | https URL | embedded | **Required for embedded; rejected for hosted.** `{CHECKOUT_SESSION_ID}` expanded. Origin must be listed on the API key's Allowed origins (also CORS origin for the component). |
| `cancel_url` | https URL | hosted | Optional "back" link. |
| `customer` | `cus_…` | all | Required for `setup`. Attaches payment, subscription, and saved card to this customer; embedded shows their saved cards. |
| `customer_email` | email | all | Prefills and locks the email field. Use when you know the email but have no `cus_…`. |
| `locale` | `en` \| `de` \| `pl` (or BCP-47) | hosted (also stored for embedded) | Hosted: appended as `?locale=` on response `url`. Shopper/merchant can change the query to override. Omit → pay page default. |
| `metadata` | object | all | Your keys; echoed on session, payment, and webhooks. Limits: 50 keys, key ≤ 40, value ≤ 500. |
| `promotion_code` | string (code, e.g. `SAVE10`) | payment, subscription | Pre-applies a discount; invalid code fails the create. Alias: `discounts: [{ "promotion_code": "SAVE10" }]`. |
| `allow_promotion_codes` | boolean | payment, subscription | Shows a code field to the shopper. Mutually exclusive with `promotion_code`/`discounts`. |
| `style` | `style_…` | all | Checkout style of the matching kind (`hosted`/`embedded`). Default style otherwise. |
| `currency` | 3-letter code | setup | Optional for setup sessions (default `EUR`). |

URLs must be absolute `https://`. `http://localhost` / `http://127.0.0.1` are accepted with test keys for local development.

### Line item shapes

Catalog product (recommended for repeat items):

```json
{ "product": "prod_…", "quantity": 2 }
```

`price: "prod_…"` is accepted as an alias for `product` (there is no separate price object). The product's `pricing.kind` must match the mode: `one_time` for `payment`, `recurring` for `subscription`.

Inline (dynamic carts; yovo mints a product for you):

```json
{ "name": "Weekend workshop", "amount": 4900, "currency": "eur", "quantity": 1 }
```

Inline recurring (subscription mode):

```json
{ "name": "Pro plan", "amount": 2900, "currency": "eur", "quantity": 1, "interval_unit": "month", "interval_count": 1 }
```

- `amount`: non-negative integer, minor units, per unit.
- `quantity`: positive integer (default 1).
- `interval_unit`: `day` | `week` | `month` | `year`; `interval_count` ≥ 1 (e.g. `month` + `3` = quarterly).
- The session total is `sum(amount × quantity)` minus any discount. Totals below the currency minimum or above the merchant's limit are rejected at create.

## Response

```json
{
 "id": "cs_…",
 "object": "checkout.session",
 "ui_mode": "hosted",
 "url": "https://…/pay/c/…?locale=en",
 "locale": "en",
 "client_secret": "…",
 "mode": "payment",
 "status": "open",
 "payment_status": "unpaid",
 "customer": null,
 "payment": null,
 "subscription": null,
 "product": "prod_…",
 "amount_total": 4900,
 "amount_subtotal": null,
 "amount_discount": null,
 "allow_promotion_codes": false,
 "currency": "eur",
 "success_url": "https://shop.example/done?session_id=cs_…",
 "return_url": null,
 "cancel_url": "https://shop.example/cart",
 "metadata": { "order_id": "order_123" },
 "expires_at": 1710003600,
 "created": 1710000000
}
```

- Hosted: use `url`. Embedded: `url` is `null`; use `client_secret`.
- The URL field for the other surface is `null`.
- `amount_subtotal` / `amount_discount` are set when a promotion code applied.

## Two clocks

| Field | Clock | Values |
| --- | --- | --- |
| `status` | Checkout UI | `open` → `complete` or `expired` |
| `payment_status` | Money | `unpaid` → `processing` → `paid` |

`status: complete` + `payment_status: processing` is normal for bank transfers (can last days). Cards usually go straight to `paid`. Only `payment_status: paid` (or the `payment.paid` webhook) means money arrived.

`customer` is set from the start if you passed one, otherwise once the shopper pays. `payment` is set once the shopper pays or starts a delayed method. `subscription` is set after the first payment of a subscription session.

## Expire

`POST /checkout/sessions/{id}/expire` → session with `status: "expired"`, fires `checkout.session.expired`.

- Already expired → no-op (returns the session).
- Payment `processing` or `paid` → `400 invalid_request`. Refund instead.
- Sessions also expire on their own at `expires_at`.

## Choosing between `customer` and `customer_email`

| Situation | Send |
| --- | --- |
| Signed-in user with a stored `cus_…` | `customer` |
| Signed-in user, no `cus_…` yet, subscriptions/saved cards matter | Create the customer first (`POST /customers`, upserts by email), store `cus_…`, then `customer` |
| Guest checkout, email known | `customer_email` |
| Guest checkout, email unknown | Neither; the shopper types it and yovo matches/creates the customer by email |
