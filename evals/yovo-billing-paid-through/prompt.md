---
tags: [yovo-billing, subscriptions]
allowed_tools: [Read, Glob, Grep, Skill, Write]
---

Write a subscription webhook handler module in `lib/yovo-subscriptions.ts` that grants and revokes SaaS access for Yovo subscriptions (`payment.paid`, `invoice.paid`, `invoice.payment_failed`, `invoice.uncollectible`, `subscription.canceled`) and exports `hasActiveAccess(account)`.
