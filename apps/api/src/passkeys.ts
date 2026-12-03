import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import type { WebAuthnAccount } from "viem/account-abstraction";
import { bytesToHex, concat, numberToHex, type Hex } from "viem";

/**
 * Passkeys (WebAuthn, P-256): sign-in checks and the owner that signs the smart account's
 * user operations. The private key never leaves the person's device; the api only sees
 * public keys and signed assertions (docs: "Carteira Invisível").
 */

/** What the browser returns from navigator.credentials.get, as base64url strings. */
export interface PasskeyAssertion {
  credentialId: string;
  authenticatorData: string;
  clientDataJSON: string;
  signature: string;
}

/** The relying party: rpId is the site's host, origins are the pages allowed to ask. */
export interface RelyingParty {
  id: string;
  origins: string[];
}

interface ClientData {
  type: string;
  challenge: string;
  origin: string;
}

/** secp256r1 group order: signatures with s above n/2 are refused by the smart account. */
const P256_N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const FLAG_USER_PRESENT = 0x01;
const FLAG_USER_VERIFIED = 0x04;

export function fromB64url(value: string): Buffer {
  return Buffer.from(value, "base64url");
}

export function toB64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

/** x || y (64 bytes) of a P-256 public key given in SPKI form; throws for any other key. */
export function rawPublicKey(spkiB64url: string): Hex {
  const key = createPublicKey({ key: fromB64url(spkiB64url), format: "der", type: "spki" });
  if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") {
    throw new Error("not_p256");
  }
  const jwk = key.export({ format: "jwk" });
  if (!jwk.x || !jwk.y) throw new Error("not_p256");
  return bytesToHex(Buffer.concat([fromB64url(jwk.x), fromB64url(jwk.y)]));
}

export function parseClientData(clientDataJSON: string): ClientData {
  const data = JSON.parse(fromB64url(clientDataJSON).toString("utf-8")) as Partial<ClientData>;
  if (
    typeof data.type !== "string" ||
    typeof data.challenge !== "string" ||
    typeof data.origin !== "string"
  ) {
    throw new Error("invalid_client_data");
  }
  return data as ClientData;
}

/** Registration: the browser created the passkey for our page, answering a challenge we issued. */
export function checkRegistration(
  clientDataJSON: string,
  challenge: string,
  rp: RelyingParty,
): boolean {
  try {
    const data = parseClientData(clientDataJSON);
    return (
      data.type === "webauthn.create" &&
      data.challenge === challenge &&
      rp.origins.includes(data.origin)
    );
  } catch {
    return false;
  }
}

/**
 * Sign-in and sale confirmation: the assertion answers `challenge`, comes from our page,
 * the person was present and verified (Face ID / fingerprint / PIN), and the signature
 * matches the passkey's public key.
 */
export function verifyAssertion(
  assertion: PasskeyAssertion,
  publicKeySpki: string,
  challenge: Uint8Array,
  rp: RelyingParty,
): boolean {
  try {
    const data = parseClientData(assertion.clientDataJSON);
    if (data.type !== "webauthn.get") return false;
    if (data.challenge !== toB64url(challenge)) return false;
    if (!rp.origins.includes(data.origin)) return false;

    const authenticatorData = fromB64url(assertion.authenticatorData);
    if (authenticatorData.length < 37) return false;
    const rpIdHash = createHash("sha256").update(rp.id).digest();
    if (!authenticatorData.subarray(0, 32).equals(rpIdHash)) return false;
    const flags = authenticatorData[32] ?? 0;
    if (!(flags & FLAG_USER_PRESENT) || !(flags & FLAG_USER_VERIFIED)) return false;

    const clientDataHash = createHash("sha256")
      .update(fromB64url(assertion.clientDataJSON))
      .digest();
    const key = createPublicKey({ key: fromB64url(publicKeySpki), format: "der", type: "spki" });
    return verify(
      "sha256",
      Buffer.concat([authenticatorData, clientDataHash]),
      { key, dsaEncoding: "der" },
      fromB64url(assertion.signature),
    );
  } catch {
    return false;
  }
}

/** r and low-s of a DER-encoded ECDSA signature (WebAuthn returns DER). */
export function p256Signature(derB64url: string): { r: bigint; s: bigint } {
  const der = fromB64url(derB64url);
  let offset = 0;
  const expect = (tag: number) => {
    if (der[offset++] !== tag) throw new Error("invalid_signature");
  };
  const readLength = () => {
    const first = der[offset++] ?? 0;
    if (first < 0x80) return first;
    let length = 0;
    for (let i = 0; i < (first & 0x7f); i++) length = (length << 8) | (der[offset++] ?? 0);
    return length;
  };
  const readInteger = () => {
    expect(0x02);
    const length = readLength();
    const value = der.subarray(offset, offset + length);
    offset += length;
    return BigInt(`0x${value.toString("hex") || "0"}`);
  };
  expect(0x30);
  readLength();
  const r = readInteger();
  let s = readInteger();
  if (s > P256_N / 2n) s = P256_N - s;
  return { r, s };
}

/**
 * Smart account owner that hands over an assertion the person already made in the browser.
 * It refuses to sign anything but the user operation that assertion answers.
 */
export function assertionOwner(
  publicKey: Hex,
  assertion: PasskeyAssertion,
  expectedHash: Hex,
): WebAuthnAccount {
  const refuse = async (): Promise<never> => {
    throw new Error("unsupported");
  };
  return {
    id: assertion.credentialId,
    publicKey,
    type: "webAuthn",
    async sign({ hash }) {
      if (hash.toLowerCase() !== expectedHash.toLowerCase()) throw new Error("challenge_mismatch");
      const clientDataJSON = fromB64url(assertion.clientDataJSON).toString("utf-8");
      const { r, s } = p256Signature(assertion.signature);
      return {
        signature: concat([numberToHex(r, { size: 32 }), numberToHex(s, { size: 32 })]),
        webauthn: {
          authenticatorData: bytesToHex(fromB64url(assertion.authenticatorData)),
          clientDataJSON,
          challengeIndex: clientDataJSON.indexOf('"challenge":'),
          typeIndex: clientDataJSON.indexOf('"type":'),
          userVerificationRequired: true,
        },
        // Only the browser has the PublicKeyCredential object; nothing downstream reads it.
        raw: {} as Awaited<ReturnType<WebAuthnAccount["sign"]>>["raw"],
      };
    },
    signMessage: refuse,
    signTypedData: refuse,
  };
}

/** Owner used only to compute the account address (it cannot sign). */
export function addressOnlyOwner(publicKey: Hex): WebAuthnAccount {
  const refuse = async (): Promise<never> => {
    throw new Error("owner cannot sign here");
  };
  return {
    id: "address-only",
    publicKey,
    type: "webAuthn",
    sign: refuse,
    signMessage: refuse,
    signTypedData: refuse,
  };
}

/** One-time challenges for registration and sign-in. */
export class ChallengeStore {
  private readonly issued = new Map<string, number>();

  issue(): string {
    const now = Date.now();
    for (const [value, expires] of this.issued) if (expires < now) this.issued.delete(value);
    const challenge = toB64url(randomBytes(32));
    this.issued.set(challenge, now + CHALLENGE_TTL_MS);
    return challenge;
  }

  /** True once per issued, unexpired challenge. */
  consume(challenge: string): boolean {
    const expires = this.issued.get(challenge);
    this.issued.delete(challenge);
    return expires !== undefined && expires >= Date.now();
  }
}
