import { formatDeadline, renderSell, textHash } from "@cota/intent-text";
import type { Deployment } from "@cota/market";
import type { Address, Hex } from "viem";
import { hexToBytes } from "viem";
import type { WebAuthnAccount } from "viem/account-abstraction";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AccountStore } from "./accounts";
import type { PixProvider } from "./pix";
import { buildServer, type ServerOptions } from "./server";
import { SoftPasskey } from "./soft-passkey";
import type { PreparedSell, SellParams, SellResult, Wallets } from "./wallets";

const deployment = Object.fromEntries(
  ["brl", "usd", "btc", "eth", "bnb", "fund", "quoterV2", "onRamp", "offRamp"].map((k, i) => [
    k,
    `0x${String(i + 1).padStart(40, "0")}`,
  ]),
) as Deployment;

const SMART_ACCOUNT = "0x5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a" as Address;
const USER_OP_HASH = `0x${"ab".repeat(32)}` as Hex;
const WEB = "http://localhost:3000";

type App = ReturnType<typeof buildServer>;

function setup(
  submitImpl?: (params: SellParams) => Promise<SellResult>,
  extra: Partial<ServerOptions> = {},
) {
  const accounts = new AccountStore();
  const balances: Record<string, bigint> = { bitcoin: 104_632n };
  let lastParams: SellParams | undefined;
  const submit = vi.fn(
    submitImpl ??
      (async (params: SellParams) => ({
        txHash: `0x${"cd".repeat(32)}` as Hex,
        requestId: `0x${"ef".repeat(32)}` as Hex,
        brlOut: 503_900_000n,
        textHash: params.textHash,
        blockTime: new Date(),
      })),
  );
  const signedHashes: Hex[] = [];
  const wallets: Wallets = {
    balances: vi.fn(async () => balances),
    accountAddress: vi.fn(async () => SMART_ACCOUNT),
    prepareSell: vi.fn(async (_publicKey: Hex, params: SellParams): Promise<PreparedSell> => {
      lastParams = params;
      return { hash: USER_OP_HASH, userOperation: {} as PreparedSell["userOperation"] };
    }),
    submitSell: vi.fn(async (prepared: PreparedSell, owner: WebAuthnAccount) => {
      // The owner hands over the person's assertion only for the operation it answers.
      await owner.sign({ hash: prepared.hash });
      signedHashes.push(prepared.hash);
      if (!lastParams) throw new Error("not prepared");
      return submit(lastParams);
    }),
  };
  const payout = vi.fn(async () => ({ endToEndId: "E-PAYOUT-1" }));
  const pix: PixProvider = {
    createCharge: vi.fn(async () => ({ copiaECola: "", bankUrl: "" })),
    payout,
  };
  const app = buildServer({
    accounts,
    wallets,
    pix,
    deployment,
    webhookSecret: "s",
    webBaseUrl: WEB,
    ...extra,
  });
  return { app, accounts, wallets, submit, payout, signedHashes };
}

async function register(app: App, passkey = new SoftPasskey()) {
  const { challenge } = (await app.inject({ method: "POST", url: "/passkeys/challenge" })).json();
  const res = await app.inject({
    method: "POST",
    url: "/accounts",
    payload: { ...passkey.registration(challenge), email: "marcia@exemplo.com" },
  });
  return { res, passkey, address: res.json().address as Address };
}

function sentence(amount: string, minBrl: string, deadline: number) {
  return renderSell({
    amount,
    assetName: "Bitcoin",
    kind: "dex",
    minBrl,
    deadlineHHmm: formatDeadline(deadline),
  });
}

const deadline = () => Math.floor(Date.now() / 1000) + 600;

function saleBody(account: Address, override: Record<string, unknown> = {}) {
  const d = deadline();
  const body = {
    account,
    assetId: "bitcoin",
    amount: "0.00104632",
    minBrl: "498.86",
    deadline: d,
    ...override,
  } as { account: string; amount: string; minBrl: string; deadline: number };
  return { ...body, textHash: textHash(sentence(body.amount, body.minBrl, body.deadline)) };
}

