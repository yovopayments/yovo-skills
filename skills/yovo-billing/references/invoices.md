# Invoices (renewals and dunning)

Every subscription period produces an invoice (`inv_…`). It is what you reconcile and what the customer downloads as a PDF.

## Object

```json
{
 "id": "inv_…",
 "object": "invoice",
 "status": "paid",
 "subscription": "sub_…",
 "customer": "cus_…",
 "amount_due": 2900,
 "currency": "eur",
 "due_at": 1712592000,
 "paid_at": 1712592140,
 "metadata": {},
 "created": 1712505600
}
```

Treat `status === "paid"` as paid and anything else as not paid; drive state from `invoice.*` events rather than polling statuses.

## Events and actions

| Event | Do |
| --- | --- |
| `invoice.created` | Nothing (optional "upcoming charge" notice) |
| `invoice.paid` | Extend access through the new period (`GET /subscriptions/{subscriptionId}` → `current_period_end`) |
| `invoice.payment_failed` | Email the customer: payment failed, update card (link to billing portal). yovo retries automatically. |
| `invoice.uncollectible` | Retries exhausted → revoke access |
| `invoice.voided` | Cancelled before collection → do not grant |

Webhook `data` for invoices is `{ id, subscriptionId, customerId: null, amount, currency, metadata: {} }` - map to your account via `subscriptionId`.

## Routes

| Route | Does |
| --- | --- |
| `GET /invoices` | List; filters `customer`, `subscription`, `status`, `created[...]`; paginate `starting_after` (`inv_…`) |
| `GET /invoices/{id}` | Retrieve |
| `GET /invoices/{id}/pdf` | PDF bytes (`application/pdf`) |
| `POST /invoices/{id}/pay` | Collect now (subscription invoices only) |

## Invoice history page

```ts
const { data: invoices } = await yovo("GET", "/invoices", undefined, { query: { customer: account.yovoCustomerId, limit: 24 } });
// render date (created), amount_due/100, currency, status, and a "Download" link to YOUR route below
```

Proxy PDFs through your server (the API needs your secret key):

```ts
// GET /billing/invoices/:id/pdf (your route; check the invoice belongs to the signed-in account!)
const inv = await yovo("GET", `/invoices/${id}`);
if (inv.customer !== account.yovoCustomerId) return new Response("Not found", { status: 404 });
const pdf = await yovo("GET", `/invoices/${id}/pdf`); // ArrayBuffer with the client from the hub skill
return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${id}.pdf"` } });
```

Or skip all of this and use the billing portal (`billing-portal.md`), which includes invoice history and PDFs.

## Retry after a card update

When a renewal failed and the customer just fixed their card, collect immediately instead of waiting for the next automatic retry:

```http
POST {API_BASE}/invoices/inv_…/pay
Idempotency-Key: inv_…-retry-1
```

- Works on past-due invoices and revives uncollectible ones.
- Response: the invoice plus `collection_attempted: true|false`. **Do not grant from this response** - the charge can still be asynchronous. Wait for `invoice.paid`.
- Already being collected (by you or the retry schedule) → `409 conflict`, nothing charged twice.

Find the invoice to retry: `GET /invoices?subscription=sub_…` and pick the newest one that is not `paid`.

## Dunning flow (recommended)

```text
invoice.payment_failed → mark account "payment_issue", email with portal link, show in-app banner
 customer updates card (portal or setup session + PATCH default_payment_method)
 → optional: POST /invoices/{id}/pay to retry now
invoice.paid → clear banner, extend paid_through
invoice.uncollectible → revoke paid features, keep data, offer resubscribe
```
