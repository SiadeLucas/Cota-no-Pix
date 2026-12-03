import { createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { hexToBytes, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import {
  assertionOwner,
  ChallengeStore,
  p256Signature,
  rawPublicKey,
  toB64url,
  verifyAssertion,
} from "./passkeys";
import { SoftPasskey } from "./soft-passkey";

const RP = { id: "localhost", origins: ["http://localhost:3000"] };
const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const HASH = `0x${"ab".repeat(32)}` as Hex;

/** DER encoding of (r, s), the format WebAuthn returns. */
function der(r: bigint, s: bigint): string {
  const int = (v: bigint) => {
    let bytes = Buffer.from(v.toString(16).padStart(64, "0"), "hex");
    while (bytes.length > 1 && bytes[0] === 0 && (bytes[1] ?? 0) < 0x80) bytes = bytes.subarray(1);
    if ((bytes[0] ?? 0) >= 0x80) bytes = Buffer.concat([Buffer.from([0]), bytes]);
    return Buffer.concat([Buffer.from([0x02, bytes.length]), bytes]);
  };
  const body = Buffer.concat([int(r), int(s)]);
  return Buffer.concat([Buffer.from([0x30, body.length]), body]).toString("base64url");
}

describe("passkey checks", () => {
  it("accepts an assertion over the challenge, from our page, with the person verified", () => {
    const passkey = new SoftPasskey();
    const challenge = hexToBytes(HASH);
    expect(verifyAssertion(passkey.assert(challenge), passkey.publicKey, challenge, RP)).toBe(true);
  });

  it.each([
    ["another challenge", () => new SoftPasskey(), new Uint8Array(32), RP],
    ["another site", () => new SoftPasskey("https://evil.example"), hexToBytes(HASH), RP],
    [
      "another rp id",
      () => new SoftPasskey("http://localhost:3000", "evil.example"),
      hexToBytes(HASH),
      RP,
    ],
  ])("refuses %s", (_name, make, challengeToSign, rp) => {
    const passkey = make();
    const assertion = passkey.assert(challengeToSign);
    expect(verifyAssertion(assertion, passkey.publicKey, hexToBytes(HASH), rp)).toBe(false);
  });

  it("refuses when the person was not verified, or the signature is from another key", () => {
    const passkey = new SoftPasskey();
    const challenge = hexToBytes(HASH);
    expect(
      verifyAssertion(passkey.assert(challenge, { flags: 0x01 }), passkey.publicKey, challenge, RP),
    ).toBe(false);
    const other = new SoftPasskey();
    expect(verifyAssertion(other.assert(challenge), passkey.publicKey, challenge, RP)).toBe(false);
  });

  it("reads x || y from the SPKI public key and refuses non P-256 keys", () => {
    const passkey = new SoftPasskey();
    const jwk = createPublicKey({
      key: Buffer.from(passkey.publicKey, "base64url"),
      format: "der",
      type: "spki",
    }).export({ format: "jwk" });
    const expected = `0x${Buffer.concat([
      Buffer.from(jwk.x ?? "", "base64url"),
      Buffer.from(jwk.y ?? "", "base64url"),
    ]).toString("hex")}`;
    expect(rawPublicKey(passkey.publicKey)).toBe(expected);

    const ed = generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" });
    expect(() => rawPublicKey(toB64url(ed))).toThrow("not_p256");
  });

  it("turns a DER signature into (r, low s), still valid for the key", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const message = Buffer.from("cota no pix");
    const raw = sign("sha256", message, { key: privateKey, dsaEncoding: "ieee-p1363" });
    const r = BigInt(`0x${raw.subarray(0, 32).toString("hex")}`);
    const s = BigInt(`0x${raw.subarray(32).toString("hex")}`);
    const high = s > N / 2n ? s : N - s;

    const parsed = p256Signature(der(r, high));
    expect(parsed.r).toBe(r);
    expect(parsed.s).toBe(N - high);
    expect(parsed.s <= N / 2n).toBe(true);
    const p1363 = Buffer.from(
      parsed.r.toString(16).padStart(64, "0") + parsed.s.toString(16).padStart(64, "0"),
      "hex",
    );
    expect(verify("sha256", message, { key: publicKey, dsaEncoding: "ieee-p1363" }, p1363)).toBe(
      true,
    );
  });

  it("hands the assertion to the smart account only for the operation it answers", async () => {
    const passkey = new SoftPasskey();
    const assertion = passkey.assert(hexToBytes(HASH));
    const owner = assertionOwner(rawPublicKey(passkey.publicKey), assertion, HASH);
    const { signature, webauthn } = await owner.sign({ hash: HASH });
    expect(signature).toMatch(/^0x[0-9a-f]{128}$/);
    expect(webauthn.clientDataJSON.slice(webauthn.typeIndex)).toMatch(/^"type":"webauthn\.get"/);
    expect(webauthn.clientDataJSON.slice(webauthn.challengeIndex)).toMatch(
      new RegExp(`^"challenge":"${toB64url(hexToBytes(HASH))}"`),
    );
    await expect(owner.sign({ hash: `0x${"00".repeat(32)}` })).rejects.toThrow(
      "challenge_mismatch",
    );
  });

  it("issues one-time challenges", () => {
    const store = new ChallengeStore();
    const challenge = store.issue();
    expect(store.consume(challenge)).toBe(true);
    expect(store.consume(challenge)).toBe(false);
    expect(store.consume("never-issued")).toBe(false);
  });
});
