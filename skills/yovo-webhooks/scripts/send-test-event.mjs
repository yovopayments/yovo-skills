#!/usr/bin/env node
// Send a signed Yovo webhook event to a local handler without a tunnel or
// dashboard setup. Signs payloads with Yovo-Signature: t=<unix>,v1=<hex>
// (HMAC-SHA256 of `${t}.${rawBody}` keyed with the full whsec_ secret).
// Node 18+, zero dependencies.
//
// Examples:
//   node send-test-event.mjs --url http://localhost:3000/webhooks/yovo
//   node send-test-event.mjs --url http://localhost:3000/webhooks/yovo --type invoice.paid --repeat 2
//   node send-test-event.mjs --url http://localhost:3000/webhooks/yovo --tamper
//   node send-test-event.mjs --url http://localhost:3000/webhooks/yovo --stale
//   node send-test-event.mjs --list-types

import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_API_VERSION = "2026-11-19";
const DEFAULT_DEADLINE_MS = 10_000;
const STALE_OFFSET_SECONDS = 600; // > 300s replay tolerance

const HELP = `Usage: send-test-event.mjs --url <handler URL> [options]

  --url <url>             Your webhook handler (http or https)
  --secret <whsec_...>    Signing secret (default: $YOVO_WEBHOOK_SECRET)
  --type <event>          Event type (default: payment.paid)
  --data <file.json>      Custom full envelope or just the "data" object
  --event-id <evt_...>    Explicit event id (default: generated evt_<uuid>)
  --repeat <n>            Send the same delivery n times (1-10) to test dedupe
  --tamper                Sign with the wrong secret (handler must reject with non-2xx)
  --stale                 Use a timestamp 10m in the past (handler must reject with non-2xx)
  --deadline-ms <ms>      Fail if response is slower than this (default: ${DEFAULT_DEADLINE_MS})
  --list-types            Print supported built-in event types and exit`;

