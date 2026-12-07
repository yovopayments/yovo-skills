# Verifying `Yovo-Signature`

## Algorithm

Header: `Yovo-Signature: t=1710000500,v1=5f2c…` (also sent: `User-Agent: Yovo-Webhooks/v1`, `Yovo-Version: 2026-11-19`).

1. Split the header on `,`; each part is `key=value` (split on the **first** `=`). Read `t` (unix seconds) and every `v1` (normally one; if several are present, accept a match on any of them).
2. Reject if `t` is missing/non-numeric or `|now - t| > 300` seconds (replay protection).
3. `expected = hex(HMAC_SHA256(key = whsec_secret_string, message = t + "." + rawBody))`. Use the full secret string including the `whsec_` prefix as the key bytes.
4. Accept if any `v1` equals `expected` using a **constant-time** comparison.
5. Only then `JSON.parse` the raw body.

The raw body must be the exact bytes received. Re-serializing parsed JSON changes whitespace/key order and breaks the HMAC.

## Node.js (no SDK)

```ts
// lib/yovo-webhook.ts
import crypto from "node:crypto";

const TOLERANCE_SECONDS = 300;

export function verifyYovoSignature(rawBody: string | Buffer, header: string | null | undefined, secret: string): boolean {
 if (!header) return false;
 let t: number | undefined;
 const v1s: string[] = [];
 for (const part of header.split(",")) {
 const i = part.indexOf("=");
 if (i === -1) continue;
 const k = part.slice(0, i).trim();
 const v = part.slice(i + 1).trim();
 if (k === "t") t = Number(v);
 if (k === "v1") v1s.push(v);
 }
 if (!t || !Number.isFinite(t) || v1s.length === 0) return false;
 if (Math.abs(Math.floor(Date.now() / 1000) - t) > TOLERANCE_SECONDS) return false;

 const body = typeof rawBody === "string" ? rawBody : rawBody.toString("utf8");
 const expected = Buffer.from(crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex"));
 return v1s.some((sig) => {
 const got = Buffer.from(sig);
 return got.length === expected.length && crypto.timingSafeEqual(got, expected);
 });
}
```

With `@yovopayments/node` installed instead: `yovo.webhooks.constructEvent(rawBody, header, secret)` verifies and returns the parsed event (and converts keys to camelCase, which webhook payloads already are, except metadata keys - see hub `objects-and-lists.md`). It throws `SignatureVerificationError` on failure.

### Express

Mount the webhook route with a raw parser **before** any global `express.json()`:

```ts
import express from "express";
import { verifyYovoSignature } from "./lib/yovo-webhook";
import { handleYovoEvent } from "./lib/yovo-events";

const app = express();

app.post("/webhooks/yovo", express.raw({ type: "application/json" }), async (req, res) => {
 const raw = req.body as Buffer; // Buffer because of express.raw
 if (!verifyYovoSignature(raw, req.header("Yovo-Signature"), process.env.YOVO_WEBHOOK_SECRET!)) {
 return res.status(400).send("invalid signature");
 }
 const event = JSON.parse(raw.toString("utf8"));
 try {
 await handleYovoEvent(event); // dedupe + dispatch, see fulfillment.md
 } catch (err) {
 console.error("yovo webhook failed", event.id, err);
 return res.status(500).send("retry"); // only for infrastructure failures
 }
 res.sendStatus(200);
});

app.use(express.json()); // everything else
```

### Next.js App Router (`app/api/webhooks/yovo/route.ts`)

```ts
import { verifyYovoSignature } from "@/lib/yovo-webhook";
import { handleYovoEvent } from "@/lib/yovo-events";

export const runtime = "nodejs"; // node:crypto
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
 const raw = await req.text(); // NOT req.json()
 if (!verifyYovoSignature(raw, req.headers.get("yovo-signature"), process.env.YOVO_WEBHOOK_SECRET!)) {
 return new Response("invalid signature", { status: 400 });
 }
 await handleYovoEvent(JSON.parse(raw));
 return new Response("ok");
}
```

Pages Router (`pages/api/webhooks/yovo.ts`): set `export const config = { api: { bodyParser: false } }` and read the stream into a Buffer before verifying.

Exclude the route from auth middleware, CSRF protection, and i18n redirects (`middleware.ts` matchers).

### Fastify

```ts
fastify.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => done(null, body));
fastify.post("/webhooks/yovo", async (req, reply) => {
 const raw = req.body as string;
 if (!verifyYovoSignature(raw, req.headers["yovo-signature"] as string, process.env.YOVO_WEBHOOK_SECRET!)) {
 return reply.code(400).send("invalid signature");
 }
 await handleYovoEvent(JSON.parse(raw));
 return reply.send("ok");
});
```

(Scope the parser to an encapsulated plugin if other routes need parsed JSON.)

### Hono / Cloudflare Workers / Bun / Deno (Web Crypto)

```ts
async function verifyYovoSignatureWeb(raw: string, header: string | null, secret: string): Promise<boolean> {
 if (!header) return false;
 const parts = header.split(",").map((p) => { const i = p.indexOf("="); return [p.slice(0, i).trim(), p.slice(i + 1).trim()]; });
 const t = Number(parts.find(([k]) => k === "t")?.[1]);
 const v1s = parts.filter(([k]) => k === "v1").map(([, v]) => v);
 if (!Number.isFinite(t) || !v1s.length || Math.abs(Date.now() / 1000 - t) > 300) return false;
 const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
 const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${raw}`));
 const expected = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
 return v1s.some((sig) => sig.length === expected.length && timingSafeEqualStr(sig, expected));
}

