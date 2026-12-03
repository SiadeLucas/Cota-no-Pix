import { randomUUID } from "node:crypto";
import {
  ASSETS,
  formatUnits,
  getAsset,
  parseUnits,
  sellQuote,
  toCents,
  type Deployment,
  type Quoter,
} from "@cota/market";
import { formatDeadline, renderSell, textHash } from "@cota/intent-text";
import type { FastifyInstance } from "fastify";
import { hexToBytes, type Address, type Hex } from "viem";
import type { WebAuthnAccount } from "viem/account-abstraction";
import type { AccountStore } from "./accounts";
import type { OrderStore } from "./orders";
import {
  assertionOwner,
  ChallengeStore,
  checkRegistration,
  parseClientData,
  rawPublicKey,
  verifyAssertion,
  type PasskeyAssertion,
  type RelyingParty,
} from "./passkeys";
import type { PixProvider } from "./pix";
import { JsonSnapshot } from "./snapshot";
import { SoftPasskey } from "./soft-passkey";
import type { PreparedSell, Wallets } from "./wallets";

/** AUTHORIZING: built and waiting for the passkey; CONFIRMED onwards: the person confirmed. */
export type SaleState = "AUTHORIZING" | "CONFIRMED" | "SELLING" | "SOLD" | "PAID_OUT" | "FAILED";

export interface Sale {
  id: string;
  account: Address;
  assetId: string;
  amount: string;
  minBrl: string;
  text: string;
  textHash: Hex;
  deadline: number;
  state: SaleState;
  txHash?: Hex;
  requestId?: Hex;
  brlOut?: string;
  payoutEndToEndId?: string;
  error?: string;
  timings: { confirmedAt: string; soldAt?: string; paidOutAt?: string };
}

export interface SalesDeps {
  accounts: AccountStore;
  wallets?: Wallets;
  pix?: PixProvider;
  deployment?: Deployment;
  quoter: Quoter;
  orders: OrderStore;
  rp: RelyingParty;
  /** JSON file with the sales and the payouts already made (survives restarts). */
  salesFile?: string;
  /** How often to retry Pix payouts that failed after the sale (it always runs at startup). */
  retryEveryMs?: number;
}

interface SalesFile {
  sales: Sale[];
  paidRequests: string[];
}

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const MAX_DEADLINE_SECONDS = 30 * 60;
const EXPLORER = "https://sepolia.basescan.org/tx/";

const ASSERTION_FIELDS = ["credentialId", "authenticatorData", "clientDataJSON", "signature"];

function readAssertion(body: unknown): PasskeyAssertion | undefined {
  if (body === null || typeof body !== "object") return undefined;
  const value = body as Record<string, unknown>;
  return ASSERTION_FIELDS.every((k) => typeof value[k] === "string" && value[k] !== "")
    ? (value as unknown as PasskeyAssertion)
    : undefined;
}

function publicSale(sale: Sale) {
  return {
    ...sale,
    assetName: getAsset(sale.assetId)?.name ?? sale.assetId,
    explorerUrl: sale.txHash ? `${EXPLORER}${sale.txHash}` : undefined,
  };
}

