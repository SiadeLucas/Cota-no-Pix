/**
 * Passkeys in the browser (WebAuthn, P-256). The private key is created and kept by the
 * phone's secure hardware; the page only receives public data and signed answers, sent to
 * the api as base64url strings. Client-side only.
 */

export interface PasskeyRegistration {
  credentialId: string;
  /** P-256 public key, SPKI base64url. */
  publicKey: string;
  clientDataJSON: string;
}

export interface PasskeyAssertion {
  credentialId: string;
  authenticatorData: string;
  clientDataJSON: string;
  signature: string;
}

/** ES256: ECDSA on P-256 with SHA-256, the curve the smart account verifies on-chain. */
const ES256 = -7;
const TIMEOUT_MS = 60_000;

export function toB64url(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64url(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "="));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

export function passkeysAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential === "function";
}

/** The person closed the Face ID / fingerprint prompt or it timed out. */
export function isCancelled(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === "NotAllowedError" || error.name === "AbortError")
  );
}

/** Creates the passkey that owns the person's account (discoverable, user verification). */
export async function createPasskey(
  email: string,
  challenge: string,
): Promise<PasskeyRegistration> {
  const credential = (await navigator.credentials.create({
    publicKey: {
      rp: { name: "Cota no Pix" },
      user: {
        id: crypto.getRandomValues(new Uint8Array(16)),
        name: email,
        displayName: email,
      },
      challenge: fromB64url(challenge),
      pubKeyCredParams: [{ type: "public-key", alg: ES256 }],
      authenticatorSelection: {
        residentKey: "required",
        requireResidentKey: true,
        userVerification: "required",
      },
      attestation: "none",
      timeout: TIMEOUT_MS,
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error("no_credential");
  const response = credential.response as AuthenticatorAttestationResponse;
  const publicKey = response.getPublicKey();
  if (!publicKey || response.getPublicKeyAlgorithm() !== ES256) throw new Error("unsupported_key");
  return {
    credentialId: toB64url(credential.rawId),
    publicKey: toB64url(publicKey),
    clientDataJSON: toB64url(response.clientDataJSON),
  };
}

/**
 * Asks for Face ID / fingerprint over `challenge`. Without `credentialId` the phone offers
 * the passkeys it holds for this site (sign-in); with it, only the account's own passkey.
 */
export async function getAssertion(
  challenge: Uint8Array<ArrayBuffer>,
  credentialId?: string,
): Promise<PasskeyAssertion> {
  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge,
      allowCredentials: credentialId ? [{ type: "public-key", id: fromB64url(credentialId) }] : [],
      userVerification: "required",
      timeout: TIMEOUT_MS,
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error("no_credential");
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    credentialId: toB64url(credential.rawId),
    authenticatorData: toB64url(response.authenticatorData),
    clientDataJSON: toB64url(response.clientDataJSON),
    signature: toB64url(response.signature),
  };
}
