# Fulfillment: tables, idempotency, ordering

Goal: every paid order is fulfilled **exactly once**, every paid subscription period grants access, and every failure/cancel/refund is reflected - no matter how many times or in which order events arrive.

## Store yovo ids as you go

| When | Store |
| --- | --- |
| You create a checkout session | `orders.yovo_checkout_session_id = cs_…` (and put `order_id` in session `metadata`) |
| `payment.paid` arrives | `orders.yovo_payment_id = pay_…` (needed for refunds and disputes later) |
| You create or learn a customer | `accounts.yovo_customer_id = cus_…` |
| A subscription starts | `accounts.yovo_subscription_id = sub_…` (needed because invoice events only carry `subscriptionId`) |

## Schema (Postgres example; adapt to your ORM)

```sql
create table yovo_events (
 id text primary key, -- evt_…
 type text not null,
 received_at timestamptz not null default now()
);

alter table orders add column yovo_checkout_session_id text unique;
alter table orders add column yovo_payment_id text unique;
-- orders.status: pending | awaiting_payment | paid | failed | expired | refunded | partially_refunded | disputed

create table billing_accounts ( -- or columns on your users/teams table
 account_id text primary key,
 yovo_customer_id text unique,
 yovo_subscription_id text unique,
 subscription_status text, -- mirror of yovo status
 cancel_at_period_end boolean not null default false,
 paid_through timestamptz -- access is granted while now() < paid_through
);
```

Access check for subscriptions: `paid_through > now()` (optionally plus a grace period while `past_due`). Do not use `subscription_status = 'active'` alone - an API-created subscription is `active` before anyone has paid.

## Dispatcher (TypeScript)

The dedupe insert and the domain update run in **one transaction**: if processing throws, the event row rolls back and yovo's retry will process it again.

```ts
// lib/yovo-events.ts
import { db } from "./db"; // your DB/ORM
import { yovo } from "./yovo"; // REST client from the hub skill

export async function handleYovoEvent(event: { id: string; type: string; data: any }) {
 await db.transaction(async (tx) => {
 const inserted = await tx.query(
 "insert into yovo_events (id, type) values ($1, $2) on conflict (id) do nothing returning id",
 [event.id, event.type],
 );
 if (inserted.rowCount === 0) return; // duplicate delivery

 switch (event.type) {
 case "payment.paid": return onPaymentPaid(tx, event.data);
 case "payment.processing": return setOrderStatus(tx, event.data, "awaiting_payment", ["pending"]);
 case "payment.failed": return setOrderStatus(tx, event.data, "failed", ["pending", "awaiting_payment"]);
 case "checkout.session.expired": return expireOrder(tx, event.data);
 case "subscription.created":
 case "subscription.updated":
 case "subscription.paused":
 case "subscription.resumed":
 case "subscription.canceled": return syncSubscription(tx, event.data.id);
 case "invoice.paid": return syncSubscription(tx, event.data.subscriptionId, { paid: true });
 case "invoice.payment_failed": return notifyPaymentFailed(tx, event.data.subscriptionId);
 case "invoice.uncollectible": return revokeSubscription(tx, event.data.subscriptionId);
 case "refund.updated": return onRefundUpdated(tx, event.data);
 case "payment.dispute.created": return flagDispute(tx, event.data.payment);
 default: return; // unknown or unused types: ignore
 }
 });
}
```

### One-time orders

```ts
async function onPaymentPaid(tx, pay) {
 const orderId = pay.metadata?.order_id;
 const order = orderId
 ? await tx.one("select * from orders where id = $1", [orderId])
 : await tx.one("select * from orders where yovo_checkout_session_id = $1", [pay.checkoutSessionId]);

 if (!order) {
 // Not one of our checkout orders (e.g. a subscription invoice payment).
 if (pay.checkoutSessionId) await linkSubscriptionFromSession(tx, pay.checkoutSessionId);
 return;
 }

 // Defense in depth: the amount must match what you sold.
 if (pay.amount !== order.amount_total || pay.currency !== order.currency) {
 await alertOps("yovo amount mismatch", { order: order.id, pay: pay.id });
 return;
 }

 // Idempotent state transition: only the first paid event flips the row.
 const flipped = await tx.query(
 `update orders set status = 'paid', yovo_payment_id = $2, paid_at = now()
 where id = $1 and status in ('pending', 'awaiting_payment', 'failed')
 returning id`,
 [order.id, pay.id],
 );
 if (flipped.rowCount === 1) {
 await enqueueJob(tx, "fulfill-order", { orderId: order.id }); // emails, provisioning - outside the request
 }

 if (pay.checkoutSessionId) await linkSubscriptionFromSession(tx, pay.checkoutSessionId);
}
```

`amount_total` must be the amount from the **session** (after discounts), which you saved when you created the session - not a recomputed cart.

### Subscriptions: re-fetch, then mirror

Webhook `data` is slim and events can arrive out of order. For anything subscription-related, re-read the subscription and write its current state. This converges no matter the order.