/** Holdings, sell quotes and sales (screens C8-C12). */
export function registerSales(app: FastifyInstance, deps: SalesDeps): void {
  const snapshot = new JsonSnapshot<SalesFile>(deps.salesFile);
  const saved = snapshot.load();
  const sales = new Map<string, Sale>((saved?.sales ?? []).map((s) => [s.id, s]));
  // Built operations wait for the passkey in memory; after a restart the person reviews again.
  const prepared = new Map<string, PreparedSell>();
  // Payouts already made: a restart must never pay the same sale twice.
  const paidRequests = new Set<string>(saved?.paidRequests ?? []);
  const challenges = new ChallengeStore();
  const persist = () =>
    snapshot.save({ sales: [...sales.values()], paidRequests: [...paidRequests] });

  /** One-time challenge for creating a passkey or signing in with one. */
  app.post("/passkeys/challenge", async () => ({ challenge: challenges.issue() }));

  /**
   * Creates the person's account from their new passkey: a smart account whose only owner
   * is that P-256 key. Purchases go to its address right away; the first sale deploys it.
   */
  app.post<{
    Body: { credentialId?: string; publicKey?: string; clientDataJSON?: string; email?: string };
  }>("/accounts", async (req, reply) => {
    if (!deps.wallets) return reply.code(503).send({ error: "chain_unavailable" });
    const { credentialId = "", publicKey = "", clientDataJSON = "", email } = req.body ?? {};
    const existing = deps.accounts.byCredential(credentialId);
    if (existing && existing.publicKey === publicKey) return { address: existing.address };
    let challenge: string;
    let raw: Hex;
    try {
      challenge = parseClientData(clientDataJSON).challenge;
      raw = rawPublicKey(publicKey);
    } catch {
      return reply.code(400).send({ error: "invalid_passkey" });
    }
    if (!credentialId || existing) return reply.code(400).send({ error: "invalid_passkey" });
    if (!challenges.consume(challenge) || !checkRegistration(clientDataJSON, challenge, deps.rp)) {
      return reply.code(401).send({ error: "not_authorized" });
    }
    const address = await deps.wallets.accountAddress(raw);
    deps.accounts.add({
      address,
      credentialId,
      publicKey,
      ...(email ? { email } : {}),
      createdAt: new Date().toISOString(),
    });
    return reply.code(201).send({ address });
  });

  /** Sign-in: an assertion over a challenge we issued, by a passkey we know. */
  app.post("/sessions", async (req, reply) => {
    const assertion = readAssertion(req.body);
    const account = assertion && deps.accounts.byCredential(assertion.credentialId);
    if (!assertion || !account) return reply.code(401).send({ error: "not_authorized" });
    let challenge: string;
    try {
      challenge = parseClientData(assertion.clientDataJSON).challenge;
    } catch {
      return reply.code(401).send({ error: "not_authorized" });
    }
    const fresh = challenges.consume(challenge);
    if (
      !fresh ||
      !verifyAssertion(assertion, account.publicKey, Buffer.from(challenge, "base64url"), deps.rp)
    ) {
      return reply.code(401).send({ error: "not_authorized" });
    }
    return { address: account.address };
  });

  /** Whether this address is a known account (old cookies may point to unknown addresses). */
  app.get<{ Params: { address: string } }>("/accounts/:address", async (req, reply) => {
    const account = deps.accounts.byAddress(req.params.address);
    if (!account) return reply.code(404).send({ known: false });
    return { known: true, visitor: Boolean(account.visitorKey) };
  });

  /**
   * Visitor mode (edital 9.2-A(d): judges test without creating an account). Creates a fresh
   * smart account on the test network whose passkey is a software key kept by the api, so the
   * whole journey runs without biometrics. Real accounts never take this path.
   */
  app.post("/visitor/accounts", async (_req, reply) => {
    if (!deps.wallets) return reply.code(503).send({ error: "chain_unavailable" });
    const passkey = new SoftPasskey(deps.rp.origins[0], deps.rp.id);
    const address = await deps.wallets.accountAddress(rawPublicKey(passkey.publicKey));
    deps.accounts.add({
      address,
      credentialId: passkey.credentialId,
      publicKey: passkey.publicKey,
      email: "visitante",
      createdAt: new Date().toISOString(),
      visitorKey: passkey.exportPrivateKey(),
    });
    return reply.code(201).send({ address, visitor: true });
  });

  /** "Minhas moedas": balances read on-chain, valued at the current sell quote. */
  app.get<{ Params: { address: string } }>("/accounts/:address/holdings", async (req, reply) => {
    const { address } = req.params;
    if (!ADDRESS.test(address)) return reply.code(400).send({ error: "invalid_account" });
    if (!deps.wallets) return reply.code(503).send({ error: "chain_unavailable" });
    const balances = await deps.wallets.balances(address as Address);
    let total = 0n;
    const holdings = [];
    for (const asset of ASSETS) {
      const units = balances[asset.id] ?? 0n;
      if (units === 0n) continue;
      const brl = await deps.quoter.quoteSell(asset, units);
      total += brl;
      holdings.push({
        assetId: asset.id,
        name: asset.name,
        symbol: asset.symbol,
        kind: asset.kind,
        amount: formatUnits(units, asset.decimals),
        valueBrl: toCents(brl),
      });
    }
    const history = [
      ...deps.orders
        .byAccount(address)
        .filter((o) => o.state === "RECEIPT_READY")
        .map((o) => ({
          kind: "compra" as const,
          assetId: o.assetId,
          amount: o.amountOut ?? "0",
          brl: o.brl,
          at: o.timings.issuedAt ?? o.timings.createdAt,
        })),
      ...[...sales.values()]
        .filter((s) => s.account.toLowerCase() === address.toLowerCase() && s.brlOut)
        .map((s) => ({
          kind: "venda" as const,
          assetId: s.assetId,
          amount: s.amount,
          brl: s.brlOut ?? "0",
          at: s.timings.soldAt ?? s.timings.confirmedAt,
        })),
    ].sort((a, b) => b.at.localeCompare(a.at));
    return { totalBrl: toCents(total), holdings, history };
  });

  /** How much selling `amount` pays now, and the minimum that goes into the sentence. */
  app.get<{ Querystring: { asset?: string; amount?: string } }>(
    "/sell-quote",
    async (req, reply) => {
      const asset = getAsset(req.query.asset ?? "");
      if (!asset) return reply.code(404).send({ error: "unknown_asset" });
      try {
        const amount = req.query.amount ?? "";
        if (parseUnits(amount, asset.decimals) === 0n) throw new Error("zero");
        return await sellQuote(deps.quoter, asset, amount);
      } catch {
        return reply.code(400).send({ error: "invalid_amount" });
      }
    },
  );

  /**
   * Builds a sale. The api re-renders the Portuguese sentence from the parameters and refuses
   * it unless its hash equals the one the person is reading (WYSIWYS), then builds the user
   * operation (approve + sell, carrying that hash) and returns what the passkey must sign.
   */
  app.post<{
    Body: {
      account?: string;
      assetId?: string;
      amount?: string;
      minBrl?: string;
      deadline?: number;
      textHash?: string;
    };
  }>("/sales", async (req, reply) => {
    if (!deps.wallets || !deps.pix || !deps.deployment) {
      return reply.code(503).send({ error: "sales_unavailable" });
    }
    const { account = "", assetId = "", amount = "", minBrl = "", deadline = 0 } = req.body ?? {};
    const asset = getAsset(assetId);
    if (!asset) return reply.code(404).send({ error: "unknown_asset" });
    const owner = deps.accounts.byAddress(account);
    if (!owner) return reply.code(404).send({ error: "unknown_account" });
    if (!/^\d+\.\d{2}$/.test(minBrl)) return reply.code(400).send({ error: "invalid_min" });
    const now = Math.floor(Date.now() / 1000);
    if (!(deadline > now && deadline <= now + MAX_DEADLINE_SECONDS)) {
      return reply.code(400).send({ error: "invalid_deadline" });
    }
    let units: bigint;
    try {
      units = parseUnits(amount, asset.decimals);
      if (units === 0n) throw new Error("zero");
    } catch {
      return reply.code(400).send({ error: "invalid_amount" });
    }

    const text = renderSell({
      amount,
      assetName: asset.name,
      kind: asset.kind,
      minBrl,
      deadlineHHmm: formatDeadline(deadline),
    });
    const hash = textHash(text);
    if ((req.body?.textHash ?? "").toLowerCase() !== hash.toLowerCase()) {
      return reply.code(400).send({ error: "text_mismatch" });
    }

    const balance = (await deps.wallets.balances(account as Address))[asset.id] ?? 0n;
    if (balance < units) return reply.code(400).send({ error: "insufficient_balance" });

    const sell = await deps.wallets.prepareSell(rawPublicKey(owner.publicKey), {
      asset: deps.deployment[asset.token],
      amountIn: units,
      minBrlOut: parseUnits(minBrl, 6),
      textHash: hash,
      deadline: BigInt(deadline),
    });
    const sale: Sale = {
      id: randomUUID(),
      account: owner.address,
      assetId: asset.id,
      amount: formatUnits(units, asset.decimals),
      minBrl,
      text,
      textHash: hash,
      deadline,
      state: "AUTHORIZING",
      timings: { confirmedAt: new Date().toISOString() },
    };
    sales.set(sale.id, sale);
    prepared.set(sale.id, sell);
    persist();
    return reply.code(201).send({
      ...publicSale(sale),
      challenge: sell.hash,
      credentialId: owner.credentialId,
    });
  });

  /** The person confirmed with their passkey: check the assertion, then sell and pay. */
  app.post<{ Params: { id: string }; Body: { account?: string } }>(
    "/sales/:id/confirm",
    async (req, reply) => {
      const sale = sales.get(req.params.id);
      const sell = prepared.get(req.params.id);
      if (!sale) return reply.code(404).send({ error: "not_found" });
      if ((req.body?.account ?? "").toLowerCase() !== sale.account.toLowerCase()) {
        return reply.code(404).send({ error: "not_found" });
      }
      if (sale.state !== "AUTHORIZING" || !sell) {
        return reply.code(409).send({ error: "already_confirmed" });
      }
      if (sale.deadline <= Math.floor(Date.now() / 1000)) {
        return reply.code(400).send({ error: "expired" });
      }
      const owner = deps.accounts.byAddress(sale.account);
      // Visitor mode: the api holds the account's software passkey and answers the challenge
      // itself (no biometrics for the judges). The on-chain check is exactly the same.
      const visitor = owner?.visitorKey
        ? new SoftPasskey(deps.rp.origins[0], deps.rp.id, {
            privateKey: owner.visitorKey,
            credentialId: owner.credentialId,
          })
        : undefined;
      const assertion = visitor ? visitor.assert(hexToBytes(sell.hash)) : readAssertion(req.body);
      if (
        !owner ||
        !assertion ||
        assertion.credentialId !== owner.credentialId ||
        !verifyAssertion(assertion, owner.publicKey, hexToBytes(sell.hash), deps.rp)
      ) {
        return reply.code(401).send({ error: "not_authorized" });
      }
      prepared.delete(sale.id);
      sale.state = "CONFIRMED";
      sale.timings = { confirmedAt: new Date().toISOString() };
      persist();
      void execute(sale, sell, assertionOwner(rawPublicKey(owner.publicKey), assertion, sell.hash));
      return reply.code(202).send(publicSale(sale));
    },
  );

  app.get<{ Params: { id: string } }>("/sales/:id", async (req, reply) => {
    const sale = sales.get(req.params.id);
    if (!sale) return reply.code(404).send({ error: "not_found" });
    return publicSale(sale);
  });

  async function execute(sale: Sale, sell: PreparedSell, owner: WebAuthnAccount): Promise<void> {
    if (!deps.wallets || !deps.pix) return;
    sale.state = "SELLING";
    const minBrlUnits = parseUnits(sale.minBrl, 6);
    let sold = false;
    try {
      const result = await deps.wallets.submitSell(sell, owner);
      // Verifier rules V6/V7: the event carries the confirmed sentence and at least the minimum.
      if (result.textHash.toLowerCase() !== sale.textHash.toLowerCase()) {
        throw new Error("event_text_mismatch");
      }
      if (result.brlOut < minBrlUnits) throw new Error("event_below_minimum");
      Object.assign(sale, {
        state: "SOLD",
        txHash: result.txHash,
        requestId: result.requestId,
        brlOut: toCents(result.brlOut),
        timings: { ...sale.timings, soldAt: result.blockTime.toISOString() },
      });
      sold = true;

      if (paidRequests.has(result.requestId)) return;
      paidRequests.add(result.requestId);
      persist();
      await payOut(sale);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (sold) return; // the payout handles its own failure
      sale.state = "FAILED";
      sale.error = /Too little received|Slippage/i.test(message)
        ? "price_moved"
        : /Expired/i.test(message)
          ? "expired"
          : message.startsWith("event_") || message === "not_authorized"
            ? message
            : "sale_failed";
    } finally {
      persist();
    }
  }

  /**
   * Pix back to the person for a sale already made on-chain. On failure the sale stays SOLD
   * ("payout_pending") and is retried at startup and on every round; the PSP is idempotent by
   * the on-chain requestId, so a retry never pays twice.
   */
  async function payOut(sale: Sale): Promise<void> {
    if (!deps.pix || !sale.requestId || !sale.brlOut) return;
    try {
      const payout = await deps.pix.payout({ valor: sale.brlOut, idempotencyKey: sale.requestId });
      delete sale.error;
      Object.assign(sale, {
        state: "PAID_OUT",
        payoutEndToEndId: payout.endToEndId,
        timings: { ...sale.timings, paidOutAt: new Date().toISOString() },
      });
    } catch {
      sale.state = "SOLD";
      sale.error = "payout_pending";
    } finally {
      persist();
    }
  }

  const payPending = async () => {
    for (const sale of sales.values()) if (sale.state === "SOLD") await payOut(sale);
  };
  let retryTimer: NodeJS.Timeout | undefined;
  app.addHook("onReady", async () => {
    void payPending();
    if (deps.retryEveryMs) {
      retryTimer = setInterval(() => void payPending(), deps.retryEveryMs);
      retryTimer.unref();
    }
  });
  app.addHook("onClose", async () => clearInterval(retryTimer));
}
