---
type: llm
focus: { source: response }
---

PASS if the audit report identifies all of these issues with `file:line` references and does not modify the file:
1. Secret key leaked via `NEXT_PUBLIC_YOVO_SECRET_KEY` (and using the API secret key instead of `YOVO_WEBHOOK_SECRET`).
2. Body parsed with `req.json()` and re-stringified instead of verifying raw bytes, plus missing `t=<unix>,v1=<hex>` parsing, replay-window check, and constant-time comparison.
3. Granting access on `checkout.session.completed` instead of `payment.paid`.
4. Missing durable event deduplication on `event.id` (`evt_…`).

FAIL if any of these critical/high bugs is missed or if the agent edits files instead of running read-only.