export const EXAMPLE_EVENTS = {
  "payment.paid": {
    id: "pay_00000000-0000-4000-8000-000000000001",
    status: "paid",
    amount: 4900,
    currency: "eur",
    checkoutSessionId: "cs_00000000-0000-4000-8000-000000000001",
    customerId: "cus_00000000-0000-4000-8000-000000000001",
    metadata: { order_id: "order_123" },
  },
  "payment.processing": {
    id: "pay_00000000-0000-4000-8000-000000000002",
    status: "processing",
    amount: 4900,
    currency: "eur",
    checkoutSessionId: "cs_00000000-0000-4000-8000-000000000002",
    customerId: "cus_00000000-0000-4000-8000-000000000001",
    metadata: { order_id: "order_123" },
  },
  "payment.failed": {
    id: "pay_00000000-0000-4000-8000-000000000003",
    status: "failed",
    amount: 4900,
    currency: "eur",
    checkoutSessionId: "cs_00000000-0000-4000-8000-000000000003",
    customerId: "cus_00000000-0000-4000-8000-000000000001",
    metadata: { order_id: "order_123" },
  },
  "checkout.session.completed": {
    id: "cs_00000000-0000-4000-8000-000000000001",
    mode: "payment",
    amount: 4900,
    currency: "eur",
    customerId: "cus_00000000-0000-4000-8000-000000000001",
    subscriptionId: null,
    metadata: { order_id: "order_123" },
  },
  "checkout.session.expired": {
    id: "cs_00000000-0000-4000-8000-000000000004",
    mode: "payment",
    amount: 4900,
    currency: "eur",
    customerId: null,
    subscriptionId: null,
    metadata: { order_id: "order_123" },
  },
  "subscription.created": {
    id: "sub_00000000-0000-4000-8000-000000000001",
    status: "active",
    customerId: "cus_00000000-0000-4000-8000-000000000001",
    productId: "prod_00000000-0000-4000-8000-000000000001",
    amount: 2900,
    currency: "eur",
    intervalUnit: "month",
    intervalCount: 1,
    installment: null,
    currentPeriodEnd: Math.floor(Date.now() / 1000) + 30 * 86400,
    nextInvoiceAt: Math.floor(Date.now() / 1000) + 30 * 86400,
    metadata: { account_id: "acct_42" },
  },
  "subscription.updated": {
    id: "sub_00000000-0000-4000-8000-000000000001",
    status: "active",
    customerId: "cus_00000000-0000-4000-8000-000000000001",
    productId: "prod_00000000-0000-4000-8000-000000000001",
    amount: 2900,
    currency: "eur",
    intervalUnit: "month",
    intervalCount: 1,
    installment: null,
    currentPeriodEnd: Math.floor(Date.now() / 1000) + 30 * 86400,
    nextInvoiceAt: Math.floor(Date.now() / 1000) + 30 * 86400,
    metadata: { account_id: "acct_42" },
  },
  "subscription.canceled": {
    id: "sub_00000000-0000-4000-8000-000000000001",
    status: "canceled",
    customerId: "cus_00000000-0000-4000-8000-000000000001",
    productId: "prod_00000000-0000-4000-8000-000000000001",
    amount: 2900,
    currency: "eur",
    intervalUnit: "month",
    intervalCount: 1,
    installment: null,
    currentPeriodEnd: Math.floor(Date.now() / 1000),
    nextInvoiceAt: null,
    metadata: { account_id: "acct_42" },
  },
  "subscription.paused": {
    id: "sub_00000000-0000-4000-8000-000000000001",
    status: "paused",
    customerId: "cus_00000000-0000-4000-8000-000000000001",
    productId: "prod_00000000-0000-4000-8000-000000000001",
    amount: 2900,
    currency: "eur",
    intervalUnit: "month",
    intervalCount: 1,
    installment: null,
    currentPeriodEnd: Math.floor(Date.now() / 1000) + 15 * 86400,
    nextInvoiceAt: null,
    metadata: { account_id: "acct_42" },
  },
  "subscription.resumed": {
    id: "sub_00000000-0000-4000-8000-000000000001",
    status: "active",
    customerId: "cus_00000000-0000-4000-8000-000000000001",
    productId: "prod_00000000-0000-4000-8000-000000000001",
    amount: 2900,
    currency: "eur",
    intervalUnit: "month",
    intervalCount: 1,
    installment: null,
    currentPeriodEnd: Math.floor(Date.now() / 1000) + 30 * 86400,
    nextInvoiceAt: Math.floor(Date.now() / 1000) + 30 * 86400,
    metadata: { account_id: "acct_42" },
  },
  "invoice.created": {
    id: "inv_00000000-0000-4000-8000-000000000001",
    subscriptionId: "sub_00000000-0000-4000-8000-000000000001",
    customerId: null,
    amount: 2900,
    currency: "eur",
    metadata: {},
  },
  "invoice.paid": {
    id: "inv_00000000-0000-4000-8000-000000000001",
    subscriptionId: "sub_00000000-0000-4000-8000-000000000001",
    customerId: null,
    amount: 2900,
    currency: "eur",
    metadata: {},
  },
  "invoice.payment_failed": {
    id: "inv_00000000-0000-4000-8000-000000000001",
    subscriptionId: "sub_00000000-0000-4000-8000-000000000001",
    customerId: null,
    amount: 2900,
    currency: "eur",
    metadata: {},
  },
  "invoice.uncollectible": {
    id: "inv_00000000-0000-4000-8000-000000000001",
    subscriptionId: "sub_00000000-0000-4000-8000-000000000001",
    customerId: null,
    amount: 2900,
    currency: "eur",
    metadata: {},
  },
  "invoice.voided": {
    id: "inv_00000000-0000-4000-8000-000000000001",
    subscriptionId: "sub_00000000-0000-4000-8000-000000000001",
    customerId: null,
    amount: 2900,
    currency: "eur",
    metadata: {},
  },
  "refund.created": {
    id: "re_00000000-0000-4000-8000-000000000001",
    paymentId: "pay_00000000-0000-4000-8000-000000000001",
    amount: 1000,
    currency: "eur",
    status: "pending",
    reason: "CUSTOMER_REQUEST",
    failureReason: null,
    created: Math.floor(Date.now() / 1000),
  },
  "refund.updated": {
    id: "re_00000000-0000-4000-8000-000000000001",
    paymentId: "pay_00000000-0000-4000-8000-000000000001",
    amount: 1000,
    currency: "eur",
    status: "succeeded",
    reason: "CUSTOMER_REQUEST",
    failureReason: null,
    created: Math.floor(Date.now() / 1000),
  },
  "payment.refunded": {
    id: "pay_00000000-0000-4000-8000-000000000001",
    status: "refunded",
    amount: 4900,
    currency: "eur",
    checkoutSessionId: "cs_00000000-0000-4000-8000-000000000001",
    customerId: "cus_00000000-0000-4000-8000-000000000001",
    metadata: { order_id: "order_123" },
    refundedAmount: 4900,
    refundStatus: "pending",
    refundId: "re_00000000-0000-4000-8000-000000000001",
  },
  "payment.refund.updated": {
    id: "pay_00000000-0000-4000-8000-000000000001",
    status: "refunded",
    amount: 4900,
    currency: "eur",
    checkoutSessionId: "cs_00000000-0000-4000-8000-000000000001",
    customerId: "cus_00000000-0000-4000-8000-000000000001",
    metadata: { order_id: "order_123" },
    refundedAmount: 4900,
    refundStatus: "succeeded",
    refundId: "re_00000000-0000-4000-8000-000000000001",
  },
  "payment.dispute.created": {
    id: "dp_00000000-0000-4000-8000-000000000001",
    object: "dispute",
    payment: "pay_00000000-0000-4000-8000-000000000001",
    status: "open",
    amount: 4900,
    currency: "eur",
    reason: "fraudulent",
  },
  "payment.dispute.closed": {
    id: "dp_00000000-0000-4000-8000-000000000001",
    object: "dispute",
    payment: "pay_00000000-0000-4000-8000-000000000001",
    status: "won",
    amount: 4900,
    currency: "eur",
    reason: "fraudulent",
  },
  "customer.created": {
    id: "cus_00000000-0000-4000-8000-000000000001",
    object: "customer",
    email: "buyer@example.com",
    name: "Ada Lovelace",
    metadata: { account_id: "acct_42" },
    created: Math.floor(Date.now() / 1000),
  },
  "customer.updated": {
    id: "cus_00000000-0000-4000-8000-000000000001",
    object: "customer",
    email: "buyer@example.com",
    name: "Ada Lovelace",
    metadata: { account_id: "acct_42" },
    created: Math.floor(Date.now() / 1000),
  },
  "payment_method.attached": {
    id: "pm_00000000-0000-4000-8000-000000000001",
    object: "payment_method",
    type: "card",
    customer: "cus_00000000-0000-4000-8000-000000000001",
    card: { brand: "visa", last4: "4242", exp_month: 3, exp_year: 2029 },
  },
  "payment_method.detached": {
    id: "pm_00000000-0000-4000-8000-000000000001",
    object: "payment_method",
    type: "card",
    customer: "cus_00000000-0000-4000-8000-000000000001",
    card: { brand: "visa", last4: "4242", exp_month: 3, exp_year: 2029 },
  },
  "test.ping": {},
};