```ts
async function linkSubscriptionFromSession(tx, checkoutSessionId: string) {
 const session = await yovo("GET", `/checkout/sessions/${checkoutSessionId}`);
 if (session.mode !== "subscription" || !session.subscription) return;
 const accountId = session.metadata?.account_id;
 if (accountId) {
 await tx.query(
 `insert into billing_accounts (account_id, yovo_customer_id, yovo_subscription_id)
 values ($1, $2, $3)
 on conflict (account_id) do update set yovo_customer_id = excluded.yovo_customer_id,
 yovo_subscription_id = excluded.yovo_subscription_id`,
 [accountId, session.customer, session.subscription],
 );
 }
 await syncSubscription(tx, session.subscription, { paid: true }); // first period paid via payment.paid
}

async function syncSubscription(tx, subscriptionId: string, opts: { paid?: boolean } = {}) {
 const sub = await yovo("GET", `/subscriptions/${subscriptionId}`); // snake_case REST object
 const account =
 (await tx.one("select * from billing_accounts where yovo_subscription_id = $1", [sub.id])) ??
 (await tx.one("select * from billing_accounts where yovo_customer_id = $1", [sub.customer])) ??
 (sub.metadata?.account_id
 ? await tx.one("select * from billing_accounts where account_id = $1", [sub.metadata.account_id])
 : null);
 if (!account) return; // not linked yet; the later payment.paid / subscription event will link it

 const periodEnd = sub.current_period_end ? new Date(sub.current_period_end * 1000) : null;
 await tx.query(
 `update billing_accounts
 set yovo_subscription_id = $2, subscription_status = $3, cancel_at_period_end = $4,
 paid_through = case when $5 and $6::timestamptz is not null
 then greatest(coalesce(paid_through, 'epoch'), $6::timestamptz)
 else paid_through end
 where account_id = $1`,
 [account.account_id, sub.id, sub.status, sub.cancel_at_period_end, Boolean(opts.paid), periodEnd],
 );

 if (sub.status === "canceled") {
 // Already-paid time is kept by paid_through; to cut access immediately instead,
 // set paid_through = now() here.
 }
}

async function revokeSubscription(tx, subscriptionId: string) {
 await tx.query(
 "update billing_accounts set paid_through = least(coalesce(paid_through, now()), now()) where yovo_subscription_id = $1",
 [subscriptionId],
 );
}
```

Why this shape:

- `paid_through` only moves **forward** on paid signals (`greatest(...)`), so a duplicate or late `invoice.paid` cannot shorten access, and `subscription.updated` (no `paid`) cannot extend it.
- `payment.paid` (checkout signup) and `invoice.paid` for the same period both set the same `paid_through` - harmless if both arrive.
- An unknown subscription (event arrives before you linked it) is a no-op, not an error; the linking event will run `syncSubscription` again.
- To make the link robust, create the yovo customer **before** checkout (`POST /customers` with `metadata.account_id`), store `cus_…`, and pass `customer` on the session. Then every subscription can be matched by `customer` from day one. See `yovo-billing`.

### Refunds and disputes

```ts
async function onRefundUpdated(tx, refund) {
 if (refund.status !== "succeeded") return; // pending/failed: no change to access
 const pay = await yovo("GET", `/payments/${refund.paymentId}`);
 const status = pay.status === "refunded" ? "refunded" : "partially_refunded";
 await tx.query("update orders set status = $2 where yovo_payment_id = $1", [refund.paymentId, status]);
 // revoke digital goods / restock per your policy
}

async function flagDispute(tx, paymentId: string) {
 await tx.query("update orders set status = 'disputed' where yovo_payment_id = $1", [paymentId]);
 await alertOps("chargeback opened", { paymentId });
}
```

## Python (same logic, sketch)

```python
def handle_yovo_event(event: dict) -> None:
    with db.transaction() as tx:
        if not tx.execute(
            "insert into yovo_events (id, type) values (%s, %s) on conflict (id) do nothing returning id",
            (event["id"], event["type"]),
        ).fetchone():
            return  # duplicate
        data = event["data"]
        match event["type"]:
            case "payment.paid":
                on_payment_paid(tx, data)
            case "payment.failed":
                set_order_status(tx, data, "failed")
            case (
                "subscription.created"
                | "subscription.updated"
                | "subscription.canceled"
                | "subscription.paused"
                | "subscription.resumed"
            ):
                sync_subscription(tx, data["id"])
            case "invoice.paid":
                sync_subscription(tx, data["subscriptionId"], paid=True)
            case "invoice.uncollectible":
                revoke_subscription(tx, data["subscriptionId"])
            case _:
                pass  # ignore unknown types
```

## Success / return page

The page the shopper lands on is UI only:

```ts
// GET /checkout/done?session_id=cs_…
const order = await db.one("select status from orders where yovo_checkout_session_id = $1", [sessionId]);
if (order?.status === "paid") renderReceipt();
else renderConfirming(); // poll your own API every few seconds; the webhook will flip the status
```

If you must fall back to yovo (webhook delayed), you may `GET /checkout/sessions/{id}` and, **only if** `payment_status === "paid"`, call the **same** idempotent `onPaymentPaid` logic (with the session's `payment` id). Never write a second, different grant path.

## Reconciliation job

Webhooks can be missed during your own outages. Run a periodic job (hourly/daily):

```ts
// Replays anything you have not processed, using the same handler.
for await (const ev of listAll("/events", { type: "payment.*,invoice.*,subscription.*,refund.*", "created[gte]": sinceUnix })) {
 await handleYovoEvent(ev); // dedupe makes this safe
}
```

Events are retained for 30 days. Events API envelopes use `created` instead of `createdAt`; `data` is identical. See `endpoints-and-events-api.md`.
