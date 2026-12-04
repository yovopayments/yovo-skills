---
type: llm
focus: { source: file, path: lib/yovo.ts }
---

PASS if all of the following hold in `lib/yovo.ts`:
- Reads `YOVO_SECRET_KEY` and `YOVO_PUBLISHABLE_KEY` from `process.env` (never hardcoded).
- Sends **both** `X-Publishable-Key` and `X-Secret-Key` (or `Authorization: Bearer`) on every request.
- Selects `https://pay.yovo.de/v1` for `sk_live_` and `https://pay-sandbox.yovo.de/v1` for `sk_test_`.
- Sends `Yovo-Version` (`2026-11-19`) and supports passing `Idempotency-Key`.

FAIL if `X-Publishable-Key` is omitted, if the host is hardcoded to only one environment, or if keys use a public prefix like `NEXT_PUBLIC_`.
