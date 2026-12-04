---
type: llm
focus: { source: file, path: webhook.go }
---

PASS if all of the following hold:
- Reads the raw request body bytes (`io.ReadAll` / `http.MaxBytesReader`) before verifying.
- Calls `yovo.ConstructEvent(raw, r.Header.Get("Yovo-Signature"), secret)` and returns `400` on error.
- Decodes `payment.paid` via `event.UnmarshalData(&payload)` into a struct with **camelCase** JSON tags (e.g. `json:"checkoutSessionId"`, `json:"customerId"`), NOT a snake_case REST struct.

FAIL if it parses JSON before `ConstructEvent`, uses `snake_case` tags for webhook `data`, or fulfills on `checkout.session.completed`.
