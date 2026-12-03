import { ReferenceQuoter } from "@cota/market";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createQuoter } from "@cota/market/node";
import { buildServer } from "./server.js";

describe("api server", () => {
  const app = buildServer();
  afterAll(() => app.close());

  it("answers /health", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", service: "api" });
  });

  it("lists assets with the fund first and prices in BRL", async () => {
    const res = await app.inject({ method: "GET", url: "/assets" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.source).toBe("reference");
    expect(body.assets[0]).toMatchObject({ id: "cota-fundo-global", featured: true });
    expect(body.assets.map((a: { id: string }) => a.id)).toEqual([
      "cota-fundo-global",
      "bitcoin",
      "bnb",
      "dolar-digital",
      "ethereum",
    ]);
  });

  it("caches the asset list for a few seconds", async () => {
    const quoter = new ReferenceQuoter();
    const spy = vi.spyOn(quoter, "quoteBuy");
    const cached = buildServer({ quoter });
    await cached.inject({ method: "GET", url: "/assets" });
    await cached.inject({ method: "GET", url: "/assets" });
    expect(spy).toHaveBeenCalledTimes(5); // one quote per asset, only once
    await cached.close();
  });

  it("quotes R$ 510,00 in Bitcoin with the 1% price protection", async () => {
    const res = await app.inject({ method: "GET", url: "/quote?asset=bitcoin&brl=510.00" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      assetId: "bitcoin",
      amountOut: "0.00104632",
      minOutUnits: "103585",
    });
  });

  it.each([
    ["/quote?asset=nope&brl=510", 404],
    ["/quote?asset=bitcoin&brl=abc", 400],
    ["/quote?asset=bitcoin&brl=5", 400],
    ["/quote?asset=bitcoin&brl=510.123", 400],
    ["/quote?asset=bitcoin&brl=999999", 400],
  ])("rejects %s with %i", async (url, status) => {
    const res = await app.inject({ method: "GET", url });
    expect(res.statusCode).toBe(status);
  });
});

describe("createQuoter", () => {
  it("falls back to reference quotes without RPC and deployment", () => {
    expect(createQuoter({}).source).toBe("reference");
  });
});
