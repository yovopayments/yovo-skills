---
tags: [yovo-best-practices, sdk-go, yovo-webhooks]
allowed_tools: [Read, Glob, Grep, Skill, Write]
---

This Go 1.23 project uses `github.com/yovopayments/yovo-go`. Write `webhook.go` with an `http.HandlerFunc` that verifies `Yovo-Signature` using `yovo.ConstructEvent` and decodes `payment.paid` events safely.
