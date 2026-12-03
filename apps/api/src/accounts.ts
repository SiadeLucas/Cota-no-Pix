import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Address } from "viem";

/** A person's account: a smart account whose only owner is their passkey. */
export interface PasskeyAccount {
  /** Smart account address (counterfactual until the first sale deploys it). */
  address: Address;
  /** WebAuthn credential id (base64url). */
  credentialId: string;
  /** P-256 public key, SPKI base64url. Public data: the private key stays on the device. */
  publicKey: string;
  email?: string;
  createdAt: string;
  /**
   * Visitor mode only (judges, no biometrics): the software passkey's PKCS#8 key, kept by the
   * api so it can confirm this test-network account's sales. Never set for real accounts.
   */
  visitorKey?: string;
}

/**
 * Passkey accounts by credential and by address. Real accounts keep public keys only; visitor
 * accounts (judges, test network) also keep their software key. The file lives in the
 * git-ignored .data/ folder and must never be published.
 */
export class AccountStore {
  private readonly byCredentialId = new Map<string, PasskeyAccount>();
  private readonly byAddressKey = new Map<string, PasskeyAccount>();

  /** @param file JSON file with the accounts, or undefined to keep them in memory. */
  constructor(private readonly file?: string) {
    if (file && existsSync(file)) {
      const saved = JSON.parse(readFileSync(file, "utf-8")) as PasskeyAccount[];
      for (const account of saved) this.index(account);
    }
  }

  add(account: PasskeyAccount): void {
    this.index(account);
    this.persist();
  }

  byCredential(credentialId: string): PasskeyAccount | undefined {
    return this.byCredentialId.get(credentialId);
  }

  byAddress(address: string): PasskeyAccount | undefined {
    return this.byAddressKey.get(address.toLowerCase());
  }

  has(address: string): boolean {
    return this.byAddressKey.has(address.toLowerCase());
  }

  private index(account: PasskeyAccount): void {
    this.byCredentialId.set(account.credentialId, account);
    this.byAddressKey.set(account.address.toLowerCase(), account);
  }

  private persist(): void {
    if (!this.file) return;
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify([...this.byCredentialId.values()], null, 2), "utf-8");
  }
}
