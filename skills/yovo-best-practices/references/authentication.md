# Authentication, headers, idempotency, versioning

## Who calls `/v1`

Only the merchant's **server**. There is no OAuth and no browser-callable `/v1`. Shoppers never hold your keys; they get short-lived URLs or a per-session `client_secret`.

## Keys

| Key | Prefix | Where it may live | Purpose |
| --- | --- | --- | --- |
| Publishable | `pk_test_…` / `pk_live_…` | Server; may also be in the browser for embedded checkout | Identifies your API client |
| Secret | `sk_test_…` / `sk_live_…` | Server only, in a secret manager or server env var | Proves you own the client |
| Webhook signing secret | `whsec_…` | Server only | Verifies `Yovo-Signature` |

| Mode | Keys | Host |
| --- | --- | --- |
| Sandbox | `pk_test_…` / `sk_test_…` | `https://pay-sandbox.yovo.de/v1` |
| Live | `pk_live_…` / `sk_live_…` | `https://pay.yovo.de/v1` |

Sandbox and live have separate data and webhook endpoints. Mixing a test key with the live host (or the other way around) fails with `401 authentication_required`. Official SDKs and `@yovopayments/checkout` pick the host from the key prefix (`sk_test_` / `pk_test_` → sandbox, `sk_live_` / `pk_live_` → live).

## Headers on every request

```http
POST https://pay-sandbox.yovo.de/v1/checkout/sessions
X-Publishable-Key: pk_test_…
X-Secret-Key: sk_test_…
Yovo-Version: 2026-11-19
Idempotency-Key: order-123-create
Content-Type: application/json
```

| Header | Required | Notes |
| --- | --- | --- |
| `X-Publishable-Key` | Yes | Both keys are needed on every `/v1` call, including `GET`s. |
| `X-Secret-Key` | Yes | `Authorization: Bearer sk_…` is accepted as an alternative. |
| `Yovo-Version` | Recommended | Date pin for additive changes. Current: `2026-11-19`. Unknown value → `400 invalid_version`. Older pins such as `2026-08-16` are still accepted. |
| `Idempotency-Key` | On creates | See below. |
| `Content-Type: application/json` | On bodies | All request bodies are JSON. |

Every response carries a `Request-Id` header. Log it; support will ask for it.

## Idempotency

Retries happen: double clicks, network timeouts, job re-runs. Without a stable key, a retry creates a second session or, worse, a second refund.

- Same key + same body + same route → yovo returns the original response; nothing new is created.
- Same key + different body or route → `409 idempotency_conflict`. Do not "fix" this by retrying; you are reusing a key for a different operation.
- Same key while the first request is still running → `409 idempotency_in_progress` with `retry_after` seconds. Retry the **same** key after that delay.

Build the key from your own durable record, not from randomness at call time:

| Operation | Good key |
| --- | --- |
| Checkout session for order 123 | `order-123-checkout` |
| A changed cart for the same order | `order-123-checkout-v2` (new body → new key) |
| First refund on order 123 | `order-123-refund-1` |
| Customer for your user 42 | `user-42-customer` |
| Subscription add-on for account 42 | `acct-42-addon-seats` |

Send it on: `POST /checkout/sessions`, `POST /payments/{id}/refund`, `POST /subscriptions`, `POST /customers`, `POST /products`, `POST /invoices/{id}/pay`. It is harmless on other `POST`s.

## Versioning

- `/v1` is the URL contract. Breaking changes would ship as `/v2`.
- New optional fields and **new webhook event types** ship on `/v1` without notice. Code must ignore unknown fields and unknown event types.
- `GET /version` (no auth) returns `{ "versions": ["v1"] }` - useful as a connectivity probe.

## Environment variables (recommended names)

```bash
# Server only. Never prefix with NEXT_PUBLIC_, VITE_, REACT_APP_, EXPO_PUBLIC_.
YOVO_SECRET_KEY=sk_test_...
YOVO_PUBLISHABLE_KEY=pk_test_...
YOVO_WEBHOOK_SECRET=whsec_...
```

If an embedded checkout page needs the publishable key in the browser, expose **only** `pk_…` through the framework's public env mechanism (for example `NEXT_PUBLIC_YOVO_PUBLISHABLE_KEY`), or pass it from the server in the page props.

## Minimal client (no SDK)

TypeScript:

```ts
// lib/yovo.ts - server only
const SECRET = process.env.YOVO_SECRET_KEY!;
const BASE = SECRET.startsWith("sk_live_")
 ? "https://pay.yovo.de/v1"
 : "https://pay-sandbox.yovo.de/v1";

export class YovoApiError extends Error {
 constructor(
 public status: number,
 public code: string,
 message: string,
 public param?: string,
 public requestId?: string | null,
 public retryAfter?: number,
 ) {
 super(message);
 }
}

export async function yovo<T = any>(
 method: "GET" | "POST" | "PATCH" | "DELETE",
 path: string,
 body?: unknown,
 opts: { idempotencyKey?: string; query?: Record<string, string | number | undefined> } = {},
): Promise<T> {
 const url = new URL(BASE.replace(/\/$/, "") + path);
 for (const [k, v] of Object.entries(opts.query ?? {})) {
 if (v !== undefined) url.searchParams.set(k, String(v));
 }
 const res = await fetch(url, {
 method,
 headers: {
 "X-Publishable-Key": process.env.YOVO_PUBLISHABLE_KEY!,
 "X-Secret-Key": SECRET,
 "Yovo-Version": "2026-11-19",
 ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
 ...(opts.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey } : {}),
 },
 body: body !== undefined ? JSON.stringify(body) : undefined,
 });
 const requestId = res.headers.get("Request-Id");
 const isJson = res.headers.get("Content-Type")?.includes("application/json");
 const data = isJson ? await res.json() : await res.arrayBuffer();
 if (!res.ok) {
 const e = (data ?? {}) as any;
 throw new YovoApiError(res.status, e.code ?? "unknown", e.message ?? res.statusText, e.param, requestId, e.retry_after);
 }
 return data as T;
}
```

Python:

```python
# yovo_client.py - server only
import os
import httpx

SECRET = os.environ["YOVO_SECRET_KEY"]
BASE = (
    "https://pay.yovo.de/v1"
    if SECRET.startswith("sk_live_")
    else "https://pay-sandbox.yovo.de/v1"
)


class YovoApiError(Exception):
    def __init__(self, status, code, message, param=None, request_id=None, retry_after=None):
        super().__init__(message)
        self.status, self.code, self.param = status, code, param
        self.request_id, self.retry_after = request_id, retry_after


def yovo(method, path, json=None, *, idempotency_key=None, params=None):
    headers = {
        "X-Publishable-Key": os.environ["YOVO_PUBLISHABLE_KEY"],
        "X-Secret-Key": SECRET,
        "Yovo-Version": "2026-11-19",
    }
    if idempotency_key:
        headers["Idempotency-Key"] = idempotency_key
    r = httpx.request(method, f"{BASE}{path}", json=json, params=params, headers=headers, timeout=80)
    if r.is_success:
        return r.json() if "application/json" in r.headers.get("content-type", "") else r.content
    e = r.json() if "application/json" in r.headers.get("content-type", "") else {}
    raise YovoApiError(
        r.status_code,
        e.get("code", "unknown"),
        e.get("message", r.text),
        e.get("param"),
        r.headers.get("request-id"),
        e.get("retry_after"),
    )
```

Retry logic lives in `errors-and-retries.md`.
