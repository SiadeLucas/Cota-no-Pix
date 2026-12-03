import { createHmac, timingSafeEqual } from "node:crypto";

/** Headers of the simulated PSP webhook (the real Pix arrangement authenticates with mTLS). */
export const SIGNATURE_HEADER = "x-pix-signature";
export const TIMESTAMP_HEADER = "x-pix-timestamp";
/** Webhooks older or newer than this are refused (replay protection). */
export const MAX_SKEW_SECONDS = 300;

export function signWebhook(secret: string, timestamp: number, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

export type WebhookCheck = "ok" | "missing" | "stale" | "invalid";

/** Constant-time check of the HMAC and of the timestamp window. */
export function verifyWebhook(
  secret: string,
  rawBody: string,
  signature: string | undefined,
  timestamp: string | undefined,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): WebhookCheck {
  if (!signature || !timestamp || !/^\d+$/.test(timestamp)) return "missing";
  const ts = Number(timestamp);
  if (Math.abs(nowSeconds - ts) > MAX_SKEW_SECONDS) return "stale";
  const expected = Buffer.from(signWebhook(secret, ts, rawBody), "hex");
  const given = Buffer.from(signature, "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return "invalid";
  return "ok";
}
