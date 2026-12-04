---
type: llm
focus: { source: file, path: app/api/checkout/embedded/route.ts }
---

PASS if all of the following hold:
- Creates a session with `ui_mode: "embedded"` and `return_url` (and does NOT send `success_url`).
- Returns `clientSecret` / `client_secret` (and never returns `YOVO_SECRET_KEY`).

FAIL if `success_url` is sent on an embedded session or if `sk_` is exposed to the client.
