import { verifyWebhook } from "@cota/shared-types/webhook";
import { afterAll, describe, expect, it, vi } from "vitest";
import { buildServer } from "./server";

const TXID = "a".repeat(30);
const SECRET = "s3cret";

function setup(now = () => new Date("2026-12-01T12:00:00Z")) {
  const fetchFn = vi.fn(async () => new Response(null, { status: 200 }));
  const app = buildServer({
    webhookUrl: "http://api/webhook/pix",
    webhookSecret: SECRET,
    fetchFn: fetchFn as unknown as typeof fetch,
    now,
  });
  return { app, fetchFn };
}

describe("pix-sim", () => {
  const { app, fetchFn } = setup();
  afterAll(() => app.close());

  it("answers /health", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.json()).toEqual({ status: "ok", service: "pix-sim" });
  });

  it("creates a charge and refuses a reused txid", async () => {
    const res = await app.inject({
      method: "PUT",
      url: `/cob/${TXID}`,
      payload: { valor: "510.00", returnUrl: "http://web/pedido/1" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      txid: TXID,
      status: "ATIVA",
      valor: { original: "510.00" },
    });
    const again = await app.inject({
      method: "PUT",
      url: `/cob/${TXID}`,
      payload: { valor: "1.00" },
    });
    expect(again.statusCode).toBe(409);
  });

  it("serves the bank page", async () => {
    const res = await app.inject({ method: "GET", url: `/banco/${TXID}` });
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.body).toContain("Pagar R$ 510,00");
  });

  it("paying sends a signed webhook and redirects back to the app", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/banco/${TXID}/pagar`,
      headers: { accept: "text/html" },
    });
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe("http://web/pedido/1");

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    const body = init.body as string;
    expect(JSON.parse(body).pix[0]).toMatchObject({ txid: TXID, valor: "510.00" });
    expect(
      verifyWebhook(
        SECRET,
        body,
        headers["x-pix-signature"],
        headers["x-pix-timestamp"],
        Number(headers["x-pix-timestamp"]),
      ),
    ).toBe("ok");
  });

  it("paying twice keeps the same endToEndId (the api deduplicates by it)", async () => {
    const res = await app.inject({ method: "POST", url: `/banco/${TXID}/pagar` });
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    const first = JSON.parse(init.body as string).pix[0].endToEndId;
    expect(res.json().endToEndId).toBe(first);
  });

  it("refuses paying an expired charge", async () => {
    let t = new Date("2026-12-01T12:00:00Z");
    const { app: exp } = setup(() => t);
    const txid = "b".repeat(30);
    await exp.inject({ method: "PUT", url: `/cob/${txid}`, payload: { valor: "10.00" } });
    t = new Date("2026-12-01T12:11:00Z");
    const res = await exp.inject({ method: "POST", url: `/banco/${txid}/pagar` });
    expect(res.statusCode).toBe(410);
    await exp.close();
  });
});

describe("pix-sim payouts", () => {
  it("pays once per idempotency key", async () => {
    const { app } = setup();
    const send = () =>
      app.inject({
        method: "POST",
        url: "/pix/envios",
        headers: { "idempotency-key": "0xrequest-1" },
        payload: { valor: "498.86" },
      });
    const first = await send();
    const second = await send();
    expect(first.statusCode).toBe(201);
    expect(second.json()).toMatchObject({ repetido: true, endToEndId: first.json().endToEndId });
    const bad = await app.inject({ method: "POST", url: "/pix/envios", payload: { valor: "1" } });
    expect(bad.statusCode).toBe(400);
    await app.close();
  });
});

describe("pix-sim: delivery guarantees", () => {
  const TX = "b".repeat(30);

  async function payWith(fetchFn: ReturnType<typeof vi.fn>) {
    const app = buildServer({
      webhookUrl: "http://api/webhook/pix",
      webhookSecret: SECRET,
      webhookRetryMs: [1, 1],
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    await app.inject({ method: "PUT", url: `/cob/${TX}`, payload: { valor: "510.00" } });
    await app.inject({ method: "POST", url: `/banco/${TX}/pagar` });
    return app;
  }

  it("delivers the webhook again until the api accepts it", async () => {
    const fetchFn = vi
      .fn()
      .mockRejectedValueOnce(new Error("api down"))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValue(new Response(null, { status: 200 }));
    const app = await payWith(fetchFn);
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(3));
    await new Promise((r) => setTimeout(r, 10));
    expect(fetchFn).toHaveBeenCalledTimes(3); // stops after the first 2xx
    await app.close();
  });

  it("the charge query lists the Pix once it is paid (reconciliation)", async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 200 }));
    const app = await payWith(fetchFn);
    const cob = (await app.inject({ method: "GET", url: `/cob/${TX}` })).json();
    expect(cob).toMatchObject({ status: "CONCLUIDA", pix: [{ valor: "510.00" }] });
    expect(cob.pix[0].endToEndId).toMatch(/^E/);
    await app.close();
  });
});
