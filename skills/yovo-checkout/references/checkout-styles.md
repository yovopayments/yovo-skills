# Checkout styles (branding)

You cannot inject CSS into yovo's checkout. Instead you save a **style document** of allowlisted tokens (colors, radii, typography, logo, payment-method order). Most merchants edit styles visually in the dashboard (**Checkout Styles** in organization settings); the API is for styles-as-code or per-brand automation.

## Kinds

| `kind` | Used by | Has `page` section |
| --- | --- | --- |
| `hosted` | Hosted sessions, checkout links, invoices | Yes (summary column, backgrounds, promo field toggle) |
| `embedded` | Embedded sessions | No (only the form; your page is the chrome) |

A session only accepts a style of its own kind. Each kind always has exactly one default; sessions without `style` use it. `kind` is fixed at creation.

## Use a style on a session

```jsonc
{ "line_items": [ /* ... */ ], "style": "style_…", "success_url": "…" }
```

The style is pinned at session creation; later edits affect new sessions only.

## Document

Send only what you change; missing tokens fall back to defaults, invalid values are normalized (not rejected).

```json
{
 "version": 1,
 "chrome": {
 "colors": { "surface": "#ffffff", "text": "#00242a", "accent": "#00a3a8", "danger": "#dc2626", "fieldBg": "#ffffff", "fieldBorder": "#c0c6c7" },
 "shape": { "fieldRadiusPx": 8, "methodCardRadiusPx": 8, "sectionGapPx": 12 },
 "typography": { "baseSizePx": 14, "labelsAsPlaceholders": false },
 "brand": { "displayName": "Acme", "logoUrl": "https://acme.example/logo.png", "supportUrl": null }
 },
 "paymentMethods": {
 "order": ["applepay", "visa", "mc", "paypal", "klarna"],
 "enabled": { "paypal": true, "klarna": false }
 },
 "page": { "summaryBackground": "#00242a", "paymentBackground": "#f7f7f7", "showPromoCode": true }
}
```

`paymentMethods` controls order and visibility only; it cannot enable a method the merchant account does not accept. `page` exists on hosted styles only.

## Routes

| Route | Does |
| --- | --- |
| `GET /checkout/styles?kind=embedded` | List (optional `kind`) |
| `GET /checkout/styles/{id}` | Retrieve |
| `POST /checkout/styles` | Create: `{ name, kind, document? , from_style?, is_default? }` (`from_style` copies an existing style) |
| `PATCH /checkout/styles/{id}` | `name`, `document`, or `is_default: true`; applies immediately |
| `DELETE /checkout/styles/{id}` | Not allowed for the current default or the last style of a kind |

To preview a change safely: create a second style, point a test session at it, then make it default.
