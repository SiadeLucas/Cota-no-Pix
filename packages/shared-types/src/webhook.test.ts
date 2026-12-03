import { describe, expect, it } from "vitest";
import { signWebhook, verifyWebhook } from "./webhook";

const secret = "test-secret";
const body = '{"pix":[{"endToEndId":"E1","txid":"T1","valor":"510.00","horario":"x"}]}';

describe("webhook HMAC", () => {
  const now = 1_800_000_000;
  const sig = signWebhook(secret, now, body);

  it("accepts a fresh, correctly signed body", () => {
    expect(verifyWebhook(secret, body, sig, String(now), now + 10)).toBe("ok");
  });

  it("refuses a tampered body or a wrong secret", () => {
    expect(verifyWebhook(secret, body.replace("510", "999"), sig, String(now), now)).toBe(
      "invalid",
    );
    expect(verifyWebhook("other", body, sig, String(now), now)).toBe("invalid");
  });

  it("refuses replays outside the 5-minute window", () => {
    expect(verifyWebhook(secret, body, sig, String(now), now + 301)).toBe("stale");
  });

  it("refuses missing headers", () => {
    expect(verifyWebhook(secret, body, undefined, String(now), now)).toBe("missing");
    expect(verifyWebhook(secret, body, sig, "abc", now)).toBe("missing");
  });
});