async function waitFor(app: App, id: string, states: string[]) {
  for (let i = 0; i < 50; i++) {
    const sale = (await app.inject({ method: "GET", url: `/sales/${id}` })).json();
    if (states.includes(sale.state)) return sale;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error("sale did not finish");
}

describe("passkey accounts", () => {
  let app: App;
  afterEach(() => app?.close());

  it("creates the smart account from a new passkey, once per challenge", async () => {
    ({ app } = setup());
    const { res, passkey } = await register(app);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ address: SMART_ACCOUNT });

    // Same passkey again: same account, no new challenge needed.
    const again = await app.inject({
      method: "POST",
      url: "/accounts",
      payload: passkey.registration("used"),
    });
    expect(again.json()).toEqual({ address: SMART_ACCOUNT });

    // A challenge the api never issued is refused.
    const stranger = new SoftPasskey();
    const forged = await app.inject({
      method: "POST",
      url: "/accounts",
      payload: stranger.registration("not-issued"),
    });
    expect(forged.statusCode).toBe(401);
  });

  it("refuses a passkey created for another site", async () => {
    ({ app } = setup());
    const { challenge } = (await app.inject({ method: "POST", url: "/passkeys/challenge" })).json();
    const res = await app.inject({
      method: "POST",
      url: "/accounts",
      payload: new SoftPasskey("https://outro-site.example").registration(challenge),
    });
    expect(res.statusCode).toBe(401);
  });

  it("signs in with the passkey, and only once per challenge", async () => {
    ({ app } = setup());
    const { passkey } = await register(app);
    const { challenge } = (await app.inject({ method: "POST", url: "/passkeys/challenge" })).json();
    const assertion = passkey.assert(challenge);
    const ok = await app.inject({ method: "POST", url: "/sessions", payload: assertion });
    expect(ok.json()).toEqual({ address: SMART_ACCOUNT });
    const replay = await app.inject({ method: "POST", url: "/sessions", payload: assertion });
    expect(replay.statusCode).toBe(401);
  });

  it("refuses to sign in without face or fingerprint verification", async () => {
    ({ app } = setup());
    const { passkey } = await register(app);
    const { challenge } = (await app.inject({ method: "POST", url: "/passkeys/challenge" })).json();
    const res = await app.inject({
      method: "POST",
      url: "/sessions",
      payload: passkey.assert(challenge, { flags: 0x01 }),
    });
    expect(res.statusCode).toBe(401);
  });

  it("tells known and unknown accounts apart", async () => {
    ({ app } = setup());
    await register(app);
    expect(
      (await app.inject({ method: "GET", url: `/accounts/${SMART_ACCOUNT}` })).statusCode,
    ).toBe(200);
    const unknown = await app.inject({
      method: "GET",
      url: "/accounts/0x0000000000000000000000000000000000000009",
    });
    expect(unknown.statusCode).toBe(404);
  });
});

describe("visitor mode (judges test without creating an account)", () => {
  let app: App;
  afterEach(() => app?.close());

  it("creates a visitor account and sells without biometrics, verified like any passkey", async () => {
    let payout;
    let signedHashes: Hex[];
    ({ app, payout, signedHashes } = setup());
    const created = await app.inject({ method: "POST", url: "/visitor/accounts" });
    expect(created.statusCode).toBe(201);
    const { address } = created.json();
    expect((await app.inject({ method: "GET", url: `/accounts/${address}` })).json()).toEqual({
      known: true,
      visitor: true,
    });

    const built = (
      await app.inject({ method: "POST", url: "/sales", payload: saleBody(address) })
    ).json();
    const confirm = await app.inject({
      method: "POST",
      url: `/sales/${built.id}/confirm`,
      payload: { account: address },
    });
    expect(confirm.statusCode).toBe(202);
    expect(await waitFor(app, built.id, ["PAID_OUT", "FAILED"])).toMatchObject({
      state: "PAID_OUT",
    });
    expect(signedHashes).toEqual([USER_OP_HASH]);
    expect(payout).toHaveBeenCalledTimes(1);
  });

  it("never confirms a real account without its passkey", async () => {
    let submit;
    ({ app, submit } = setup());
    const { address } = await register(app);
    const built = (
      await app.inject({ method: "POST", url: "/sales", payload: saleBody(address) })
    ).json();
    const confirm = await app.inject({
      method: "POST",
      url: `/sales/${built.id}/confirm`,
      payload: { account: address },
    });
    expect(confirm.statusCode).toBe(401);
    expect(submit).not.toHaveBeenCalled();
  });
});

