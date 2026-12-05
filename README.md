# Yovo Skills

Agent skills that teach AI coding agents (Cursor, Claude Code, Codex, Gemini CLI, GitHub Copilot, OpenCode, and any other tool supporting the [Agent Skills specification](https://agentskills.io/specification)) to integrate the [Yovo](https://yovo.de) Payments API (`/v1`) correctly: hosted and embedded checkout, signed webhooks, subscriptions, billing portal, refunds, and pre-ship audits.

## Install

Install all skills in your project:

```bash
npx skills add yovopayments/yovo-skills
```

Install a single skill:

```bash
npx skills add yovopayments/yovo-skills --skill yovo-webhooks
```

Install globally (available in every project):

```bash
npx skills add yovopayments/yovo-skills -g
```

Update to the latest version:

```bash
npx skills update
```

### Copy manually

Each skill is a plain folder with a `SKILL.md`:

```bash
git clone --depth 1 https://github.com/yovopayments/yovo-skills.git /tmp/yovo-skills
mkdir -p .agents/skills && cp -R /tmp/yovo-skills/skills/* .agents/skills/
```

| Tool | Project folder | User folder |
| --- | --- | --- |
| Cursor, Codex, Gemini CLI, OpenCode | `.agents/skills/` | `~/.agents/skills/` |
| Cursor (also) | `.cursor/skills/` | `~/.cursor/skills/` |
| Claude Code | `.claude/skills/` | `~/.claude/skills/` |

## Skills

| Skill | Purpose |
| --- | --- |
| [`yovo-best-practices`](skills/yovo-best-practices) | Start here. Core rules, keys and headers, idempotency, errors and retries, IDs and pagination, SDK references (`@yovopayments/node`, `yovo`, `yovo-go`, or raw HTTP), test plan, and go-live checklist. |
| [`yovo-checkout`](skills/yovo-checkout) | Taking money: hosted checkout, embedded checkout (`@yovopayments/checkout`), setup mode (save a card), promotion codes, checkout styles, payments lookup, refunds, and disputes. |
| [`yovo-webhooks`](skills/yovo-webhooks) | `Yovo-Signature` verification (Node, Python, Go, PHP + common frameworks), full event catalog, idempotent fulfillment, endpoints/events API, and a zero-dependency local webhook tester (`scripts/send-test-event.mjs`). |
| [`yovo-billing`](skills/yovo-billing) | Recurring billing: subscriptions, renewals, invoices and PDFs, billing portal, saved payment methods, products, and customers. |
| [`yovo-implementation-planner`](skills/yovo-implementation-planner) | Plans a full integration before writing code: inspects the codebase, asks only missing product decisions, maps flows to endpoints/events/tables, and includes a provider migration map. |
| [`yovo-audit`](skills/yovo-audit) | Read-only pre-ship review of an existing Yovo integration: checks for leaked secrets, unverified webhooks, fulfillment bugs, missing idempotency keys, and API misuse, reporting `file:line` findings by severity. |

## Local webhook testing

The `yovo-webhooks` skill ships a zero-dependency Node 18+ script to test your local webhook route without a tunnel or dashboard setup:

```bash
node skills/yovo-webhooks/scripts/send-test-event.mjs --url http://localhost:3000/webhooks/yovo --repeat 2
node skills/yovo-webhooks/scripts/send-test-event.mjs --url http://localhost:3000/webhooks/yovo --tamper
node skills/yovo-webhooks/scripts/send-test-event.mjs --url http://localhost:3000/webhooks/yovo --stale
```

## Development & checks

Read [`AGENTS.md`](AGENTS.md) before modifying skills.

```bash
npm run validate        # frontmatter, references, version sync, banned patterns, line budgets
npm run check:snippets  # syntax/type-check code snippets across TS, Python, and Go
npm test                # unit tests for scripts and validation
npm run check           # run all checks
```

Bump the version across `VERSION` and every `SKILL.md`:

```bash
npm run bump-version -- 1.2.0
```

## License

[MIT](LICENSE)
