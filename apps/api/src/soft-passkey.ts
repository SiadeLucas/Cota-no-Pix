import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";
import type { PasskeyAssertion } from "./passkeys";

/**
 * Software authenticator: produces the same registration and assertion data a phone's passkey
 * does (P-256, user verified). Used by the tests, the end-to-end script and the visitor mode
 * (judges try the app without biometrics; their test-network account's key stays on the api).
 */
export class SoftPasskey {
  readonly credentialId: string;
  readonly publicKey: string;
  private readonly privateKey: KeyObject;

  constructor(
    private readonly origin = "http://localhost:3000",
    private readonly rpId = "localhost",
    saved?: { privateKey: string; credentialId: string },
  ) {
    if (saved) {
      this.privateKey = createPrivateKey({
        key: Buffer.from(saved.privateKey, "base64url"),
        format: "der",
        type: "pkcs8",
      });
      this.credentialId = saved.credentialId;
    } else {
      this.privateKey = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
      this.credentialId = randomBytes(16).toString("base64url");
    }
    this.publicKey = createPublicKey(this.privateKey)
      .export({ format: "der", type: "spki" })
      .toString("base64url");
  }

  /** PKCS#8 private key (base64url), to keep a visitor account usable across restarts. */
  exportPrivateKey(): string {
    return this.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url");
  }

  /** What navigator.credentials.create gives the page (attestation "none"). */
  registration(challenge: string) {
    return {
      credentialId: this.credentialId,
      publicKey: this.publicKey,
      clientDataJSON: this.clientData("webauthn.create", challenge),
    };
  }

  /** What navigator.credentials.get gives the page for `challenge` (base64url or raw bytes). */
  assert(challenge: string | Uint8Array, options: { flags?: number } = {}): PasskeyAssertion {
    const encoded =
      typeof challenge === "string" ? challenge : Buffer.from(challenge).toString("base64url");
    const clientDataJSON = this.clientData("webauthn.get", encoded);
    const authenticatorData = Buffer.concat([
      createHash("sha256").update(this.rpId).digest(),
      Buffer.from([options.flags ?? 0x05]),
      Buffer.from([0, 0, 0, 1]),
    ]);
    const clientDataHash = createHash("sha256")
      .update(Buffer.from(clientDataJSON, "base64url"))
      .digest();
    const signature = sign("sha256", Buffer.concat([authenticatorData, clientDataHash]), {
      key: this.privateKey,
      dsaEncoding: "der",
    });
    return {
      credentialId: this.credentialId,
      authenticatorData: authenticatorData.toString("base64url"),
      clientDataJSON,
      signature: signature.toString("base64url"),
    };
  }

  private clientData(type: string, challenge: string): string {
    return Buffer.from(
      JSON.stringify({ type, challenge, origin: this.origin, crossOrigin: false }),
    ).toString("base64url");
  }
}
