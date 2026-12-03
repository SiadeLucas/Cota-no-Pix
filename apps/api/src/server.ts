import {
  BRL_DECIMALS,
  buyQuote,
  formatUnits,
  getAsset,
  listAssets,
  parseUnits,
  ReferenceQuoter,
  type Deployment,
  type Quoter,
} from "@cota/market";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifyWebhook } from "@cota/shared-types/webhook";
import Fastify, { type FastifyInstance } from "fastify";
import { AccountStore } from "./accounts";
import type { Issuer } from "./issuer";
import { newTxid, OrderStore, type Order } from "./orders";
import type { PixProvider, ReceivedPix } from "./pix";
import { registerSales } from "./sales";
import type { Wallets } from "./wallets";

export const SERVICE_NAME = "api";

const LIST_TTL_MS = 15_000;
const MAX_BRL = 50_000;
const MIN_BRL = 10;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const EXPLORER = "https://sepolia.basescan.org/tx/";

export interface ServerOptions {
  quoter?: Quoter;
  /** Orders need all of the following; without them POST /orders answers 503. */
  pix?: PixProvider;
  issuer?: Issuer;
  deployment?: Deployment;
  webhookSecret?: string;
  /** Where the bank sends the person back after paying (the web app). */
  webBaseUrl?: string;
  store?: OrderStore;
  /** JSON file for the sales (default: in memory). */
  salesFile?: string;
  /** Passkey accounts and the on-chain operations of their smart accounts. */
  accounts?: AccountStore;
  wallets?: Wallets;
  /**
   * Waits between settlement attempts when the network fails (default 2 s, 5 s, 15 s). Each
   * attempt first reconciles by issuanceId, so a retry never buys twice.
   */
  settleRetryMs?: number[];
  /**
   * How often to reconcile: paid charges whose webhook never arrived, and orders left in
   * PAID/ISSUING. It always runs once at startup; default: no periodic run.
   */
  reconcileEveryMs?: number;
}

/** Charges older than this are no longer queried (the simulated PSP expires them at 10 min). */
const RECONCILE_WINDOW_MS = 30 * 60_000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function relyingParty(webBaseUrl: string) {
  const url = new URL(webBaseUrl);
  return { id: url.hostname, origins: [url.origin] };
}

/** "510" / "510.5" -> "510.00" / "510.50" (the Pix "valor" format). */
function twoDecimals(brl: string): string {
  const [int = "0", frac = ""] = brl.split(".");
  return `${int.replace(/^0+(?=\d)/, "")}.${frac.padEnd(2, "0")}`;
}

function validBrl(brl: string): boolean {
  const value = /^\d+(\.\d{1,2})?$/.test(brl) ? Number(brl) : NaN;
  return value >= MIN_BRL && value <= MAX_BRL;
}

/** Order as the app sees it. */
function publicOrder(order: Order) {
  const asset = getAsset(order.assetId);
  return {
    id: order.id,
    assetId: order.assetId,
    assetName: asset?.name ?? order.assetId,
    brl: order.brl,
    quotedOut: order.quotedOut,
    amountOut: order.amountOut,
    state: order.state,
    pix: order.pix,
    txHash: order.txHash,
    explorerUrl: order.txHash ? `${EXPLORER}${order.txHash}` : undefined,
    receiptCode: `CP-${order.txid.slice(-8).toUpperCase()}`,
    endToEndId: order.endToEndId,
    error: order.error,
    timings: order.timings,
  };
}

