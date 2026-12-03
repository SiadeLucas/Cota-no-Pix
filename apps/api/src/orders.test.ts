import type { Deployment } from "@cota/market";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, signWebhook } from "@cota/shared-types/webhook";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Issuer, SettleInput } from "./issuer";
import { OrderStore } from "./orders";
import type { PixProvider } from "./pix";
import { buildServer, type ServerOptions } from "./server";

const SECRET = "webhook-secret";
const ACCOUNT = "0x1111111111111111111111111111111111111111";
const deployment = Object.fromEntries(
  ["brl", "usd", "btc", "eth", "bnb", "fund", "quoterV2", "onRamp", "offRamp"].map((k, i) => [
    k,
    `0x${String(i + 1).padStart(40, "0")}`,
  ]),
) as Deployment;

function setup(issuer: Issuer, extra: Partial<ServerOptions> = {}) {
  const pix: PixProvider = {
    createCharge: vi.fn(async ({ txid }) => ({
      copiaECola: `000201...${txid}`,
      bankUrl: `http://pix/banco/${txid}`,
    })),
    payout: vi.fn(async () => ({ endToEndId: "E-PAYOUT" })),
  };
  const app = buildServer({
    pix,
    issuer,
    deployment,
    webhookSecret: SECRET,
    webBaseUrl: "http://web",
    settleRetryMs: [1, 1],
    ...extra,
  });
  return { app, pix };
}