describe("sales: Portuguese sentence -> passkey -> on-chain sale -> Pix", () => {
  let app: App;
  afterEach(() => app?.close());

  it("quotes a sale with the minimum that goes into the sentence", async () => {
    ({ app } = setup());
    const res = await app.inject({
      method: "GET",
      url: "/sell-quote?asset=bitcoin&amount=0.00104632",
    });
    expect(res.json()).toMatchObject({ brlOut: "503.90", minBrl: "498.86" });
  });

  it("builds the sale, sells after the passkey confirms, and pays the Pix once", async () => {
    let submit;
    let payout;
    let signedHashes: Hex[];
    ({ app, submit, payout, signedHashes } = setup());
    const { passkey, address } = await register(app);

    const res = await app.inject({ method: "POST", url: "/sales", payload: saleBody(address) });
    expect(res.statusCode).toBe(201);
    const built = res.json();
    expect(built).toMatchObject({
      state: "AUTHORIZING",
      challenge: USER_OP_HASH,
      credentialId: passkey.credentialId,
    });
    expect(submit).not.toHaveBeenCalled();

    const confirm = await app.inject({
      method: "POST",
      url: `/sales/${built.id}/confirm`,
      payload: { account: address, ...passkey.assert(hexToBytes(built.challenge)) },
    });
    expect(confirm.statusCode).toBe(202);
    const done = await waitFor(app, built.id, ["PAID_OUT", "FAILED"]);
    expect(done).toMatchObject({
      state: "PAID_OUT",
      brlOut: "503.90",
      payoutEndToEndId: "E-PAYOUT-1",
    });
    expect(signedHashes).toEqual([USER_OP_HASH]);
    expect(submit.mock.calls[0]?.[0]).toMatchObject({
      amountIn: 104_632n,
      minBrlOut: 498_860_000n,
    });
    expect(payout).toHaveBeenCalledWith({
      valor: "503.90",
      idempotencyKey: `0x${"ef".repeat(32)}`,
    });

    const twice = await app.inject({
      method: "POST",
      url: `/sales/${built.id}/confirm`,
      payload: { account: address, ...passkey.assert(hexToBytes(built.challenge)) },
    });
    expect(twice.statusCode).toBe(409);
  });

  it("retries a Pix payout that failed after the sale, without paying twice", async () => {
    let payout;
    ({ app, payout } = setup(undefined, { reconcileEveryMs: 5 }));
    payout.mockRejectedValueOnce(new Error("psp down"));
    const { passkey, address } = await register(app);
    const built = (
      await app.inject({ method: "POST", url: "/sales", payload: saleBody(address) })
    ).json();
    await app.inject({
      method: "POST",
      url: `/sales/${built.id}/confirm`,
      payload: { account: address, ...passkey.assert(hexToBytes(built.challenge)) },
    });
    const done = await waitFor(app, built.id, ["PAID_OUT", "FAILED"]);
    expect(done).toMatchObject({ state: "PAID_OUT", payoutEndToEndId: "E-PAYOUT-1" });
    expect(done.error).toBeUndefined();
    expect(payout).toHaveBeenCalledTimes(2);
    expect(
      new Set(
        payout.mock.calls.map(
          (c) => (c as unknown as [{ idempotencyKey: string }])[0].idempotencyKey,
        ),
      ).size,
    ).toBe(1);
  });

  it("does not sell when the passkey answered another challenge or is someone else's", async () => {
    let submit;
    ({ app, submit } = setup());
    const { passkey, address } = await register(app);
    const built = (
      await app.inject({ method: "POST", url: "/sales", payload: saleBody(address) })
    ).json();

    const wrongChallenge = await app.inject({
      method: "POST",
      url: `/sales/${built.id}/confirm`,
      payload: { account: address, ...passkey.assert(new Uint8Array(32)) },
    });
    expect(wrongChallenge.statusCode).toBe(401);

    const stranger = new SoftPasskey();
    const otherKey = await app.inject({
      method: "POST",
      url: `/sales/${built.id}/confirm`,
      payload: {
        account: address,
        ...stranger.assert(hexToBytes(built.challenge)),
        credentialId: passkey.credentialId,
      },
    });
    expect(otherKey.statusCode).toBe(401);
    expect(submit).not.toHaveBeenCalled();
  });

  it("refuses a sentence that differs from what the parameters say (WYSIWYS)", async () => {
    let wallets: Wallets;
    ({ app, wallets } = setup());
    const { address } = await register(app);
    const body = saleBody(address);
    const res = await app.inject({
      method: "POST",
      url: "/sales",
      payload: { ...body, textHash: textHash(sentence(body.amount, "100.00", body.deadline)) },
    });
    expect(res.json()).toEqual({ error: "text_mismatch" });
    expect(wallets.prepareSell).not.toHaveBeenCalled();
  });

  it.each([
    [{ amount: "1" }, "insufficient_balance"],
    [{ deadline: 1 }, "invalid_deadline"],
    [{ minBrl: "498.8" }, "invalid_min"],
    [{ account: "0x0000000000000000000000000000000000000009" }, "unknown_account"],
  ])("refuses %j", async (override, error) => {
    ({ app } = setup());
    const { address } = await register(app);
    const res = await app.inject({
      method: "POST",
      url: "/sales",
      payload: saleBody(address, override),
    });
    expect(res.json()).toEqual({ error });
  });

  it("marks the sale failed when the price moved, and pays nothing", async () => {
    let payout;
    ({ app, payout } = setup(async () => {
      throw new Error("Too little received");
    }));
    const { passkey, address } = await register(app);
    const built = (
      await app.inject({ method: "POST", url: "/sales", payload: saleBody(address) })
    ).json();
    await app.inject({
      method: "POST",
      url: `/sales/${built.id}/confirm`,
      payload: { account: address, ...passkey.assert(hexToBytes(built.challenge)) },
    });
    const done = await waitFor(app, built.id, ["PAID_OUT", "FAILED"]);
    expect(done).toMatchObject({ state: "FAILED", error: "price_moved" });
    expect(payout).not.toHaveBeenCalled();
  });

  it("refuses to pay when the on-chain event carries another sentence", async () => {
    let payout;
    ({ app, payout } = setup(async () => ({
      txHash: `0x${"cd".repeat(32)}` as Hex,
      requestId: `0x${"ef".repeat(32)}` as Hex,
      brlOut: 503_900_000n,
      textHash: `0x${"00".repeat(32)}` as Hex,
      blockTime: new Date(),
    })));
    const { passkey, address } = await register(app);
    const built = (
      await app.inject({ method: "POST", url: "/sales", payload: saleBody(address) })
    ).json();
    await app.inject({
      method: "POST",
      url: `/sales/${built.id}/confirm`,
      payload: { account: address, ...passkey.assert(hexToBytes(built.challenge)) },
    });
    const done = await waitFor(app, built.id, ["PAID_OUT", "FAILED"]);
    expect(done).toMatchObject({ state: "FAILED", error: "event_text_mismatch" });
    expect(payout).not.toHaveBeenCalled();
  });

  it("lists holdings valued in BRL", async () => {
    ({ app } = setup());
    const { address } = await register(app);
    const res = await app.inject({ method: "GET", url: `/accounts/${address}/holdings` });
    expect(res.json()).toMatchObject({
      totalBrl: "503.90",
      holdings: [{ assetId: "bitcoin", amount: "0.00104632", valueBrl: "503.90" }],
    });
  });
});
