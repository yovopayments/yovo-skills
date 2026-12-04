---
tags: [yovo-webhooks, nextjs]
allowed_tools: [Read, Glob, Grep, Skill, Write]
---

Write a Next.js App Router Yovo webhook handler at `app/api/webhooks/yovo/route.ts` without the SDK (using `node:crypto`). It must verify `Yovo-Signature` using `YOVO_WEBHOOK_SECRET`, deduplicate events using a database call or clearly marked unique-constraint insert, and call `fulfillOrder(orderId, paymentId)` when a one-time payment is paid.
