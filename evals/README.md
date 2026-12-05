# Evals

Behavioral eval cases for `yovo-skills`. Each folder under `evals/` defines:

- `prompt.md` — task prompt + metadata (`tags`, `allowed_tools`)
- `fixture/` (optional) — minimal starter codebase for repo-aware cases (such as `yovo-audit` or negative-trigger tests)
- `graders/*.md` — deterministic regex/tool-use assertions and LLM rubric checks

## Cases

| Case | Tests |
| --- | --- |
| `yovo-auth-both-headers` | Both `X-Publishable-Key` + `X-Secret-Key`, env vars, host derived from `sk_test_` / `sk_live_` |
| `yovo-checkout-hosted-url-field` | Hosted session uses `success_url` (not `return_url`), integer minor units, durable `Idempotency-Key`, no invented `POST /payments` |
| `yovo-checkout-embedded-url-field` | Embedded session uses `ui_mode: "embedded"` + `return_url` (not `success_url`), `@yovopayments/checkout`, no `sk_` in browser |
| `yovo-webhooks-nextjs-handler` | Raw body (`req.text()`), `Yovo-Signature` HMAC + tolerance, fulfills on `payment.paid` (not `checkout.session.completed`), `evt_` dedupe, `camelCase` data |
| `yovo-billing-paid-through` | Subscription access via `paid_through`, `invoice.paid` lookup by `data.subscriptionId` (not `metadata`), never grants solely on `status === "active"` |
| `yovo-sdk-node-casing` | `@yovopayments/node` PascalCase `Yovo` import, `publishableKey`, camelCase params, `idempotencyKey` option |
| `yovo-sdk-go-webhooks` | `yovo-go` `WithPublishableKey`, `yovo.ConstructEvent`, `event.UnmarshalData` with camelCase JSON tags |
| `yovo-audit-buggy-webhook` | Read-only audit reports leaked secret, `req.json()` before verification, and fulfilling on `checkout.session.completed` |
| `yovo-negative-stripe-project` | Negative trigger: a Stripe project asking for a paywall must NOT load any `yovo-*` skill |
