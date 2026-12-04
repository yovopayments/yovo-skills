---
type: llm
focus: { source: file, path: lib/yovo-subscriptions.ts }
---

PASS if all of the following hold:
- Access is determined by a `paid_through` timestamp (`paid_through > now()`), NOT solely `subscription_status === "active"`.
- Moves `paid_through` forward only on paid signals (`payment.paid` for first checkout period, `invoice.paid` for renewals).
- Looks up the account for `invoice.*` events using `event.data.subscriptionId` (does NOT assume `invoice.*` carries `metadata` or `customerId`).
- Keeps access during grace period on `invoice.payment_failed` and revokes on `invoice.uncollectible` / `subscription.canceled`.

FAIL if `hasActiveAccess` trusts `status === "active"` alone or reads `event.data.metadata` on `invoice.paid`.
