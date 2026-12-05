# Go SDK (`yovo-go`)

Requires Go 1.23+. Verify availability (`go list -m github.com/yovopayments/yovo-go@latest`) before adding it to `go.mod`; otherwise use plain `net/http` following `references/authentication.md`.

## Setup

```go
package main

import (
	"os"

	"github.com/yovopayments/yovo-go"
)

func newYovoClient() *yovo.Client {
	return yovo.NewClient(
		os.Getenv("YOVO_SECRET_KEY"),
		yovo.WithPublishableKey(os.Getenv("YOVO_PUBLISHABLE_KEY")), // required by /v1
		// yovo.WithAPIVersion("2026-11-19") (default)
		// yovo.WithHTTPClient(customHTTPClient) (default 80s timeout)
		// yovo.WithMaxNetworkRetries(2) (default: 3 attempts total)
	)
}
```

- `Client` is safe for concurrent use after construction.
- Always pass `yovo.WithPublishableKey(...)` — `/v1` requires both key headers.
- Host is inferred automatically from the secret key (`sk_test_` → sandbox, `sk_live_` → live).
- Every method takes `context.Context` as its first parameter.
- Optional request fields use pointer helpers: `yovo.String(...)`, `yovo.Int64(...)`, `yovo.Bool(...)`.
- Pass `yovo.WithIdempotencyKey("...")` as a trailing `RequestOption`. Retries on `POST`/`PATCH` only run when an idempotency key is set; honors `Retry-After` / `retry_after` and respects context cancellation.

## Example: hosted checkout session

```go
package main

import (
	"context"
	"fmt"
	"log"
	"os"

	"github.com/yovopayments/yovo-go"
)

func createHostedCheckout(ctx context.Context) error {
	client := yovo.NewClient(
		os.Getenv("YOVO_SECRET_KEY"),
		yovo.WithPublishableKey(os.Getenv("YOVO_PUBLISHABLE_KEY")),
	)

	sess, err := client.CheckoutSessions.Create(ctx, &yovo.CheckoutSessionCreateParams{
		UIMode: yovo.UIModeHosted,
		Mode:   yovo.CheckoutModePayment,
		LineItems: []yovo.LineItemParams{{
			Name:     yovo.String("Weekend workshop"),
			Amount:   yovo.Int64(4900),
			Currency: yovo.String("eur"),
			Quantity: yovo.Int64(1),
		}},
		SuccessURL: yovo.String("https://shop.example/thanks?session_id={CHECKOUT_SESSION_ID}"),
		CancelURL:  yovo.String("https://shop.example/cart"),
		Metadata:   yovo.Metadata{"order_id": "order_123"},
	}, yovo.WithIdempotencyKey("order-123-checkout"))
	if err != nil {
		return err
	}
	fmt.Println(*sess.URL)
	return nil
}
```

For embedded checkout, set `UIMode: yovo.UIModeEmbedded` and `ReturnURL` (never `SuccessURL`), then mount `*sess.ClientSecret` with `@yovopayments/checkout` (`yovo-checkout` → `references/embedded.md`).

## Pagination and errors

```go
package main

import (
	"context"
	"errors"
	"fmt"

	"github.com/yovopayments/yovo-go"
)

func listCustomers(ctx context.Context, client *yovo.Client) error {
	for cus, err := range client.Customers.ListAll(ctx, &yovo.CustomerListParams{
		Limit: yovo.Int64(100),
	}) {
		if err != nil {
			var apiErr *yovo.Error
			if errors.As(err, &apiErr) {
				fmt.Println(apiErr.Code, apiErr.Param, apiErr.RequestID, apiErr.RetryAfter)
			}
			return err
		}
		fmt.Println(cus.ID)
	}
	return nil
}
```

## Webhooks

Use `yovo.ConstructEvent` on the raw request bytes (multi-`v1` aware, 300s default tolerance; override with `yovo.WithTolerance`). Webhook `data` is **camelCase**, while REST structs are `snake_case` — do not unmarshal webhook `data` into REST structs; define a camelCase struct and call `event.UnmarshalData(&payload)`:

```go
package main

import (
	"io"
	"net/http"
	"os"

	"github.com/yovopayments/yovo-go"
)

type paymentWebhookData struct {
	ID                string            `json:"id"`
	Status            string            `json:"status"`
	Amount            int64             `json:"amount"`
	Currency          string            `json:"currency"`
	CheckoutSessionID string            `json:"checkoutSessionId"`
	Metadata          map[string]string `json:"metadata"`
}

func webhookHandler(w http.ResponseWriter, r *http.Request) {
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	if err != nil {
		http.Error(w, "bad body", http.StatusBadRequest)
		return
	}
	event, err := yovo.ConstructEvent(raw, r.Header.Get("Yovo-Signature"), os.Getenv("YOVO_WEBHOOK_SECRET"))
	if err != nil {
		http.Error(w, "invalid signature", http.StatusBadRequest)
		return
	}
	if event.Type == "payment.paid" {
		var pay paymentWebhookData
		if err := event.UnmarshalData(&pay); err != nil {
			http.Error(w, "invalid data", http.StatusBadRequest)
			return
		}
		// dedupe event.ID + fulfill idempotently
	}
	w.WriteHeader(http.StatusOK)
}
```

## Services

| Service | Operations |
| --- | --- |
| `client.CheckoutSessions` | `Create`, `Retrieve`, `Expire` |
| `client.Customers` | `Create`, `Retrieve`, `Update`, `List`, `ListAll` |
| `client.Products` | `Create`, `Retrieve`, `List`, `ListAll` |
| `client.Subscriptions` | `Create`, `Retrieve`, `List`, `ListAll`, `Update`, `Cancel`, `Pause`, `Resume` |
| `client.Payments` | `Retrieve`, `List`, `ListAll` |
| `client.Refunds` | `Create`, `Retrieve` |
| `client.Invoices` | `Retrieve`, `List`, `ListAll`, `Pay`, `PDF` |
| `client.PaymentMethods` | `List`, `ListAll`, `Retrieve`, `Detach` |
| `client.BillingPortalSessions` | `Create` |
| `client.WebhookEndpoints` | `Create`, `Retrieve`, `Update`, `List`, `ListAll`, `Delete` |
| `client.PromotionCodes` | `Create`, `Retrieve`, `List`, `ListAll` |
| Package functions | `yovo.ConstructEvent`, `yovo.VerifySignature`, `yovo.ComputeSignature` |

Not in `yovo-go` yet — call over HTTP (`references/authentication.md`): `GET /refunds`, `PATCH /promotion_codes/{id}`, `/checkout/styles`, `/events` + `/events/{id}/resend`, `POST /webhook_endpoints/{id}/test`.