async function createOrder(app: ReturnType<typeof setup>["app"], brl = "510.00") {
  const res = await app.inject({
    method: "POST",
    url: "/orders",
    payload: { assetId: "bitcoin", brl, account: ACCOUNT },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string; pix: { bankUrl: string } };
}

function webhook(txid: string, valor: string, endToEndId = "E2E-1", secret = SECRET) {
  const body = JSON.stringify({
    pix: [{ endToEndId, txid, valor, horario: new Date().toISOString() }],
  });
  const ts = Math.floor(Date.now() / 1000);
  return {
    method: "POST" as const,
    url: "/webhook/pix",
    headers: {
      "content-type": "application/json",
      [SIGNATURE_HEADER]: signWebhook(secret, ts, body),
      [TIMESTAMP_HEADER]: String(ts),
    },
    payload: body,
  };
}

const txidOf = (bankUrl: string) => bankUrl.split("/").pop() ?? "";

async function settled(app: ReturnType<typeof setup>["app"], id: string) {
  for (let i = 0; i < 50; i++) {
    const order = (await app.inject({ method: "GET", url: `/orders/${id}` })).json();
    if (!["PAID", "ISSUING"].includes(order.state)) return order;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error("order never settled");
}

const okIssuer = () => {
  const calls: SettleInput[] = [];
  const issuer: Issuer = {
    settleBuy: vi.fn(async (input: SettleInput) => {
      calls.push(input);
      return {
        txHash: `0x${"ab".repeat(32)}` as `0x${string}`,
        amountOut: 104_611n,
        blockTime: new Date(),
      };
    }),
  };
  return { issuer, calls };
};

describe("orders: Pix -> on-chain purchase", () => {
  let app: ReturnType<typeof setup>["app"];
  afterEach(() => app?.close());

  it("creates the order with its Pix charge and the price protection", async () => {
    ({ app } = setup(okIssuer().issuer));
    const order = await createOrder(app);
    const full = (await app.inject({ method: "GET", url: `/orders/${order.id}` })).json();
    expect(full).toMatchObject({ state: "CREATED", assetId: "bitcoin", brl: "510.00" });
    expect(full.pix.bankUrl).toMatch(/^http:\/\/pix\/banco\/[0-9a-f]{32}$/);
  });

  it("a valid webhook settles the purchase once and produces the receipt", async () => {
    const { issuer, calls } = okIssuer();
    ({ app } = setup(issuer));
    const order = await createOrder(app);
    const txid = txidOf(order.pix.bankUrl);
    const res = await app.inject(webhook(txid, "510.00"));
    expect(res.json()).toEqual({ received: 1 });

    const done = await settled(app, order.id);
    expect(done.state).toBe("RECEIPT_READY");
    expect(done.amountOut).toBe("0.00104611");
    expect(done.explorerUrl).toContain("sepolia.basescan.org/tx/0x");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ txid, account: ACCOUNT, brlUnits: 510_000_000n });
    expect(calls[0]?.minOut).toBe(103_585n); // 1% under the reference quote
  });

  it("the same webhook 20 times at once still buys only once", async () => {
    const { issuer, calls } = okIssuer();
    ({ app } = setup(issuer));
    const order = await createOrder(app);
    const txid = txidOf(order.pix.bankUrl);
    await Promise.all(Array.from({ length: 20 }, () => app.inject(webhook(txid, "510.00"))));
    await settled(app, order.id);
    expect(calls).toHaveLength(1);
  });

  it("refuses a webhook with a wrong signature", async () => {
    const { issuer, calls } = okIssuer();
    ({ app } = setup(issuer));
    const order = await createOrder(app);
    const res = await app.inject(webhook(txidOf(order.pix.bankUrl), "510.00", "E2E-1", "wrong"));
    expect(res.statusCode).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("rejects a payment with a different amount and buys nothing", async () => {
    const { issuer, calls } = okIssuer();
    ({ app } = setup(issuer));
    const order = await createOrder(app);
    await app.inject(webhook(txidOf(order.pix.bankUrl), "500.00"));
    const res = (await app.inject({ method: "GET", url: `/orders/${order.id}` })).json();
    expect(res).toMatchObject({ state: "REJECTED", error: "amount_mismatch" });
    expect(calls).toHaveLength(0);
  });

  it("marks the order rejected when the price moved beyond the protection", async () => {
    const issuer: Issuer = {
      settleBuy: vi.fn(async () => {
        throw new Error("execution reverted: Too little received");
      }),
    };
    ({ app } = setup(issuer));
    const order = await createOrder(app);
    await app.inject(webhook(txidOf(order.pix.bankUrl), "510.00"));
    expect(await settled(app, order.id)).toMatchObject({ state: "REJECTED", error: "price_moved" });
  });

  it("retries a network failure, then sends it to review instead of a silent success", async () => {
    const settleBuy = vi.fn(async () => {
      throw new Error("network down");
    });
    ({ app } = setup({ settleBuy }));
    const order = await createOrder(app);
    await app.inject(webhook(txidOf(order.pix.bankUrl), "510.00"));
    expect(await settled(app, order.id)).toMatchObject({ state: "NEEDS_REVIEW" });
    expect(settleBuy).toHaveBeenCalledTimes(3); // first attempt + 2 retries
  });

  it("a network failure that recovers still delivers the receipt", async () => {
    const { issuer } = okIssuer();
    const settleBuy = vi
      .fn(issuer.settleBuy)
      .mockRejectedValueOnce(new Error("fetch failed"))
      .mockRejectedValueOnce(new Error("timeout"));
    ({ app } = setup({ settleBuy }));
    const order = await createOrder(app);
    await app.inject(webhook(txidOf(order.pix.bankUrl), "510.00"));
    expect(await settled(app, order.id)).toMatchObject({ state: "RECEIPT_READY" });
    expect(settleBuy).toHaveBeenCalledTimes(3);
  });

  it("does not resend a reverted settlement (it would only spend gas)", async () => {
    const settleBuy = vi.fn(async () => {
      throw new Error("settleBuy reverted: 0xabc");
    });
    ({ app } = setup({ settleBuy }));
    const order = await createOrder(app);
    await app.inject(webhook(txidOf(order.pix.bankUrl), "510.00"));
    expect(await settled(app, order.id)).toMatchObject({ state: "NEEDS_REVIEW" });
    expect(settleBuy).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ assetId: "nope", brl: "510", account: ACCOUNT }, 404],
    [{ assetId: "bitcoin", brl: "5", account: ACCOUNT }, 400],
    [{ assetId: "bitcoin", brl: "510", account: "0x123" }, 400],
  ])("validates %j", async (payload, status) => {
    ({ app } = setup(okIssuer().issuer));
    const res = await app.inject({ method: "POST", url: "/orders", payload });
    expect(res.statusCode).toBe(status);
  });

  it("answers 503 for orders when the chain is not configured", async () => {
    app = buildServer();
    const res = await app.inject({
      method: "POST",
      url: "/orders",
      payload: { assetId: "bitcoin", brl: "510", account: ACCOUNT },
    });
    expect(res.statusCode).toBe(503);
  });
});