function timingSafeEqualStr(a: string, b: string): boolean {
 let diff = 0;
 for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
 return diff === 0;
}

// Hono: app.post("/webhooks/yovo", async (c) => { const raw = await c.req.text(); ... })
```

## Python

```python
# yovo_webhook.py
import hashlib
import hmac
import time

TOLERANCE_SECONDS = 300


def verify_yovo_signature(raw_body: bytes, header: str | None, secret: str) -> bool:
    if not header:
        return False
    t, v1s = None, []
    for part in header.split(","):
        key, sep, value = part.strip().partition("=")
        if not sep:
            continue
        if key == "t":
            t = value
        elif key == "v1":
            v1s.append(value)
    try:
        ts = int(t)
    except (TypeError, ValueError):
        return False
    if not v1s or abs(int(time.time()) - ts) > TOLERANCE_SECONDS:
        return False
    expected = hmac.new(secret.encode(), f"{ts}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(expected, sig) for sig in v1s)
```

With the `yovo` package: `yovo.webhooks.construct_event(raw_body, header, secret)` raises `yovo.error.SignatureVerificationError`.

### Flask

```python
@app.post("/webhooks/yovo")
def yovo_webhook():
    raw = request.get_data()  # bytes, before request.json
    if not verify_yovo_signature(raw, request.headers.get("Yovo-Signature"), os.environ["YOVO_WEBHOOK_SECRET"]):
        return "invalid signature", 400
    handle_yovo_event(json.loads(raw))
    return "", 200
```

### FastAPI

```python
@app.post("/webhooks/yovo")
async def yovo_webhook(request: Request):
    raw = await request.body()
    if not verify_yovo_signature(raw, request.headers.get("yovo-signature"), os.environ["YOVO_WEBHOOK_SECRET"]):
        raise HTTPException(status_code=400, detail="invalid signature")
    await handle_yovo_event(json.loads(raw))
    return {"ok": True}
```

### Django

```python
@csrf_exempt
@require_POST
def yovo_webhook(request):
    raw = request.body
    if not verify_yovo_signature(raw, request.headers.get("Yovo-Signature"), settings.YOVO_WEBHOOK_SECRET):
        return HttpResponse("invalid signature", status=400)
    handle_yovo_event(json.loads(raw))
    return HttpResponse(status=200)
```

## Go

Prefer the official SDK (`github.com/yovopayments/yovo-go`):

```go
package handlers

import (
	"io"
	"net/http"

	yovo "github.com/yovopayments/yovo-go"
)

func YovoWebhook(w http.ResponseWriter, r *http.Request, secret string) {
	raw, _ := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	event, err := yovo.ConstructEvent(raw, r.Header.Get("Yovo-Signature"), secret)
	if err != nil {
		http.Error(w, "invalid signature", http.StatusBadRequest)
		return
	}
	_ = event // event.Type, event.UnmarshalData(&payload)
}
```

Hand-rolled verifier (same algorithm the SDK uses):

```go
func verifyYovoSignature(raw []byte, header, secret string) bool {
	var t int64
	var v1s []string
	for _, part := range strings.Split(header, ",") {
		k, v, ok := strings.Cut(strings.TrimSpace(part), "=")
		if !ok { continue }
		switch k {
		case "t":
			t, _ = strconv.ParseInt(v, 10, 64)
		case "v1":
			v1s = append(v1s, v)
		}
	}
	if t == 0 || len(v1s) == 0 { return false }
	if d := time.Now().Unix() - t; d > 300 || d < -300 { return false }
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(strconv.FormatInt(t, 10) + "."))
	mac.Write(raw)
	expected := hex.EncodeToString(mac.Sum(nil))
	for _, sig := range v1s {
		if hmac.Equal([]byte(sig), []byte(expected)) { return true }
	}
	return false
}
```

## PHP

```php
function verify_yovo_signature(string $raw, ?string $header, string $secret): bool {
 if (!$header) return false;
 $t = null; $v1s = [];
 foreach (explode(',', $header) as $part) {
 [$k, $v] = array_pad(explode('=', trim($part), 2), 2, null);
 if ($k === 't') $t = (int) $v;
 if ($k === 'v1' && $v !== null) $v1s[] = $v;
 }
 if (!$t || !$v1s || abs(time() - $t) > 300) return false;
 $expected = hash_hmac('sha256', $t . '.' . $raw, $secret);
 foreach ($v1s as $sig) if (hash_equals($expected, $sig)) return true;
 return false;
}

// $raw = file_get_contents('php://input'); (Laravel: $request->getContent())
```

## Testing your verifier

Unit-test with a self-signed payload:

```ts
const secret = "whsec_test";
const body = JSON.stringify({ id: "evt_1", type: "test.ping", createdAt: 0, data: {} });
const t = Math.floor(Date.now() / 1000);
const sig = crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
expect(verifyYovoSignature(body, `t=${t},v1=${sig}`, secret)).toBe(true);
expect(verifyYovoSignature(body + " ", `t=${t},v1=${sig}`, secret)).toBe(false);
expect(verifyYovoSignature(body, `t=${t - 600},v1=${sig}`, secret)).toBe(false);
```

Then end to end: `POST /webhook_endpoints/{id}/test` sends a real signed `test.ping` (see `endpoints-and-events-api.md`).
