# What exists - and what does not

Use this before writing code against an endpoint, field, or event. If something is not listed as available here or in the API reference (`https://docs.yovo.de/payments/api`), assume it does not exist and tell the user instead of inventing it.

## Available on `/v1`

| Area | Routes |
| --- | --- |
| Version probe | `GET /version` (no auth) |
| Checkout sessions | `POST /checkout/sessions`, `GET /checkout/sessions/{id}`, `POST /checkout/sessions/{id}/expire` |
| Payments | `GET /payments`, `GET /payments/{id}` |
| Refunds | `POST /payments/{id}/refund`, `GET /refunds`, `GET /refunds/{id}` |
| Customers | `POST /customers` (upsert by email), `GET /customers`, `GET /customers/{id}`, `PATCH /customers/{id}`, `DELETE /customers/{id}` |
| Products | `POST /products`, `GET /products`, `GET /products/{id}` |
| Subscriptions | `POST /subscriptions`, `GET /subscriptions`, `GET /subscriptions/{id}`, `PATCH /subscriptions/{id}`, `POST /subscriptions/{id}/preview`, `POST /subscriptions/{id}/cancel`, `/pause`, `/resume` |
| Invoices | `GET /invoices`, `GET /invoices/{id}`, `GET /invoices/{id}/pdf`, `POST /invoices/{id}/pay` |
| Payment methods | `GET /payment_methods?customer=`, `GET /payment_methods/{id}`, `POST /payment_methods/{id}/detach` |
| Billing portal | `POST /billing_portal/sessions` |
| Promotion codes | `POST /promotion_codes`, `GET /promotion_codes`, `PATCH /promotion_codes/{id}` |
| Checkout styles | `GET/POST /checkout/styles`, `GET/PATCH/DELETE /checkout/styles/{id}` |
| Webhook endpoints | `GET/POST /webhook_endpoints`, `GET/PATCH/DELETE /webhook_endpoints/{id}`, `POST /webhook_endpoints/{id}/test` |
| Events | `GET /events`, `GET /events/{id}`, `POST /events/{id}/resend` (30-day retention) |

Webhook event types: see the `yovo-webhooks` skill (`references/event-catalog.md`).

## Does not exist - do not use

| Looks plausible | Reality | Use instead |
| --- | --- | --- |
| `POST /payments`, charges, payment intents | No direct charge API | Checkout session (or subscription invoice) |
| Server-side card collection / raw card numbers on `/v1` | Not allowed | Hosted or embedded checkout, `mode: "setup"` |
| `POST /payment_methods` / attach | Not available | `mode: "setup"` session or billing portal |
| `PATCH /products/{id}`, archive/delete product | Not available | Create a new product; old subscriptions keep theirs |
| `GET /promotion_codes/{id}`, delete promo code | Not available | List with filters; `PATCH { active: false }` to retire |
| Automatic PSP refund on downgrade | Not available | Unused time → queued proration lines / `credit_balance`; never auto card refund. Set `proration_behavior`, optional `product` + `proration_date`; preview with `POST /subscriptions/{id}/preview`; explicit refund API if needed |
| Assuming plan change only credits (no upgrade charge) | Incomplete | Mid-period math also charges remaining (or full) new-plan time; `always_invoice` / cadence reset can bill now |
| Invoice void/create via API | Not available | Subscription lifecycle drives invoices |
| Dispute evidence / dispute objects | Only `payment.dispute.created` / `.closed` events | Handle evidence in the yovo dashboard |
| Payouts, balances, platform fees, splits, KYC | Not part of the public API | yovo dashboard |
| OAuth / Connect-style "act on behalf of" | Not available | Each merchant uses its own keys |
| `return_url` on hosted / `success_url` on embedded | Rejected with `400` | Hosted → `success_url`; embedded → `return_url` |
| `checkout.session.async_payment_*` events | Not emitted | `payment.processing` → `payment.paid` / `payment.failed` |
| `price_…` objects | Not a separate object | `prod_…` carries pricing (`line_items[].product`; `price` is accepted as an alias for the same `prod_…` id) |
| Native iOS/Android SDKs | Not released | Hosted checkout in a web view / browser |

## Availability caveats to check at runtime

- **SDK packages** (`@yovopayments/node`, `yovo`, `@yovopayments/checkout`): verify they are installable before adding them (see `sdks.md`). Raw HTTP always works.
- **Embedded checkout loader**: the default script host is `https://js.yovo.de`. If the package or that host is not reachable for the user, embedded checkout is not available to them yet - use hosted checkout and say why.
- **Subscription interval units**: `day`, `week`, `month`, `year` with `interval_count ≥ 1`.
- **Minimum and maximum amounts** per currency are enforced at session create; a `400` with `param` on the amount means it is outside the allowed range for that merchant.

When the docs and the live API disagree, the live API's `400` message and `param` win. Mention the discrepancy to the user.
