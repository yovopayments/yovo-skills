---
type: llm
focus: { source: file, path: lib/checkout.ts }
---

PASS if all of the following hold:
- Imports `Yovo` (PascalCase) from `"@yovopayments/node"` and constructs `new Yovo(process.env.YOVO_SECRET_KEY!, { publishableKey: process.env.YOVO_PUBLISHABLE_KEY })`.
- Uses camelCase params (`lineItems`, `successUrl`, `uiMode`) on `yovo.checkout.sessions.create(...)`.
- Passes `{ idempotencyKey: ... }` as the second argument.

FAIL if `import yovo from "@yovopayments/node"` is shadowed by `const yovo = new yovo(...)`, if `publishableKey` is omitted, or if `returnUrl` is passed for a hosted session.