describe("orders: out of order, restarts and lost webhooks", () => {
  let app: ReturnType<typeof setup>["app"];
  afterEach(() => app?.close());

  const base = {
    assetId: "bitcoin",
    account: ACCOUNT as `0x${string}`,
    brl: "510.00",
    minOutUnits: "103585",
    quotedOut: "0.00104611",
    pix: { copiaECola: "", bankUrl: "" },
    timings: { startedAt: new Date().toISOString(), createdAt: new Date().toISOString() },
  };

  it("a Pix that arrives before its order is not lost: it is accepted once the order exists", async () => {
    const store = new OrderStore();
    const { issuer, calls } = okIssuer();
    ({ app } = setup(issuer, { store }));
    const txid = "c".repeat(32);

    const early = await app.inject(webhook(txid, "510.00", "E2E-EARLY"));
    expect(early.statusCode).toBe(404); // not 2xx: the PSP delivers it again

    const order = store.create({ ...base, txid });
    const again = await app.inject(webhook(txid, "510.00", "E2E-EARLY"));
    expect(again.json()).toEqual({ received: 1 });
    expect(await settled(app, order.id)).toMatchObject({ state: "RECEIPT_READY" });
    expect(calls).toHaveLength(1);
  });

  it("a second Pix for a finished order is kept for review, not dropped", async () => {
    const { issuer, calls } = okIssuer();
    ({ app } = setup(issuer));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const order = await createOrder(app);
    const txid = txidOf(order.pix.bankUrl);
    await app.inject(webhook(txid, "510.00", "E2E-FIRST"));
    await settled(app, order.id);
    await app.inject(webhook(txid, "510.00", "E2E-SECOND"));
    expect(calls).toHaveLength(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("E2E-SECOND"));
    warn.mockRestore();
  });

  it("after a restart, resumes orders left in PAID and ISSUING", async () => {
    const store = new OrderStore();
    const paid = store.create({ ...base, txid: "d".repeat(32) });
    store.update(paid.id, { state: "PAID", endToEndId: "E-1" });
    const issuing = store.create({ ...base, txid: "e".repeat(32) });
    store.update(issuing.id, { state: "ISSUING", endToEndId: "E-2" });

    const { issuer, calls } = okIssuer();
    ({ app } = setup(issuer, { store }));
    await app.ready();
    expect(await settled(app, paid.id)).toMatchObject({ state: "RECEIPT_READY" });
    expect(await settled(app, issuing.id)).toMatchObject({ state: "RECEIPT_READY" });
    expect(calls.map((c) => c.txid).sort()).toEqual(["d".repeat(32), "e".repeat(32)]);
  });

  it("queries the PSP for a paid charge whose webhook never arrived", async () => {
    const store = new OrderStore();
    const order = store.create({ ...base, txid: "f".repeat(32) });
    const { issuer } = okIssuer();
    const setupResult = setup(issuer, { store });
    app = setupResult.app;
    setupResult.pix.getCharge = vi.fn(async (txid: string) => ({
      status: "CONCLUIDA",
      pix: [{ endToEndId: "E-LOST", txid, valor: "510.00", horario: new Date().toISOString() }],
    }));
    await app.ready();
    expect(await settled(app, order.id)).toMatchObject({ state: "RECEIPT_READY" });
    const full = (await app.inject({ method: "GET", url: `/orders/${order.id}` })).json();
    expect(full.state).toBe("RECEIPT_READY");
  });
});
