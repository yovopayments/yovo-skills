# Saving a card without charging (`mode: "setup"`)

Use a setup session to vault a payment method for later: "add a card", "update card for my subscription", or collecting a card before an API-created subscription. Nothing is charged.

## Create

Hosted:

```ts
const session = await yovo("POST", "/checkout/sessions", {
 mode: "setup",
 customer: account.yovoCustomerId, // required for setup
 success_url: `${APP_URL}/billing?setup=done&session_id={CHECKOUT_SESSION_ID}`,
 metadata: { account_id: account.id, purpose: "update_card" },
}, { idempotencyKey: `acct-${account.id}-setup-${attemptId}` });
// redirect to session.url
```

Embedded: same body with `ui_mode: "embedded"` and `return_url` instead of `success_url`, then mount the `client_secret` exactly like a payment (`embedded.md`). Passing `customer` shows that customer's saved cards in the component.

Rules:

- `customer` (`cus_…`) is required. Create/look it up first (`yovo-billing` → `catalog-and-customers.md`).
- No `line_items`.
- `attemptId` should be stable per user action (e.g. a row you created for this "update card" attempt) so retries reuse the session.

## Result

- The card is saved as a payment method (`pm_…`) on the customer and `payment_method.attached` fires with `data.id = pm_…`, `data.customer = cus_…`, and `data.card` (brand, last4, expiry).
- There is **no** `payment.paid` for setup sessions.
- `checkout.session.completed` fires when the shopper finishes (UI clock).

## Use the saved card

Make it the card for an existing subscription (renewals charge it):

```http
PATCH {API_BASE}/subscriptions/sub_…
Content-Type: application/json

{ "default_payment_method": "pm_…" }
```

The payment method must belong to the subscription's customer. The change applies from the next invoice.

If a renewal already failed (`past_due`), retry it right away after the card update:

```http
POST {API_BASE}/invoices/inv_…/pay
Idempotency-Key: inv_…-retry-after-card-update
```

Grant on the resulting `invoice.paid`, not on this response.

Or start a new subscription with it (server-side, no checkout): `POST /subscriptions` with `customer` + `default_payment_method` (`yovo-billing` → `subscriptions.md`).

## Find saved cards

```http
GET {API_BASE}/payment_methods?customer=cus_…
```

Simplest alternative for customers managing their own cards: the billing portal (`yovo-billing` → `billing-portal.md`) handles add/replace/remove and updates subscriptions for you.
