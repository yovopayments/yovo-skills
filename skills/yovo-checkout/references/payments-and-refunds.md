# Payments, refunds, disputes

## Payments (`pay_…`)

Created by yovo when a shopper pays a session or a subscription invoice is collected. Read-only via API.

```http
GET {API_BASE}/payments/pay_…
```

```json
{
 "id": "pay_…", "object": "payment", "status": "paid",
 "amount": 4900, "currency": "eur",
 "customer": "cus_…", "checkout_session": "cs_…",
 "metadata": { "order_id": "order_123" },
 "created": 1710000400
}
```

| `status` | Meaning |
| --- | --- |
| `processing` | Money in flight (bank transfer, authorization, refund settling) |
| `paid` | Funds final. Stays `paid` after a **partial** refund. |
| `refunded` | Fully refunded |
| `disputed` | Chargeback in progress or lost; cannot be refunded |
| `failed` | Attempt failed; a retry is a new payment |
| `cancelled` | Cancelled before settling |

`GET /payments` filters: `customer`, `status`, `checkout_session`, `created[...]`; paginate with `limit` + `starting_after`.

Common uses: receipts, admin/support views, reconciliation, "waiting for bank transfer" screens.

## Refunds (`re_…`)

```http
POST {API_BASE}/payments/pay_…/refund
Idempotency-Key: order-123-refund-1
Content-Type: application/json

{ "amount": 1000, "reason": "CUSTOMER_REQUEST" }
```

```json
{ "id": "re_…", "object": "refund", "payment": "pay_…", "amount": 1000, "currency": "eur",
 "status": "pending", "reason": "CUSTOMER_REQUEST", "failure_reason": null, "created": 1710100000 }
```

- **Always send `Idempotency-Key`**, derived from your own refund record (`order-123-refund-1`, `-2`, …). A retried request without one is a second real refund.
- Omit `amount` to refund the remaining balance. Partial refunds leave the rest refundable later.
- `reason`: `CUSTOMER_REQUEST` (default), `RETURN`, `DUPLICATE`, `FRAUD`, `OTHER` (case-insensitive; for reporting).
- One refund at a time per payment: a second request while one is `pending` → `409 conflict`. Queue it and retry after `refund.updated`.
- Refunding more than remains, or a `disputed` payment → `400 invalid_request`.
- Refunds settle **asynchronously**: `pending` → `succeeded` or `failed` (with `failure_reason`). Do not tell the customer "refunded" until `succeeded`.

| Route | Does |
| --- | --- |
| `GET /refunds/{id}` | Retrieve (poll until `status` leaves `pending` if you don't use webhooks) |
| `GET /refunds` | List, filters `payment`, `status`, `created[...]` |

Events: `refund.created` / `refund.updated` (refund object), `payment.refunded` / `payment.refund.updated` (payment + `refundedAmount` total). See `yovo-webhooks` → `event-catalog.md`.

### Refund flow in an admin tool

```ts
async function refundOrder(orderId: string, amountMinor?: number) {
 const order = await db.orders.get(orderId);
 if (!order.yovo_payment_id) throw new Error("Order was never paid");
 const n = (await db.refunds.countFor(orderId)) + 1;
 const local = await db.refunds.insert({ order_id: orderId, n, amount: amountMinor ?? null, status: "requested" });

 const refund = await yovo("POST", `/payments/${order.yovo_payment_id}/refund`,
 amountMinor ? { amount: amountMinor, reason: "CUSTOMER_REQUEST" } : { reason: "CUSTOMER_REQUEST" },
 { idempotencyKey: `order-${orderId}-refund-${n}` });

 await db.refunds.update(local.id, { yovo_refund_id: refund.id, status: refund.status }); // pending
 // final status arrives via refund.updated webhook
}
```

Canceling a subscription does **not** refund the current period. If you owe money back, refund the relevant payment explicitly.

## Disputes (chargebacks)

A shopper can dispute a payment with their bank. That is not a refund:

- `payment.dispute.created` → flag the order, alert ops, decide whether to suspend access. `data`: `{ id, object: "dispute", payment: "pay_…", status, amount, currency, reason }`.
- `payment.dispute.closed` → outcome in `status`; restore or finalize.
- Payment status becomes `disputed`; it cannot be refunded.
- Evidence submission is done in the yovo dashboard; there is no dispute API.
