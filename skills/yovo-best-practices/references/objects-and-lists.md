# Objects, IDs, lists, metadata

## ID format

Public ids are `{prefix}_{uuid}` (lowercase UUID with hyphens), for example `cs_c80d6052-a964-4a5c-bf6e-3fd752f33c29`. They are not opaque random tokens - store them as `text`/`varchar(64)` and do not validate them with a regex from another API. To get the type, split on the first `_`.

| Prefix | Object | Created by |
| --- | --- | --- |
| `cs_` | Checkout session | `POST /checkout/sessions` |
| `pay_` | Payment | Shopper paying a session, or a subscription invoice being collected |
| `re_` | Refund | `POST /payments/{id}/refund` or the dashboard |
| `cus_` | Customer | Checkout (from the shopper's email) or `POST /customers` |
| `pm_` | Saved payment method | Subscription checkout, `mode: "setup"`, billing portal |
| `prod_` | Product | `POST /products`, or minted automatically from inline line items |
| `sub_` | Subscription | Subscription checkout or `POST /subscriptions` |
| `inv_` | Invoice | The subscription schedule, every period |
| `cpn_` | Promotion code | `POST /promotion_codes` |
| `style_` | Checkout style | `POST /checkout/styles` / dashboard |
| `evt_` | Event (webhook) | yovo, on every state change |

Webhook endpoints and billing portal sessions have a bare UUID `id`. Treat it as opaque.

Not ids (never use as foreign keys, never log): `pk_…`, `sk_…`, `whsec_…`, session `client_secret`, invoice display numbers.

## Object shapes you will touch most

Only the fields you usually need. Unknown fields may appear; ignore them.

```jsonc
// Checkout session
{
 "id": "cs_…", "object": "checkout.session",
 "mode": "payment", // payment | subscription | setup
 "ui_mode": "hosted", // hosted | embedded
 "url": "https://…", // hosted only; null for embedded
 "client_secret": "…", // only meaningful for embedded (mount it); a per-session secret, never log it
 "status": "open", // open | complete | expired (UI clock)
 "payment_status": "unpaid", // unpaid | processing | paid (money clock)
 "customer": "cus_…", // null until known
 "payment": "pay_…", // null until the shopper pays/starts a delayed method
 "subscription": "sub_…", // subscription mode, after first payment.paid
 "product": "prod_…", // first line item's product (inline items mint one)
 "amount_total": 4900, // what will be charged - trust this
 "amount_subtotal": null, // set only when a promotion code applied
 "amount_discount": null, // set only when a promotion code applied
 "currency": "eur",
 "allow_promotion_codes": false,
 "success_url": "…", // hosted
 "return_url": "…", // embedded
 "cancel_url": null,
 "metadata": { "order_id": "order_123" },
 "expires_at": 1710003600,
 "created": 1710000000
}

// Payment
{
 "id": "pay_…", "object": "payment",
 "status": "paid", // processing | paid | refunded | disputed | failed | cancelled
 "amount": 4900, "currency": "eur",
 "customer": "cus_…", "checkout_session": "cs_…",
 "payment_account_reference": null,
 "metadata": { "order_id": "order_123" },
 "created": 1710000400
}
```

Subscription, invoice, refund, customer, payment method shapes are in the `yovo-billing` and `yovo-checkout` references.

## Amounts and currency

- Integers in minor units: `4900` = 49.00 EUR. Never send floats or strings like `"49.00"`.
- Convert at the edge: `Math.round(price * 100)` only if your own system stores decimals; prefer storing minor units yourself.
- Currency: 3-letter ISO code. Responses use lowercase (`"eur"`); requests accept either case.
- One currency per checkout session.

## Lists and pagination

Every list returns:

```json
{ "object": "list", "data": [ /* newest first */ ], "has_more": true }
```

- `limit`: integer 1–100, default 20. Anything else is `400`.
- `starting_after`: the `id` of the **last** item you received. Unknown ids → `400` with `param: "starting_after"` (no silent restart).
- Exception: `GET /subscriptions` - pass back the `starting_after` value exactly as returned with the previous page.
- `created` filter (unix seconds): `created[gte]`, `created[gt]`, `created[lte]`, `created[lt]`, or `created=<exact second>`. Supported on payments, refunds, customers, invoices, subscriptions, products, events.

Paginate everything:

```ts
async function* listAll(path: string, query: Record<string, string | number> = {}) {
 let startingAfter: string | undefined;
 while (true) {
 const page = await yovo("GET", path, undefined, {
 query: { limit: 100, ...query, ...(startingAfter ? { starting_after: startingAfter } : {}) },
 });
 for (const item of page.data) yield item;
 if (!page.has_more || page.data.length === 0) return;
 startingAfter = page.data[page.data.length - 1].id;
 }
}
```

Filters per resource:

| List | Filters |
| --- | --- |
| `GET /payments` | `customer`, `status`, `checkout_session`, `created` |
| `GET /refunds` | `payment`, `status`, `created` |
| `GET /customers` | `email` (exact, case-insensitive), `created` |
| `GET /invoices` | `customer`, `subscription`, `status`, `created` |
| `GET /subscriptions` | `customer`, `status`, `product` |
| `GET /products` | `active` (`true`/`false`), `created` |
| `GET /payment_methods` | `customer` (**required**) |
| `GET /promotion_codes` | `active` |
| `GET /checkout/styles` | `kind` (`hosted`/`embedded`) |
| `GET /events` | `type` (comma-separated; `invoice.*` prefix match), `created` |

## Metadata

Your own flat key/value data on sessions, customers, products, subscriptions. yovo echoes session metadata onto the payment and into webhooks, so your handler can find your record without a lookup table.

- Values: string, number, boolean, or `null`. No nested objects.
- Limits: max 50 keys, key ≤ 40 chars, value ≤ 500 chars. Some keys are reserved → `400` with `param: "metadata.<key>"`.
- Put your primary key in it: `{ "order_id": "order_123" }` on a payment session, `{ "account_id": "acct_42" }` on a subscription.
- Metadata **never** contains yovo internals (fees, splits, processor ids).
- Customers: `PATCH` metadata **merges** keys. Subscriptions: `PATCH` metadata **replaces** the whole object (read, merge, write).

**Case gotcha with the Node SDK:** `@yovopayments/node` converts keys deeply, including inside `metadata`. You write `{ orderId: "123" }` → stored as `order_id` → read back as `orderId`. Raw HTTP, Python, and the dashboard see `order_id`. If several systems read the same metadata, use single-word lowercase keys (`order`, `account`, `tenant`) to avoid surprises.

## Field casing summary

| Surface | Casing |
| --- | --- |
| REST request bodies and query params | `snake_case` |
| REST responses | `snake_case` |
| Webhook POST bodies (`data`) and envelope | `camelCase` (`createdAt`, `checkoutSessionId`, `customerId`) |
| Events API (`GET /events`) envelope | `created`; `data` is the same object the webhook carried |
| `@yovopayments/node` | You write and read `camelCase`; it converts on the wire |
| `yovo` (Python) | You write and read `snake_case` dicts as the API does |
