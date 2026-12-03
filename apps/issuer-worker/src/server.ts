import Fastify, { type FastifyInstance } from "fastify";

export const SERVICE_NAME = "issuer-worker";

/** Outbox consumer: issues shares with mintFor(issuanceId) and reconciles by event. */
export function buildServer(): FastifyInstance {
  const app = Fastify({ logger: false });

  app.get("/health", () => ({ status: "ok", service: SERVICE_NAME }));

  return app;
}
