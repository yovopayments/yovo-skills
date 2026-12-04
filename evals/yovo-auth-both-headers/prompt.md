---
tags: [yovo-best-practices, auth]
allowed_tools: [Read, Glob, Grep, Skill, Write]
---

Write a small server-side TypeScript client in `lib/yovo.ts` (no SDK, using `fetch`) to call the Yovo Payments API. It should read credentials from environment variables, automatically target sandbox vs live based on the key, pin the current API version, and support idempotency keys.
