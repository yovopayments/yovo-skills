# Node.js / TypeScript SDK (`@yovopayments/node`)

Requires Node.js 18+. Install with `npm i @yovopayments/node`. If the package cannot be resolved, use the raw HTTP client in `references/authentication.md`.

## Setup

```ts
// lib/yovo.ts - server only
import Yovo from "@yovopayments/node";

export const yovo = new Yovo(process.env.YOVO_SECRET_KEY!, {
  publishableKey: process.env.YOVO_PUBLISHABLE_KEY, // sent as X-Publishable-Key (required by /v1)
  // apiVersion: "2026-11-19" (default)
  // timeout: 80000 (ms)
  // maxNetworkRetries: 2
});
```

- Always pass `publishableKey` — `/v1` requires both `X-Publishable-Key` and `X-Secret-Key`.
- Host is inferred automatically from the secret key (`sk_test_` → sandbox, `sk_live_` → live).
- **camelCase in, camelCase out.** Request params are converted to `snake_case` on the wire; responses are converted to `camelCase` (`session.clientSecret`, `session.paymentStatus`).
- **Metadata casing caveat:** `@yovopayments/node` converts keys deeply, including inside `metadata` (`{ orderId: "123" }` becomes `order_id` on the wire and `orderId` when read back). Use single-word lowercase keys (`order`, `account`) if non-Node services read the same metadata.
- Pass `{ idempotencyKey }` as the final options argument on create/mutate calls.

## Example: hosted checkout session

```ts
import Yovo from "@yovopayments/node";

const yovo = new Yovo(process.env.YOVO_SECRET_KEY!, {
  publishableKey: process.env.YOVO_PUBLISHABLE_KEY,
});

const session = await yovo.checkout.sessions.create(
  {
    uiMode: "hosted",
    mode: "payment",
    lineItems: [{ name: "Weekend workshop", amount: 4900, currency: "eur", quantity: 1 }],
    successUrl: "https://shop.example/thanks?session_id={CHECKOUT_SESSION_ID}",
    cancelUrl: "https://shop.example/cart",
    metadata: { order: "123" },
  },
  { idempotencyKey: "order-123-checkout" },
);
// redirect shopper to session.url
```

For embedded checkout, set `uiMode: "embedded"` and `returnUrl` (never `successUrl`), then mount `session.clientSecret` with `@yovopayments/checkout` (`yovo-checkout` → `references/embedded.md`).

## Webhooks

Verify on the **raw** request body (`string | Buffer`), before JSON parsing:

```ts
import Yovo, { SignatureVerificationError } from "@yovopayments/node";

const yovo = new Yovo(process.env.YOVO_SECRET_KEY!, {
  publishableKey: process.env.YOVO_PUBLISHABLE_KEY,
});

export function parseYovoWebhook(rawBody: string | Buffer, sigHeader: string) {
  try {
    return yovo.webhooks.constructEvent(
      rawBody,
      sigHeader,
      process.env.YOVO_WEBHOOK_SECRET!,
      300, // tolerance seconds (default 300)
    );
  } catch (err) {
    if (err instanceof SignatureVerificationError) {
      throw err; // return HTTP 400
    }
    throw err;
  }
}
```

## Errors

Catch `APIError` (or base `YovoError`) from `@yovopayments/node`:

```ts
import { APIError } from "@yovopayments/node";

try {
  // await yovo.checkout.sessions.create(...)
} catch (err) {
  if (err instanceof APIError) {
    console.error("yovo error", err.statusCode, err.code, err.message);
  }
  throw err;
}
```

## Resources

| Resource | Methods |
| --- | --- |
| `yovo.checkout.sessions` | `create(params, opts)`, `retrieve(id, params?)`, `expire(id, opts)` |
| `yovo.customers` | `create(params, opts)`, `retrieve(id)`, `update(id, params)`, `list(params?)` |
| `yovo.products` | `create(params, opts)`, `retrieve(id)`, `list(params?)` |
| `yovo.subscriptions` | `create(params, opts)`, `retrieve(id)`, `list(params?)`, `update(id, params)`, `cancel(id, { cancelAtPeriodEnd })`, `pause(id)`, `resume(id)` |
| `yovo.payments` | `retrieve(id)`, `list(params?)` |
| `yovo.refunds` | `create(paymentId, params?, opts?)`, `retrieve(id)` |
| `yovo.invoices` | `retrieve(id)`, `list(params?)`, `pay(id, opts?)`, `pdf(id)` |
| `yovo.paymentMethods` | `list({ customer })`, `retrieve(id)`, `detach(id)` |
| `yovo.billingPortal.sessions` | `create(params)` |
| `yovo.webhookEndpoints` | `create(params, opts?)`, `retrieve(id)`, `update(id, params)`, `list(params?)`, `del(id)` |
| `yovo.promotionCodes` | `create(params, opts?)`, `retrieve(id)`, `list(params?)` |
| `yovo.webhooks` | `constructEvent(rawBody, sigHeader, secret, toleranceSeconds?)` |

Not in `@yovopayments/node` yet — call over HTTP (`references/authentication.md`): `DELETE /customers/{id}`, `POST /subscriptions/{id}/preview`, `GET /refunds`, `PATCH /promotion_codes/{id}`, `/checkout/styles`, `/events` + `/events/{id}/resend`, `POST /webhook_endpoints/{id}/test`.