/** Sessions, charges, Pix webhook, order state machine, receipts and market quotes. */
export function buildServer(options: ServerOptions = {}): FastifyInstance {
  const app = Fastify({ logger: false });
  const quoter = options.quoter ?? new ReferenceQuoter();
  const store = options.store ?? new OrderStore();
  let listCache: { at: number; body: unknown } | undefined;

  // Keep the raw body: the webhook HMAC is computed over the exact bytes received.
  app.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => {
    (req as unknown as { rawBody: string }).rawBody = body as string;
    try {
      done(null, body ? JSON.parse(body as string) : {});
    } catch (error) {
      done(error as Error, undefined);
    }
  });

  app.get("/health", () => ({ status: "ok", service: SERVICE_NAME }));

  app.get("/assets", async () => {
    if (listCache && Date.now() - listCache.at < LIST_TTL_MS) return listCache.body;
    const assets = await listAssets(quoter);
    const body = {
      source: quoter.source,
      assets: assets.map(({ id, name, symbol, kind, featured, description, priceBrl }) => ({
        id,
        name,
        symbol,
        kind,
        featured,
        description,
        priceBrl,
      })),
    };
    listCache = { at: Date.now(), body };
    return body;
  });

  app.get<{ Querystring: { asset?: string; brl?: string } }>("/quote", async (req, reply) => {
    const asset = getAsset(req.query.asset ?? "");
    if (!asset) return reply.code(404).send({ error: "unknown_asset" });
    const brl = req.query.brl ?? "";
    if (!validBrl(brl)) {
      return reply.code(400).send({ error: "invalid_amount", min: MIN_BRL, max: MAX_BRL });
    }
    return buyQuote(quoter, asset, brl);
  });

  /** Creates the order and its Pix charge. The price protection is fixed here, from the quote. */
  app.post<{ Body: { assetId?: string; brl?: string; account?: string; startedAt?: string } }>(
    "/orders",
    async (req, reply) => {
      const { pix, issuer, deployment } = options;
      if (!pix || !issuer || !deployment || !options.webhookSecret) {
        return reply.code(503).send({ error: "orders_unavailable" });
      }
      const { assetId = "", brl = "", account = "", startedAt } = req.body ?? {};
      const asset = getAsset(assetId);
      if (!asset) return reply.code(404).send({ error: "unknown_asset" });
      if (!validBrl(brl)) return reply.code(400).send({ error: "invalid_amount" });
      if (!ADDRESS.test(account)) return reply.code(400).send({ error: "invalid_account" });

      const valor2 = twoDecimals(brl);
      const quote = await buyQuote(quoter, asset, valor2);
      const txid = newTxid();
      const now = new Date().toISOString();
      const started = startedAt && !Number.isNaN(Date.parse(startedAt)) ? startedAt : now;

      const order = store.create({
        txid,
        assetId: asset.id,
        account: account as `0x${string}`,
        brl: valor2,
        minOutUnits: quote.minOutUnits,
        quotedOut: quote.amountOut,
        pix: { copiaECola: "", bankUrl: "" },
        timings: { startedAt: started, createdAt: now },
      });
      const returnUrl = `${options.webBaseUrl ?? "http://localhost:3000"}/pedido/${order.id}`;
      try {
        const charge = await pix.createCharge({ txid, valor: valor2, returnUrl });
        store.update(order.id, { pix: charge });
      } catch {
        return reply.code(502).send({ error: "pix_unavailable" });
      }
      return reply.code(201).send(publicOrder(order));
    },
  );

  app.get<{ Params: { id: string } }>("/orders/:id", async (req, reply) => {
    const order = store.get(req.params.id);
    if (!order) return reply.code(404).send({ error: "not_found" });
    return publicOrder(order);
  });

  /** Pix webhook: authenticated, deduplicated by endToEndId, amount checked, then settled. */
  app.post("/webhook/pix", async (req, reply) => {
    const secret = options.webhookSecret;
    if (!secret) return reply.code(503).send({ error: "webhook_unavailable" });
    const raw = (req as unknown as { rawBody?: string }).rawBody ?? "";
    const check = verifyWebhook(
      secret,
      raw,
      req.headers[SIGNATURE_HEADER] as string | undefined,
      req.headers[TIMESTAMP_HEADER] as string | undefined,
    );
    if (check !== "ok") return reply.code(401).send({ error: `signature_${check}` });

    const body = req.body as { pix?: ReceivedPix[] };
    let accepted = 0;
    let unknown = 0;
    for (const pix of body.pix ?? []) {
      const result = applyPix(pix);
      if (result === "accepted") accepted++;
      if (result === "unknown_order") unknown++;
    }
    // Out of order (the payment arrived before its order is known): nothing was marked, so a
    // non-2xx answer makes the PSP deliver it again, and the reconciler also queries the charge.
    if (unknown) return reply.code(404).send({ received: accepted, unknown });
    return { received: accepted };
  });

  /**
   * Applies one received Pix to its order. The endToEndId is only marked as processed once the
   * order is found, so a payment that arrives early is never lost.
   */
  function applyPix(pix: ReceivedPix): "accepted" | "unknown_order" | "ignored" {
    const order = store.getByTxid(pix.txid);
    if (!order) return "unknown_order";
    if (!store.markEndToEnd(pix.endToEndId)) return "ignored"; // repeated: already handled
    if (order.state !== "CREATED") {
      // Paid again, or paid after the order was closed: never dropped in silence.
      store.update(order.id, { reviewPix: [...(order.reviewPix ?? []), pix.endToEndId] });
      console.warn(`order ${order.id}: Pix ${pix.endToEndId} needs review (state ${order.state})`);
      return "ignored";
    }
    if (pix.valor !== order.brl) {
      store.update(order.id, { state: "REJECTED", error: "amount_mismatch" });
      return "ignored";
    }
    store.update(order.id, {
      state: "PAID",
      endToEndId: pix.endToEndId,
      timings: { ...order.timings, paidAt: new Date().toISOString() },
    });
    void settle(order.id);
    return "accepted";
  }

  const settling = new Set<string>();
  const retryMs = options.settleRetryMs ?? [2_000, 5_000, 15_000];

  /**
   * Outbox step: one settlement per order. Network failures are retried; every attempt first
   * looks for the on-chain issuanceId, so an attempt that landed before the failure is reused.
   * Also resumes an order left in ISSUING by a restart.
   */
  async function settle(orderId: string): Promise<void> {
    const order = store.get(orderId);
    const asset = order ? getAsset(order.assetId) : undefined;
    if (!order || !asset || !options.issuer || !options.deployment) return;
    if (order.state !== "PAID" && order.state !== "ISSUING") return;
    if (settling.has(orderId)) return;
    settling.add(orderId);
    store.update(orderId, { state: "ISSUING" });
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const result = await options.issuer.settleBuy({
            txid: order.txid,
            account: order.account,
            asset: options.deployment[asset.token],
            brlUnits: parseUnits(order.brl, BRL_DECIMALS),
            minOut: BigInt(order.minOutUnits),
          });
          store.update(orderId, {
            state: "RECEIPT_READY",
            txHash: result.txHash,
            amountOut: formatUnits(result.amountOut, asset.decimals),
            timings: { ...order.timings, issuedAt: result.blockTime.toISOString() },
          });
          return;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (/InsufficientOutput|Too little received|minOut/i.test(message)) {
            store.update(orderId, { state: "REJECTED", error: "price_moved" });
            return;
          }
          // A revert is not a network problem: sending it again would only spend gas.
          const delay = /revert/i.test(message) ? undefined : retryMs[attempt];
          if (delay === undefined) {
            store.update(orderId, { state: "NEEDS_REVIEW", error: "settlement_failed" });
            return;
          }
          await wait(delay);
        }
      }
    } finally {
      settling.delete(orderId);
    }
  }

  /**
   * Reconciliation: resumes orders a restart left in PAID or ISSUING, and queries the PSP for
   * recent charges still waiting, in case their webhook was lost.
   */
  async function reconcile(): Promise<void> {
    const now = Date.now();
    for (const order of store.all()) {
      if (order.state === "PAID" || order.state === "ISSUING") {
        void settle(order.id);
      } else if (
        order.state === "CREATED" &&
        options.pix?.getCharge &&
        now - Date.parse(order.timings.createdAt) < RECONCILE_WINDOW_MS
      ) {
        try {
          const charge = await options.pix.getCharge(order.txid);
          for (const pix of charge?.pix ?? []) applyPix(pix);
        } catch {
          // PSP unreachable: the next round tries again.
        }
      }
    }
  }

  let reconcileTimer: NodeJS.Timeout | undefined;
  app.addHook("onReady", async () => {
    void reconcile();
    if (options.reconcileEveryMs) {
      reconcileTimer = setInterval(() => void reconcile(), options.reconcileEveryMs);
      reconcileTimer.unref();
    }
  });
  app.addHook("onClose", async () => clearInterval(reconcileTimer));

  registerSales(app, {
    accounts: options.accounts ?? new AccountStore(),
    // Passkeys belong to the web app's host; only its pages may ask for them.
    rp: relyingParty(options.webBaseUrl ?? "http://localhost:3000"),
    quoter,
    orders: store,
    ...(options.wallets ? { wallets: options.wallets } : {}),
    ...(options.pix ? { pix: options.pix } : {}),
    ...(options.deployment ? { deployment: options.deployment } : {}),
    ...(options.salesFile ? { salesFile: options.salesFile } : {}),
    ...(options.reconcileEveryMs ? { retryEveryMs: options.reconcileEveryMs } : {}),
  });

  return app;
}
