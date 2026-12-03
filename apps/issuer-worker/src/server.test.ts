import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "./server.js";

describe("issuer-worker server", () => {
  const app = buildServer();
  afterAll(() => app.close());

  it("answers /health", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", service: "issuer-worker" });
  });
});
