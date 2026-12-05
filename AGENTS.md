# AGENTS.md — Yovo Skills

Instructions for any contributor or coding agent modifying this repository.

## Structure

Skills are organized by **workflow**, not by backend language. Backend SDK references live under `yovo-best-practices/references/` (`sdks.md`, `sdk-node.md`, `sdk-python.md`, `sdk-go.md`) so agents only load the language a project actually uses. `@yovopayments/checkout` lives under `yovo-checkout/references/embedded.md` because it is coupled to embedded Checkout Sessions.

```text
skills/
├── yovo-best-practices/          hub: rules, auth, errors, objects, SDKs, testing, go-live
├── yovo-checkout/                hosted, embedded (@yovopayments/checkout), setup, promos, styles, refunds
├── yovo-billing/                 subscriptions, invoices, billing portal, customers, payment methods
├── yovo-webhooks/                verification, event catalog, fulfillment, endpoints API + test script
├── yovo-implementation-planner/  upfront integration planning + provider migration map
└── yovo-audit/                   read-only pre-ship security & correctness review
```

## Writing a skill

### Frontmatter

Every `SKILL.md` must follow the [Agent Skills specification](https://agentskills.io/specification):

```yaml
---
name: yovo-<name>           # must equal folder name, lowercase-hyphenated, <= 64 chars
description: >-
  <What it does in 1–2 sentences.>
  Use when: <concrete triggers>.
  NOT for: <exclusions pointing to other skills or unrelated providers>.
license: MIT
metadata:
  author: yovo
  version: "1.1.0"          # must equal root VERSION
  api-version: "2026-11-19" # required on API-touching skills
---
```

- Top-level keys are restricted to spec keys (`name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`).
- `description` must be 1–1024 characters (aim for <= 750) and include both `Use when` and `NOT for`.
- All `metadata` values must be strings (quoted).

### Body & progressive disclosure

- Keep `SKILL.md` focused and lean: **aim for <= 180 lines**, soft warning at 220, hard limit at 350.
- Put rules, routing tables, and minimal examples in `SKILL.md`. Move long framework code, full schemas, and per-SDK references into `references/`.
- Every `references/*.md` file and `scripts/*` file in a skill folder **must** be linked/mentioned from that skill's `SKILL.md`.
- Never use `../` relative paths across skill folders — each skill can be installed standalone. When referencing another skill, name the skill and include the fallback URL (`https://docs.yovo.de/payments` or `https://raw.githubusercontent.com/yovopayments/yovo-skills/main/skills/<skill>/<path>`).

### Required agent guardrails

Every skill should reinforce these operational rules (kept short):

1. **Inspect the project first** (language/framework, installed Yovo packages, existing client/webhook routes, env vars) before adding dependencies or writing code.
2. **Don't loop on failures:** if the same API call fails twice, stop retrying; read `code`, `message`, `param`, and `Request-Id`, check `coverage-limits.md` / docs, and change the approach.
3. **Finish with a status report:** state what changed, which environment it targets (`sandbox` vs `live`), what checks ran, and what remains unverified.

### Code snippets

- Keep API field casing exact: `snake_case` for REST requests/responses, `camelCase` for webhook payloads (`data` and envelope `createdAt`), `camelCase` in/out for `@yovopayments/node`, `snake_case` dicts for Python `yovo`.
- Never hardcode real secrets or suggest putting `sk_…` / `whsec_…` in client code or `NEXT_PUBLIC_*` / `VITE_*` / `REACT_APP_*` env vars.
- When updating SDK snippets, verify them against `yovo-node`, `yovo-python`, `yovo-go`, and the published `@yovopayments/checkout` package (source repo: `yovo-checkout-js`).

## Checks

Run before opening a PR:

```bash
npm run validate        # structural, frontmatter, links, version sync, banned patterns
npm run check:snippets  # syntax/type-check code snippets
npm test                # unit tests for scripts and validation
```

## Versioning

`VERSION` at the repo root is the single source of truth. Run `npm run bump-version -- <x.y.z>` to update `VERSION` and `metadata.version` in every `SKILL.md` together.
