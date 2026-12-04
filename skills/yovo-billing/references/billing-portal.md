# Billing portal

A yovo-hosted page where **one customer** updates their card, cancels, views and downloads invoices, and retries failed renewals - so you do not build those screens. Your server mints a short-lived link; the customer never sees your keys.

## Mint and redirect

```ts
// POST /api/billing/portal (your route; requires a signed-in user)
const account = await requireAccount(req);
if (!account.yovoCustomerId) return Response.json({ error: "No billing account" }, { status: 400 });

const portal = await yovo("POST", "/billing_portal/sessions", {
 customer: account.yovoCustomerId,
 return_url: `${APP_URL}/settings/billing`,
 // configuration: { cancel_subscription: false, update_payment_method: true, invoice_history: true },
});
return Response.json({ url: portal.url }); // client: window.location.assign(url)
```

Response:

```json
{
 "id": "…",
 "object": "billing_portal.session",
 "customer": "cus_…",
 "url": "https://billing.yovo.de/b/…",
 "return_url": "https://app.example/settings/billing",
 "expires_at": 1710001800,
 "created": 1710000000
}
```

## Security rules

- The link is valid for **30 minutes** and anyone holding it can act as that customer. Mint when the user clicks, redirect immediately.
- Never email it, cache it, store it, or render it into a page that stays open.
- Only mint for the `cus_…` that belongs to the **signed-in** user. The portal trusts your server on identity.
- Expired links show an expiry page with a way back to `return_url`; mint a new one.

## Configuration

Everything is on by default. Turn features off per session:

| Flag | Controls |
| --- | --- |
| `cancel_subscription` | Cancel button |
| `update_payment_method` | Add, replace, remove saved cards |
| `invoice_history` | Invoice list, detail, PDF download |

Example: `cancel_subscription: false` when cancellation must go through support or a retention flow. Installment plans can never be canceled from the portal.

## You still learn from webhooks

The portal does not call your server. Changes arrive as normal events:

| Customer action | Event |
| --- | --- |
| Cancels | `subscription.canceled` (or `subscription.updated` for a period-end cancel) |
| Changes card on a subscription | `subscription.updated` (+ `payment_method.attached`) |
| Retries a failed invoice successfully | `invoice.paid` |

Landing on `return_url` means nothing on its own; re-read state from your DB (kept fresh by webhooks).
