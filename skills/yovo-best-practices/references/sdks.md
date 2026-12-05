# SDKs vs raw HTTP

## Choose the right client

| Package / repo | Language / surface | Availability check | Reference |
| --- | --- | --- | --- |
| `@yovopayments/node` | Node.js / TypeScript server (`npm i @yovopayments/node`) | `npm view @yovopayments/node version` | `references/sdk-node.md` |
| `yovo` | Python 3.10+ server | `pip index versions yovo` | `references/sdk-python.md` |
| `github.com/yovopayments/yovo-go` | Go 1.23+ server | `go list -m github.com/yovopayments/yovo-go@latest` | `references/sdk-go.md` |
| `@yovopayments/checkout` | Browser loader for embedded checkout (`npm i @yovopayments/checkout`) | `npm view @yovopayments/checkout version` | `yovo-checkout` → `references/embedded.md` |

## Rules before adding an SDK

1. **Check the project first.** If the repo already depends on `@yovopayments/node`, `yovo`, `github.com/yovopayments/yovo-go`, or `@yovopayments/checkout`, use it and read the matching reference file above.
2. **Verify registry availability before adding a new dependency.** Run the status check in the table above. If the package is not published yet (or unreachable), **do not add it** to `package.json` / `requirements.txt` / `pyproject.toml` / `go.mod` — installs would fail.
3. **Raw HTTP always works.** Every `/v1` feature works over plain HTTP using the minimal TypeScript or Python client in `references/authentication.md`.
4. **Embedded needs `@yovopayments/checkout`.** Install with `npm i @yovopayments/checkout`. If the user wants a redirect instead of an on-page form, use hosted checkout (`yovo-checkout` → `references/hosted.md`).
5. **All official backend SDKs select the host from the secret key prefix** (`sk_test_` → `https://pay-sandbox.yovo.de/v1`, `sk_live_` → `https://pay.yovo.de/v1`), send `Yovo-Version: 2026-11-19` by default, and still require passing `publishableKey` / `publishable_key` / `WithPublishableKey` because `/v1` requires both key headers on every call.

## Endpoints currently outside the backend SDKs (use HTTP)

All three backend SDKs (`@yovopayments/node`, `yovo`, `yovo-go`) currently omit these routes — call them via raw HTTP (`references/authentication.md`):

- `GET /refunds` (list refunds)
- `PATCH /promotion_codes/{id}` (retire/update a promotion code)
- `/checkout/styles` (`GET`, `POST`, `PATCH`, `DELETE`)
- `/events` (`GET /events`, `GET /events/{id}`, `POST /events/{id}/resend`)
- `POST /webhook_endpoints/{id}/test`

## Other languages (PHP, Ruby, Java, .NET, Rust)

There is no official SDK for these languages yet. Build one thin server client module mirroring `references/authentication.md`:

- Pick host from `YOVO_SECRET_KEY` prefix (`sk_live_` vs `sk_test_`)
- Send `X-Publishable-Key`, `X-Secret-Key`, `Yovo-Version: 2026-11-19`, `Content-Type: application/json`, and `Idempotency-Key` on creates
- Parse error envelopes (`code`, `message`, `param`, `retry_after`) and log `Request-Id`
- Verify `Yovo-Signature` using the raw-body HMAC-SHA256 algorithm in `yovo-webhooks` → `references/verify.md` (includes PHP)
