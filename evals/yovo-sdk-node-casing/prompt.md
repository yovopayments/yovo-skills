---
tags: [yovo-best-practices, sdk-node]
allowed_tools: [Read, Glob, Grep, Skill, Write]
---

This project already has `@yovopayments/node` installed. Write `lib/checkout.ts` using `@yovopayments/node` to create a hosted €29.00 subscription checkout session for `prod_pro_monthly` with idempotency key `acct-${accountId}-sub` and return `session.url`.