export function parseArgs(argv) {
  const opts = {
    type: "payment.paid",
    repeat: 1,
    tamper: false,
    stale: false,
    listTypes: false,
    deadlineMs: DEFAULT_DEADLINE_MS,
  };
  const valueFlags = {
    "--url": "url",
    "--secret": "secret",
    "--type": "type",
    "--data": "data",
    "--event-id": "eventId",
    "--repeat": "repeat",
    "--deadline-ms": "deadlineMs",
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--tamper") opts.tamper = true;
    else if (arg === "--stale") opts.stale = true;
    else if (arg === "--list-types") opts.listTypes = true;
    else if (arg === "-h" || arg === "--help") opts.help = true;
    else if (valueFlags[arg]) {
      if (i + 1 >= argv.length) throw new Error(`${arg} needs a value`);
      opts[valueFlags[arg]] = argv[++i];
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  opts.repeat = Number(opts.repeat);
  if (!Number.isInteger(opts.repeat) || opts.repeat < 1 || opts.repeat > 10) {
    throw new Error("--repeat must be an integer between 1 and 10");
  }
  opts.deadlineMs = Number(opts.deadlineMs);
  if (!Number.isFinite(opts.deadlineMs) || opts.deadlineMs <= 0) {
    throw new Error("--deadline-ms must be a positive number");
  }
  return opts;
}

/** Computes Yovo HMAC-SHA256 hex digest over `${timestamp}.${rawBody}` using the full whsec_ secret. */
export function sign(secret, timestamp, rawBody) {
  return createHmac("sha256", Buffer.from(secret, "utf8"))
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
}

export function newEventId() {
  return `evt_${randomUUID()}`;
}

export function buildEnvelope({ type = "payment.paid", data, eventId = newEventId(), now = new Date() } = {}) {
  const createdAt = Math.floor(now.getTime() / 1000);
  if (data !== undefined) {
    if (data && typeof data === "object" && "type" in data && "data" in data) {
      return {
        id: data.id ?? eventId,
        type: data.type,
        createdAt: data.createdAt ?? createdAt,
        data: data.data,
      };
    }
    return { id: eventId, type, createdAt, data };
  }
  if (!(type in EXAMPLE_EVENTS)) {
    throw new Error(`Unknown built-in event type "${type}". Run --list-types or pass --data <file.json>.`);
  }
  return {
    id: eventId,
    type,
    createdAt,
    data: structuredClone(EXAMPLE_EVENTS[type]),
  };
}

export function buildDelivery({
  envelope,
  secret,
  now = new Date(),
  tamper = false,
  stale = false,
  apiVersion = DEFAULT_API_VERSION,
}) {
  const raw = JSON.stringify(envelope);
  const unix = Math.floor(now.getTime() / 1000) - (stale ? STALE_OFFSET_SECONDS : 0);
  const signingKey = tamper ? `${secret}-wrong` : secret;
  const sig = sign(signingKey, unix, raw);
  return {
    raw,
    timestamp: unix,
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Yovo-Webhooks/v1",
      "Yovo-Version": apiVersion,
      "Yovo-Signature": `t=${unix},v1=${sig}`,
    },
  };
}

async function send(url, delivery) {
  const started = Date.now();
  const res = await fetch(url, {
    method: "POST",
    headers: delivery.headers,
    body: delivery.raw,
    redirect: "manual",
  });
  const text = await res.text();
  return { status: res.status, ms: Date.now() - started, body: text.slice(0, 300) };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(HELP);
    return;
  }
  if (opts.listTypes) {
    console.log(Object.keys(EXAMPLE_EVENTS).join("\n"));
    return;
  }
  if (!opts.url || !/^https?:\/\//.test(opts.url)) {
    throw new Error(`--url must be an http(s) URL.\n\n${HELP}`);
  }
  const secret = opts.secret ?? process.env.YOVO_WEBHOOK_SECRET;
  if (!secret) {
    throw new Error("No signing secret: pass --secret or set YOVO_WEBHOOK_SECRET.");
  }

  const customData = opts.data ? JSON.parse(readFileSync(opts.data, "utf8")) : undefined;
  const envelope = buildEnvelope({
    type: opts.type,
    data: customData,
    eventId: opts.eventId ?? newEventId(),
  });
  const delivery = buildDelivery({
    envelope,
    secret,
    tamper: opts.tamper,
    stale: opts.stale,
  });

  const label = opts.tamper ? "Tampered" : opts.stale ? "Stale" : "Signed";
  const expectReject = opts.tamper || opts.stale;
  console.log(`${label} ${envelope.type} delivery ${envelope.id} -> ${opts.url}`);

  let ok = true;
  for (let attempt = 1; attempt <= opts.repeat; attempt++) {
    const result = await send(opts.url, delivery);
    const accepted = result.status >= 200 && result.status < 300;
    console.log(
      `  attempt ${attempt}: HTTP ${result.status} in ${result.ms} ms${result.body ? ` - ${result.body}` : ""}`,
    );
    if (expectReject) {
      if (accepted) {
        ok = false;
        console.log(
          opts.tamper
            ? "  FAIL: handler accepted a tampered signature. Verify Yovo-Signature on the raw body and return 400."
            : "  FAIL: handler accepted a stale timestamp (> 300s). Enforce replay-window tolerance and return 400.",
        );
      }
    } else {
      if (!accepted) {
        ok = false;
        console.log("  FAIL: yovo treats any non-2xx (including redirects) as a failed delivery and retries.");
      }
      if (result.ms > opts.deadlineMs) {
        ok = false;
        console.log(`  FAIL: response took ${result.ms} ms (> ${opts.deadlineMs} ms). Return 200 fast and queue heavy work.`);
      }
    }
  }

  if (!expectReject && opts.repeat > 1) {
    console.log("Check your DB/logs: fulfillment should have run once and skipped duplicates (same evt_ id).");
  }
  if (ok) {
    console.log(expectReject ? "PASS: invalid delivery rejected." : "PASS");
  }
  process.exitCode = ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
