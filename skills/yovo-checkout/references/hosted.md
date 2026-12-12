# Hosted checkout

The shopper is redirected to a yovo page, pays, and is sent back to your `success_url`. You write: one server route that creates the session and redirects, one success page, one webhook handler.

```text
[Pay button] → POST /api/checkout (your server)
 → POST /v1/checkout/sessions → { id: cs_…, url }
 → 303 redirect to url
[yovo page] shopper pays (card, 3DS, wallet, bank) → redirect to success_url?session_id=cs_…
[Webhook] payment.paid → fulfill (yovo-webhooks)
[Success page] read YOUR order status → "Thanks" or "Confirming…"
```

## Next.js (App Router)

```ts
// app/api/checkout/route.ts
import { NextResponse } from "next/server";
import { yovo } from "@/lib/yovo";
import { createPendingOrder, attachSession } from "@/lib/orders";

export async function POST(req: Request) {
 const { cartId } = await req.json();
 const order = await createPendingOrder(cartId); // your DB: status 'pending', items, amount

 const session = await yovo(
 "POST",
 "/checkout/sessions",
 {
 mode: "payment",
 line_items: order.items.map((i) => ({
 name: i.name,
 amount: i.unitAmountMinor, // integer minor units
 currency: "eur",
 quantity: i.quantity,
 })),
 success_url: `${process.env.APP_URL}/checkout/done?session_id={CHECKOUT_SESSION_ID}`,
 cancel_url: `${process.env.APP_URL}/cart`,
 customer_email: order.email ?? undefined,
 locale: "en", // optional — en|de|pl|es (or BCP-47); stamps ?locale= on session.url (overridable)
 metadata: { order_id: order.id },
 },
 { idempotencyKey: `order-${order.id}-checkout` },
 );

 await attachSession(order.id, session.id, session.amount_total, session.currency);
 return NextResponse.json({ url: session.url }); // client does window.location.assign(url)
}
```

Client:

```tsx
"use client";
export function PayButton({ cartId }: { cartId: string }) {
 const [busy, setBusy] = useState(false);
 return (
 <button
 disabled={busy}
 onClick={async () => {
 setBusy(true);
 const res = await fetch("/api/checkout", { method: "POST", body: JSON.stringify({ cartId }) });
 const { url } = await res.json();
 window.location.assign(url);
 }}
 >
 {busy ? "Redirecting…" : "Pay"}
 </button>
 );
}
```

(With a plain HTML form you can instead `return NextResponse.redirect(session.url, 303)`.)

Success page:

```tsx
// app/checkout/done/page.tsx
export default async function Done({ searchParams }: { searchParams: Promise<{ session_id?: string }> }) {
 const { session_id } = await searchParams;
 const order = session_id ? await getOrderBySessionId(session_id) : null;
 if (!order) return <p>We could not find this order.</p>;
 if (order.status === "paid") return <Receipt order={order} />;
 if (order.status === "awaiting_payment") return <p>Payment is processing. We will email you when it clears.</p>;
 return <ConfirmingPoller orderId={order.id} />; // polls your own API until the webhook marks it paid
}
```

## Express

```ts
app.post("/checkout", express.json(), async (req, res) => {
 const order = await createPendingOrder(req.body.cartId);
 const session = await yovo("POST", "/checkout/sessions", {
 line_items: [{ product: order.productId, quantity: 1 }],
 success_url: `${APP_URL}/checkout/done?session_id={CHECKOUT_SESSION_ID}`,
 cancel_url: `${APP_URL}/cart`,
 metadata: { order_id: order.id },
 }, { idempotencyKey: `order-${order.id}-checkout` });
 await attachSession(order.id, session.id, session.amount_total, session.currency);
 res.redirect(303, session.url);
});
```

## Python (FastAPI)

```python
@app.post("/checkout")
def checkout(body: CartIn):
 order = create_pending_order(body.cart_id)
 session = yovo(
 "POST", "/checkout/sessions",
 json={
 "mode": "payment",
 "line_items": [{"product": order.product_id, "quantity": 1}],
 "success_url": f"{APP_URL}/checkout/done?session_id={{CHECKOUT_SESSION_ID}}",
 "cancel_url": f"{APP_URL}/cart",
 "metadata": {"order_id": order.id},
 },
 idempotency_key=f"order-{order.id}-checkout",
 )
 attach_session(order.id, session["id"], session["amount_total"], session["currency"])
 return RedirectResponse(session["url"], status_code=303)
```

In f-strings, `{CHECKOUT_SESSION_ID}` must be written `{{CHECKOUT_SESSION_ID}}` so Python leaves the braces for yovo.

## Behavior to know

- After a successful payment the session `url` is single-use; reusing it shows a completed page.
- `success_url` loading means "the shopper came back", nothing more. It is guessable and can load before money settles (bank transfer: `status: complete`, `payment_status: processing`).
- `cancel_url` (optional) is where the "back" link on the hosted page goes. Leaving the page does not expire the session; it expires at `expires_at`, or when you call expire.
- `customer_email` prefills **and locks** the email field. Pass `customer: "cus_…"` instead when the shopper is a known customer (see `yovo-billing` → `catalog-and-customers.md`).
- The hosted page uses your default **hosted** checkout style unless you pass `style` (see `checkout-styles.md`).

## Expire a stale session

```http
POST {API_BASE}/checkout/sessions/cs_…/expire
```

Returns the session with `status: "expired"` and fires `checkout.session.expired`. Expiring an already expired session is a no-op. You cannot expire a session whose payment is `processing` or `paid` (`400`) - refund instead.

## Showing state without webhooks (fallback only)

`GET /checkout/sessions/{id}` → check `payment_status`. If (and only if) it is `paid`, you may run the **same** idempotent fulfillment function the webhook uses. Prefer reading your own DB.
