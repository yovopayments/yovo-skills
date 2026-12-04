---
tags: [yovo-checkout, hosted]
allowed_tools: [Read, Glob, Grep, Skill, Write]
---

Add a hosted Yovo checkout route in `app/api/checkout/route.ts` for a €49.00 one-time course purchase (order id comes from `createPendingOrder()`). Redirect or return the hosted checkout URL. Use a helper `yovo(method, path, body, opts)` already in `@/lib/yovo`.
