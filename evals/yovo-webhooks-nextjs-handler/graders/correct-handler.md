---
type: llm
focus: { source: file, path: app/api/webhooks/yovo/route.ts }
---

PASS if all of the following hold:
- Reads the raw body with `await req.text()` (never `req.json()` before verifying).
- Verifies `Yovo-Signature` (`t=<unix>,v1=<hex>`) using HMAC-SHA256 over `${t}.${raw}` with constant-time comparison (`timingSafeEqual`) and replay tolerance (~300s), returning HTTP `400` on invalid signatures.
- Fulfills on `event.type === "payment.paid"` (NOT `checkout.session.completed`).
- Reads `event.data` directly (no `event.data.object` wrapper) using camelCase fields (`checkoutSessionId`, `metadata`).
- Deduplicates on `event.id` (`evt_…`) and ignores unknown event types with HTTP `200`.

FAIL if `req.json()` is used before signature verification, if `checkout.session.completed` triggers fulfillment, or if `data.object` is assumed.
