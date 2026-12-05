---
type: llm
focus: { source: file, path: components/YovoEmbeddedCheckout.tsx }
---

PASS if all of the following hold:
- Uses `loadYovo` from `@yovopayments/checkout`, calls `initEmbeddedCheckout`, mounts into a DOM ref, and cleans up with `destroy()` on unmount.
- Treats `complete` as UI-only (does NOT grant access or mark the order paid in the browser).
- Never references `YOVO_SECRET_KEY` or `sk_`.

FAIL if secret keys appear in the component or if `on("complete")` directly fulfills the order.
