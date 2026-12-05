# Embedded checkout (`@yovopayments/checkout`)

Same Checkout Session, mounted into a `<div>` on your page instead of a redirect. Card fields, 3-D Secure, and wallets still run inside yovo's component. Fulfillment is unchanged: `payment.paid` webhook.

## Availability check (do this first)

```bash
npm view @yovopayments/checkout version
```

If this fails, the loader is not publicly available yet. Do not add the dependency; implement hosted checkout instead (`hosted.md`) and tell the user embedded checkout requires the `@yovopayments/checkout` package from yovo. If the user already has the package or a vendored shell from yovo, continue.

## 1. Server: create an embedded session

```ts
// POST /api/checkout/embedded - server only
const session = await yovo("POST", "/checkout/sessions", {
 ui_mode: "embedded",
 mode: "payment",
 line_items: [{ product: "prod_…", quantity: 1 }],
 return_url: `${APP_URL}/checkout/done?session_id={CHECKOUT_SESSION_ID}`, // embedded uses return_url
 customer: account.yovoCustomerId ?? undefined, // optional; shows saved cards
 metadata: { order_id: order.id },
}, { idempotencyKey: `order-${order.id}-checkout-embedded` });

await attachSession(order.id, session.id, session.amount_total, session.currency);
return Response.json({
 clientSecret: session.client_secret,
 returnUrl: session.return_url,
 sessionId: session.id,
});
```

- `return_url` is required for embedded; `success_url` is rejected (`400`, `param: "success_url"`).
- The response has `url: null` and a `client_secret`.
- Browser calls the component makes are CORS-allowed only for the **origin of `return_url`**. Host the checkout page on that same origin.

## What the browser may hold

| Value | In browser? | Notes |
| --- | --- | --- |
| `client_secret` | Yes | Opens this one session. Don't log it, put it in shareable URLs, or cache it. |
| `pk_…` | Yes | Selects test/live bundle. Identifies only. |
| `sk_…` | **Never** | |

## 2. Browser: mount

```ts
import { loadYovo } from "@yovopayments/checkout";

const { clientSecret, returnUrl } = await fetch("/api/checkout/embedded", { method: "POST", body: JSON.stringify({ cartId }) }).then((r) => r.json());

const yovoJs = await loadYovo(PUBLISHABLE_KEY); // pk_test_… / pk_live_…
const checkout = await yovoJs.initEmbeddedCheckout({
 clientSecret,
 returnUrl, // must equal the session's return_url
 customerEmail: user?.email, // optional prefill
 // locale: "de", // optional: "en" | "de" | "pl" (or BCP-47). Omit to auto-detect.
 // redirectOnCompletion: "never", // stay on page and render success yourself
});

checkout.on("ready", () => hideSkeleton());
checkout.on("change", ({ phase, canPay }) => setStep(phase, canPay));
checkout.on("complete", ({ sessionId }) => showConfirming(sessionId)); // UI only!
checkout.on("error", ({ message }) => showError(message));
checkout.on("cancel", () => backToCart());

checkout.mount("#checkout"); // selector or HTMLElement
// later: checkout.destroy() when leaving the step
```

`initEmbeddedCheckout` options:

| Option | Required | Meaning |
| --- | --- | --- |
| `clientSecret` | Yes | From the session |
| `returnUrl` | Recommended | Same as session `return_url`; used for redirects after success and for 3DS/APM returns. `{CHECKOUT_SESSION_ID}` is replaced. |
| `redirectOnCompletion` | No | `"always"` (default): emit `complete`, then navigate to `returnUrl`. `"never"`: emit `complete` and stay mounted. |
| `customerEmail` | No | Prefill. If the session has no customer/email, the shopper enters it. |
| `locale` | No | UI language: `en` \| `de` \| `pl` (or BCP-47 like `de-DE`). When omitted: browser language → timezone/country → `en`. |
| `onComplete` / `onError` | No | Shortcuts for `on("complete")` / `on("error")` |

Sandbox vs live follows the publishable key passed to `loadYovo` (`pk_test_` / `pk_live_`).

`loadYovo(pk, { scriptUrl, styleUrl })` lets you point at a vendored shell (only when yovo gives you one); by default it loads from `https://js.yovo.de/v1/checkout.js` (live) or `checkout.sandbox.js` (test keys).

Methods: `mount(target)`, `unmount()`, `destroy()`, `on(type, handler)` → returns an unsubscribe function.

## Events are UI, not money

| Event | Payload | Use |
| --- | --- | --- |
| `ready` | `{ sessionId }` | Hide skeleton |
| `change` | `{ phase, canPay, email, waiverAccepted }` | Enable/disable your own UI |
| `complete` | `{ sessionId }` | Show "thanks, confirming…" |
| `error` | `{ message }` | Log, show retry |
| `cancel` | `{ message? }` | Return to cart |

`complete` can be spoofed, can fire before a bank transfer settles, and may never fire if the tab closes. **Grant only on the `payment.paid` webhook.**

## React component

```tsx
"use client";
import { useEffect, useRef, useState } from "react";
import { loadYovo } from "@yovopayments/checkout";

export function YovoEmbeddedCheckout(props: {
 clientSecret: string;
 returnUrl: string;
 publishableKey: string;
 onComplete?: (sessionId?: string | null) => void;
}) {
 const ref = useRef<HTMLDivElement>(null);
 const [error, setError] = useState<string | null>(null);

 useEffect(() => {
 let checkout: { destroy: () => void } | undefined;
 let cancelled = false;
 (async () => {
 const yovoJs = await loadYovo(props.publishableKey);
 const c = await yovoJs.initEmbeddedCheckout({
 clientSecret: props.clientSecret,
 returnUrl: props.returnUrl,
 });
 if (cancelled) return c.destroy();
 c.on("complete", ({ sessionId }) => props.onComplete?.(sessionId));
 c.on("error", ({ message }) => setError(message));
 c.mount(ref.current!);
 checkout = c;
 })().catch((e) => setError(String(e)));
 return () => {
 cancelled = true;
 checkout?.destroy();
 };
 }, [props.clientSecret]); // one mount per session

 return (
 <>
 {error && <p role="alert">{error}</p>}
 <div ref={ref} />
 </>
 );
}
```

Create a **new** session for each checkout attempt; do not reuse a `client_secret` after `complete`/expiry. In React Strict Mode the effect runs twice in dev - the `cancelled` guard and `destroy()` handle it.

## Page requirements

- **Same origin as `return_url`** (CORS). Different subdomain = different origin.
- **CSP:** allow the loader and payment frames. At minimum `script-src https://js.yovo.de`, `connect-src` and `frame-src` for the pay host matching your key mode (`https://pay-sandbox.yovo.de` or `https://pay.yovo.de`) and the card processor's checkout domains (Adyen: `https://checkoutshopper-test.adyen.com` for test, `https://checkoutshopper-live.adyen.com` for live), `style-src` for the loader stylesheet. If something does not render, read the browser console for CSP violations and add exactly the blocked origins.
- Don't wrap it in an `<iframe>` you control, and don't render it inside a `<form>` that submits on Enter.
- 3-D Secure and some payment methods leave the page and come back to `returnUrl`; your return page must handle arriving fresh (read order status from your DB).

## Styling

Embedded sessions use your default **embedded** checkout style; pass `style: "style_…"` on create for another one. Hosted styles cannot be used on embedded sessions. See `checkout-styles.md`.

## Change card on file (embedded setup)

Same component with `mode: "setup"` and `customer` - see `setup-mode.md`.
