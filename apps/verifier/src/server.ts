import Fastify, { type FastifyInstance } from "fastify";

export const SERVICE_NAME = "verifier";

/** Reads RedeemRequested events, applies rules V1-V7 and orders the simulated Pix payout. */
export function buildServer(): FastifyInstance {
  const app = Fastify({ logger: false });

  app.get("/health", () => ({ status: "ok", service: SERVICE_NAME }));

  return app;
}
