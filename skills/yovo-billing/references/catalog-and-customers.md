# Products and customers

## Products (`prod_…`)

A product carries its own pricing; there is no separate price object.

```http
POST {API_BASE}/products
Idempotency-Key: product-pro-monthly-v1
Content-Type: application/json

{
 "name": "Pro (monthly)",
 "description": "Everything in Pro",
 "pricing": { "kind": "recurring", "amount": 2900, "currency": "eur", "interval_unit": "month", "interval_count": 1 },
 "metadata": { "plan": "pro" }
}
```

| `pricing` field | Rules |
| --- | --- |
| `kind` | `one_time` (default) or `recurring` |
| `amount` | Integer minor units, ≥ 0 |
| `currency` | 3-letter code |
| `interval_unit` | Recurring only: `day`, `week`, `month`, `year` |
| `interval_count` | Recurring only: integer ≥ 1 |
| `trial_period_days` | Recurring only: optional default trial length for new subs on this product |
| `proration_behavior` | Recurring only: optional default for plan changes (`none` \| `create_prorations` \| `always_invoice`). Effective value = request `proration_behavior` when set; else this product default; else `none` |

Routes: `POST /products`, `GET /products` (filter `active=true|false`, `created[...]`), `GET /products/{id}`.

There is **no update or delete** via API. A price change = a new product (`Pro (monthly) v2`); point new checkouts at the new id. Existing subscriptions keep their amount unless you `PATCH` them. Keep product ids in config/env, not hardcoded in many places:

```ts
export const PLANS = {
 pro_monthly: process.env.YOVO_PRODUCT_PRO_MONTHLY!, // prod_…
 pro_yearly: process.env.YOVO_PRODUCT_PRO_YEARLY!,
} as const;
```

Write a one-off seed script that creates products with idempotency keys and prints the ids, run it once per environment (sandbox and live have different ids).

Inline line items (`name`/`amount`/`currency` on a session) also mint products automatically - fine for dynamic carts, but use catalog products for plans so reporting groups correctly.

## Customers (`cus_…`)

The person behind payments, subscriptions, and saved cards. Checkout creates one automatically from the email the shopper enters. Create them up front when you have accounts, so yovo ids map 1:1 to your users from day one.

```http
POST {API_BASE}/customers
Idempotency-Key: user-42-customer
Content-Type: application/json

{ "email": "ada@example.com", "name": "Ada Lovelace", "metadata": { "user_id": "42" } }
```

```json
{ "id": "cus_…", "object": "customer", "email": "ada@example.com", "name": "Ada Lovelace", "metadata": { "user_id": "42" }, "created": 1710000000 }
```

- **`POST /customers` upserts by email.** If a customer with that email exists, you get that customer back instead of a duplicate (the hosted page also identifies people by email, so two `cus_…` for one inbox would split their history). Fires `customer.created` or `customer.updated` accordingly. To change name/metadata on an existing customer explicitly, use `PATCH`.
- Store `cus_…` on your user/account and pass `customer` on checkout sessions and portal sessions.

| Route | Does |
| --- | --- |
| `GET /customers?email=…` | Find by email (exact, case-insensitive) |
| `GET /customers` | List (`created[...]`, `limit`, `starting_after`) |
| `GET /customers/{id}` | Retrieve |
| `PATCH /customers/{id}` | Update `email`, `name`, `metadata` (metadata keys **merge**) |
| `DELETE /customers/{id}` | Delete customer (see below) |

`DELETE /customers/{id}` returns `{ "id": "cus_…", "object": "customer", "deleted": true }`. Side effects: cancels live subscriptions (`subscription.canceled`); removes saved PMs (best-effort vault delete — a PM can remain if vault deletion fails); expires open checkout sessions; deletes the customer row (invoices/payments/subscriptions history keeps rows with `customer_id` null); emits `customer.deleted` with the last-known `email`/`name` (Events API retains events for 30 days). Irreversible — use for GDPR/account erasure workflows, not routine email changes. Plan for residual vault tokens and the retained delete event when scrubbing PII.

When a user changes email in your app, `PATCH` the customer's email so hosted pages and the portal stay consistent.

### Get-or-create helper

```ts
export async function ensureYovoCustomer(user: { id: string; email: string; name?: string; yovoCustomerId?: string | null }) {
 if (user.yovoCustomerId) return user.yovoCustomerId;
 const customer = await yovo("POST", "/customers",
 { email: user.email, name: user.name, metadata: { user_id: user.id } },
 { idempotencyKey: `user-${user.id}-customer` });
 await db.users.update(user.id, { yovoCustomerId: customer.id });
 return customer.id as string;
}
```

For team/organization billing, create the customer per billing account (team), with the billing contact's email, and put `account_id` in metadata.
