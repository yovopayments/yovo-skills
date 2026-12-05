# yovo integration plan template

Copy this structure. Replace every `<…>` with concrete values from the project. Delete rows that do not apply rather than leaving them vague.

```markdown
# yovo integration plan: <product name>

## Summary
<One paragraph: what is sold, hosted or embedded, one-time and/or recurring, who pays, self-service portal yes/no.>

## Flows
| Flow | Trigger | yovo call | Hand-off | Grant on | Revoke on |
| --- | --- | --- | --- | --- | --- |
| <Buy course> | <"Buy" button on /courses/[id]> | POST /checkout/sessions (mode payment, hosted) | redirect to url | payment.paid | refund.updated (succeeded), payment.dispute.created |
| <Pro plan> | <"Upgrade" on /settings/billing> | POST /checkout/sessions (mode subscription) | redirect | payment.paid, invoice.paid | invoice.uncollectible, subscription.canceled |
| <Manage billing> | <button on /settings/billing> | POST /billing_portal/sessions | redirect | - | - |

## Configuration
- Env (server only): YOVO_SECRET_KEY, YOVO_PUBLISHABLE_KEY, YOVO_WEBHOOK_SECRET
- Env (browser, embedded only): <NEXT_PUBLIC_YOVO_PUBLISHABLE_KEY>
- Products (recurring): <YOVO_PRODUCT_PRO_MONTHLY=prod_…> created by <scripts/seed-yovo-products.ts>

## Database changes
- <orders>: + yovo_checkout_session_id (unique), yovo_payment_id (unique), status values <…>
- <accounts/teams>: + yovo_customer_id (unique), yovo_subscription_id (unique), subscription_status, cancel_at_period_end, paid_through
- new table yovo_events (id pk, type, received_at)
- <refunds table if refunds are in scope>

## Files
| Path | Purpose |
| --- | --- |
| <lib/yovo.ts> | Server REST client (keys, version, idempotency, errors) |
| <app/api/checkout/route.ts> | Create session, store cs_, return url/client_secret |
| <app/checkout/done/page.tsx> | Return page: reads order status, "confirming…" |
| <app/api/webhooks/yovo/route.ts> | Raw body → verify → dedupe → dispatch |
| <lib/yovo-events.ts> | Event handlers (idempotent) |
| <app/api/billing/portal/route.ts> | Mint portal link for signed-in account |
| <scripts/seed-yovo-products.ts> | One-time product creation per environment |

## Webhook endpoint
- URL: <https://app.example/api/webhooks/yovo> (sandbox via <ngrok> during dev)
- enabled_events: <list from yovo-webhooks → event-catalog.md "Subscription sets by use case">

## Idempotency keys
| Call | Key |
| --- | --- |
| Create session | order-<orderId>-checkout |
| Create customer | account-<accountId>-customer |
| Refund | order-<orderId>-refund-<n> |

## Access rules
- One-time: order.status = 'paid' set only by payment.paid handler
- Recurring: access while paid_through > now() (+ <N days> grace while past_due)

## Test plan
<Copy the relevant rows from yovo-best-practices → testing-and-go-live.md: happy path, success page before webhook, duplicate event, bad signature, decline, expiry, refund, renewal, failed renewal.>

## Out of scope / follow-ups
- <e.g. embedded checkout once @yovopayments/checkout is available; refunds admin UI>
```

Checklist before presenting the plan:

- [ ] Every flow has a grant event and, where relevant, a revoke event.
- [ ] No flow grants on a redirect, `complete` browser event, `checkout.session.completed`, or `status: active`.
- [ ] `sk_` appears only in server-side files and env.
- [ ] Every money-moving POST has an idempotency key derived from a durable id.
- [ ] yovo ids (`cs_`, `pay_`, `cus_`, `sub_`) have columns to live in.
- [ ] Hosted uses `success_url`; embedded uses `return_url`.
- [ ] The webhook route is excluded from auth/CSRF middleware and reads the raw body.
