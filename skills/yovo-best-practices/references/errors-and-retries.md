# Errors and retries

## One error shape

Every non-2xx `/v1` response is:

```json
{
 "object": "error",
 "ok": false,
 "status": 400,
 "code": "invalid_request",
 "message": "line_items is required.",
 "param": "line_items"
}
```

- Branch on `code` (stable). `message` is for humans and may change.
- `param` names the request field that failed (for example `line_items[0].quantity`, `return_url`, `metadata.order_id`). Use it to fix the request.
- `retry_after` (seconds) appears on `rate_limited` and `idempotency_in_progress`. `rate_limited` also sends a `Retry-After` header.
- `details` may carry extra context (for example supported `Yovo-Version` values).
- Log `Request-Id` (response header) with every error.

## Codes and what to do

| Status | `code` | Meaning | Action |
| --- | --- | --- | --- |
| 400 | `invalid_request` | Bad body/query/path, or object in the wrong state (expire a paid session, refund more than remains) | Fix the request using `param` + `message`. Do not retry unchanged. |
| 400 | `invalid_version` | Unknown `Yovo-Version` | Use `2026-11-19`. |
| 401 | `authentication_required` | Missing/invalid keys, or test and live keys mixed | Check both headers and that both keys are from the same environment. |
| 403 | `forbidden` | This key cannot call this route | Use a merchant-scoped key from Developer Tools. |
| 404 | `not_found` | Unknown id, or the id belongs to another merchant/environment | Check the id and that you are on the right environment (test ids do not exist in live). |
| 409 | `idempotency_conflict` | Same `Idempotency-Key`, different body or route | Bug in key derivation. Use a new key for a different operation. |
| 409 | `idempotency_in_progress` | Same key, first request still running | Wait `retry_after`, retry with the **same** key. |
| 409 | `conflict` | State conflict: refund already pending, invoice already being collected, active endpoint already uses that URL | `GET` current state, wait for the in-flight operation, then decide. |
| 429 | `rate_limited` | Too many requests | Sleep `retry_after`, then retry. |
| 500 | `internal_error` | Unexpected | Retry idempotent requests with backoff. |
| 503 | `unavailable` | Transient outage | Retry with backoff. |

## Retry policy

Retry only when it is safe:

- `GET`, `DELETE` → always safe to retry on 429/5xx/network errors.
- `POST`/`PATCH` → retry on 429/5xx/network errors **only if** you sent an `Idempotency-Key`. Reuse the same key on every attempt.
- Never retry 400/401/403/404/`idempotency_conflict` without changing something.

Suggested backoff: 0.5s, 1s, 2s (cap 3 attempts for user-facing calls, more for background jobs), honoring `retry_after` when present. The official SDKs retry 409/429/5xx twice by default (`maxNetworkRetries` / `max_network_retries`).

```ts
async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
 for (let i = 0; ; i++) {
 try {
 return await fn();
 } catch (err: any) {
 const retryable =
 err?.code === "rate_limited" ||
 err?.code === "idempotency_in_progress" ||
 (typeof err?.status === "number" && err.status >= 500) ||
 err?.name === "TypeError"; // fetch network failure
 if (!retryable || i >= attempts - 1) throw err;
 const wait = err?.retryAfter ? err.retryAfter * 1000 : 500 * 2 ** i;
 await new Promise((r) => setTimeout(r, wait));
 }
 }
}
```

## Common 400s and their fixes

| `param` / message | Cause | Fix |
| --- | --- | --- |
| `line_items` "is required" | Payment/subscription session without items | Add at least one line item (`setup` mode takes none). |
| `line_items` "exactly one line_item" | Subscription session with 2+ items | One recurring item per subscription session. |
| `line_items` "must share the same currency" | Mixed currencies | One currency per session. |
| `line_items[i]` "requires name and integer amount" | Float amount or missing name | Amount in integer minor units; or pass `product`. |
| `line_items[i].product` "must be a recurring product" | One-time product in `mode: subscription` (or vice versa) | Use a product whose `pricing.kind` matches the mode. |
| `success_url` "Use return_url for embedded checkout" | Embedded session sent `success_url` | Send `return_url` for `ui_mode: "embedded"`. |
| `return_url` "Use success_url for hosted checkout" | Hosted session sent `return_url` | Send `success_url` for hosted. |
| `…_url` "must be an absolute https URL" | Relative or `http://` URL | Absolute `https://` (plain `http://localhost` is allowed with test keys). |
| `promotion_code` | Unknown, expired, exhausted, or not applicable | Show "code not valid"; create session without it. |
| `allow_promotion_codes` | Sent together with `promotion_code`/`discounts` | Choose one mode. |
| `metadata.<key>` | Reserved key, too many keys, or too long | Max 50 keys, key ≤ 40 chars, value ≤ 500 chars; rename reserved keys. |
| `starting_after` | Cursor id not in that list | Restart pagination or use the last id you actually received. |
| `limit` | Outside 1–100 | Clamp to 1–100. |

## Webhook receivers

Your webhook endpoint is not `/v1`, but the same spirit applies: return `2xx` once you have verified and stored (or deduped) an event. Return `400` only for a bad signature. Do not return `4xx` because the order is in an unexpected state - that triggers retries that will never succeed. See the `yovo-webhooks` skill.
