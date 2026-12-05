# Python SDK (`yovo`)

Requires Python 3.10+ (`httpx`). Verify registry availability (`pip index versions yovo`) before adding it to `requirements.txt` / `pyproject.toml`; otherwise use the raw HTTP client in `references/authentication.md`.

## Setup

```python
# yovo_client.py - server only
import os
from yovo import Yovo

client = Yovo(
    os.environ["YOVO_SECRET_KEY"],
    publishable_key=os.environ["YOVO_PUBLISHABLE_KEY"],  # sent as X-Publishable-Key (required by /v1)
    # api_version="2026-11-19" (default)
    # timeout=80.0 (seconds)
    # max_network_retries=2
)
```

- Always pass `publishable_key` — `/v1` requires both `X-Publishable-Key` and `X-Secret-Key`.
- Host is inferred automatically from the secret key (`sk_test_` → sandbox, `sk_live_` → live).
- Params and responses are plain `dict`s in the API's own `snake_case` (except `invoices.pdf(id)` which returns `bytes`).
- Supports `with Yovo(...) as client:` or `client.close()` to release the underlying `httpx.Client`.
- Pass `idempotency_key="..."` as a keyword argument on create/mutate calls.

## Example: hosted checkout session

```python
import os
from yovo import Yovo

client = Yovo(
    os.environ["YOVO_SECRET_KEY"],
    publishable_key=os.environ["YOVO_PUBLISHABLE_KEY"],
)

session = client.checkout.sessions.create(
    {
        "ui_mode": "hosted",
        "mode": "payment",
        "line_items": [{"name": "Weekend workshop", "amount": 4900, "currency": "eur", "quantity": 1}],
        "success_url": "https://shop.example/thanks?session_id={CHECKOUT_SESSION_ID}",
        "cancel_url": "https://shop.example/cart",
        "metadata": {"order_id": "123"},
    },
    idempotency_key="order-123-checkout",
)
# redirect shopper to session["url"]
```

For embedded checkout, set `"ui_mode": "embedded"` and `"return_url"` (never `"success_url"`), then mount `session["client_secret"]` with `@yovopayments/checkout` (`yovo-checkout` → `references/embedded.md`).

## Webhooks

Verify on the **raw** request body (`bytes`), before JSON parsing:

```python
import os
from yovo import Yovo, SignatureVerificationError


def parse_yovo_webhook(raw_body: bytes, sig_header: str) -> dict:
    try:
        return Yovo.webhooks.construct_event(
            raw_body,
            sig_header,
            os.environ["YOVO_WEBHOOK_SECRET"],
            tolerance=300,
        )
    except SignatureVerificationError:
        raise  # return HTTP 400
```

You can also call `client.webhooks.construct_event(...)` or `from yovo import construct_event`.

## Errors

Catch `APIError` (or base `YovoError`) from `yovo`:

```python
from yovo import APIError

try:
    pass  # client.checkout.sessions.create(...)
except APIError as err:
    print(err.status_code, err.code, err.message, err.body)
    raise
```

## Resources

| Resource | Methods |
| --- | --- |
| `client.checkout.sessions` | `create(params, *, idempotency_key=None)`, `retrieve(id)`, `expire(id, *, idempotency_key=None)` |
| `client.customers` | `create(params, *, idempotency_key=None)`, `retrieve(id)`, `update(id, params)`, `list(params=None, **kwargs)` |
| `client.products` | `create(params, *, idempotency_key=None)`, `retrieve(id)`, `list(params=None, **kwargs)` |
| `client.subscriptions` | `create(...)`, `retrieve(id)`, `list(...)`, `update(id, params)`, `cancel(id, params=None)`, `pause(id)`, `resume(id)` |
| `client.payments` | `retrieve(id)`, `list(params=None, **kwargs)` |
| `client.refunds` | `create(payment_id, params=None, *, idempotency_key=None)`, `retrieve(id)` |
| `client.invoices` | `retrieve(id)`, `list(...)`, `pay(id, *, idempotency_key=None)`, `pdf(id) -> bytes` |
| `client.payment_methods` | `list(params=None, **kwargs)`, `retrieve(id)`, `detach(id)` |
| `client.billing_portal.sessions` | `create(params)` |
| `client.webhook_endpoints` | `create(...)`, `retrieve(id)`, `update(id, params)`, `list(...)`, `delete(id)` |
| `client.promotion_codes` | `create(...)`, `retrieve(id)`, `list(...)` |
| `client.webhooks` | `construct_event(raw_body, sig_header, secret, *, tolerance=300)` |

Not in `yovo` yet — call over HTTP (`references/authentication.md`): `GET /refunds`, `PATCH /promotion_codes/{id}`, `/checkout/styles`, `/events` + `/events/{id}/resend`, `POST /webhook_endpoints/{id}/test`.
