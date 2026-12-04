import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

import {
  EXAMPLE_EVENTS,
  buildDelivery,
  buildEnvelope,
  parseArgs,
  sign,
} from "../skills/yovo-webhooks/scripts/send-test-event.mjs";

const scriptPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../skills/yovo-webhooks/scripts/send-test-event.mjs",
);

function verifyYovoSignature(rawBody, header, secret, tolerance = 300) {
  if (!header) return false;
  let t;
  const v1s = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === "t") t = Number(v);
    if (k === "v1") v1s.push(v);
  }
  if (!t || !Number.isFinite(t) || v1s.length === 0) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - t) > tolerance) return false;
  const expected = Buffer.from(crypto.createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex"));
  return v1s.some((sig) => {
    const got = Buffer.from(sig);
    return got.length === expected.length && crypto.timingSafeEqual(got, expected);
  });
}

test("parseArgs parses defaults and flags", () => {
  const opts = parseArgs(["--url", "http://localhost:3000/webhooks/yovo", "--type", "invoice.paid", "--repeat", "2"]);
  assert.equal(opts.url, "http://localhost:3000/webhooks/yovo");
  assert.equal(opts.type, "invoice.paid");
  assert.equal(opts.repeat, 2);
  assert.equal(opts.tamper, false);
  assert.equal(opts.stale, false);
});

test("parseArgs rejects invalid repeat values", () => {
  assert.throws(() => parseArgs(["--repeat", "0"]), /--repeat/);
  assert.throws(() => parseArgs(["--repeat", "11"]), /--repeat/);
});

test("buildDelivery produces valid Yovo-Signature for payment.paid", () => {
  const secret = "whsec_test_1234567890";
  const envelope = buildEnvelope({ type: "payment.paid", now: new Date() });
  const delivery = buildDelivery({ envelope, secret, now: new Date() });

  assert.equal(delivery.headers["User-Agent"], "Yovo-Webhooks/v1");
  assert.equal(delivery.headers["Yovo-Version"], "2026-11-19");
  assert.equal(verifyYovoSignature(delivery.raw, delivery.headers["Yovo-Signature"], secret), true);
  assert.equal(
    delivery.headers["Yovo-Signature"],
    `t=${delivery.timestamp},v1=${sign(secret, delivery.timestamp, delivery.raw)}`,
  );
});

test("buildDelivery --tamper and --stale fail verification", () => {
  const secret = "whsec_test_1234567890";
  const envelope = buildEnvelope({ type: "payment.paid" });

  const tampered = buildDelivery({ envelope, secret, tamper: true });
  assert.equal(verifyYovoSignature(tampered.raw, tampered.headers["Yovo-Signature"], secret), false);

  const stale = buildDelivery({ envelope, secret, stale: true });
  assert.equal(verifyYovoSignature(stale.raw, stale.headers["Yovo-Signature"], secret), false);
});

test("built-in example events include core fulfillment and lifecycle events", () => {
  for (const type of [
    "payment.paid",
    "payment.failed",
    "checkout.session.completed",
    "invoice.paid",
    "invoice.uncollectible",
    "subscription.canceled",
    "refund.updated",
    "test.ping",
  ]) {
    assert.ok(type in EXAMPLE_EVENTS, `missing example event ${type}`);
  }
});

test("CLI end-to-end validates valid, repeated, tampered, and stale deliveries", async () => {
  const secret = "whsec_local_e2e_secret";
  const seen = new Set();
  let fulfilledCount = 0;

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const ok = verifyYovoSignature(raw, req.headers["yovo-signature"], secret);
      if (!ok) {
        res.statusCode = 400;
        res.end("invalid signature");
        return;
      }
      const event = JSON.parse(raw);
      if (!seen.has(event.id)) {
        seen.add(event.id);
        fulfilledCount++;
      }
      res.statusCode = 200;
      res.end("ok");
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/webhooks/yovo`;

  try {
    await execFileAsync(process.execPath, [scriptPath, "--url", url, "--secret", secret, "--repeat", "2"]);
    assert.equal(fulfilledCount, 1);

    await execFileAsync(process.execPath, [scriptPath, "--url", url, "--secret", secret, "--tamper"]);
    await execFileAsync(process.execPath, [scriptPath, "--url", url, "--secret", secret, "--stale"]);
    assert.equal(fulfilledCount, 1);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
