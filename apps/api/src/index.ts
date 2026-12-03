import path from "node:path";
import { fileURLToPath } from "node:url";
import { createQuoter } from "@cota/market/node";
import type { Hex } from "viem";
import { AccountStore } from "./accounts";
import { OrderStore } from "./orders";
import { loadDeployment, ViemIssuer } from "./issuer";
import { HttpPixProvider } from "./pix";
import { buildServer, SERVICE_NAME } from "./server";
import { SmartAccountWallets } from "./wallets";

const env = process.env;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
env.DEPLOYMENT_FILE ??= path.join(root, "packages/contracts/deployments/base-sepolia.json");

const port = Number(env.PORT ?? 4000);
const quoter = createQuoter(env);
const issuerKey = (env.ISSUER_PRIVATE_KEY || env.DEPLOYER_PRIVATE_KEY) as Hex | undefined;
const deployment = env.RPC_URL ? loadDeployment(env.DEPLOYMENT_FILE) : undefined;

const app = buildServer({
  quoter,
  ...(deployment && issuerKey && env.RPC_URL
    ? {
        deployment,
        issuer: new ViemIssuer(env.RPC_URL, issuerKey, deployment.onRamp),
        wallets: new SmartAccountWallets(env.RPC_URL, issuerKey, deployment),
        pix: new HttpPixProvider(
          env.PIX_PROVIDER_URL ?? "http://localhost:4001",
          env.PIX_PUBLIC_URL ?? env.PIX_PROVIDER_URL ?? "http://localhost:4001",
        ),
      }
    : {}),
  ...(env.PIX_WEBHOOK_SECRET ? { webhookSecret: env.PIX_WEBHOOK_SECRET } : {}),
  webBaseUrl: env.WEB_BASE_URL ?? "http://localhost:3000",
  // Passkey public keys and account addresses (no secrets), in the git-ignored runtime folder.
  accounts: new AccountStore(env.ACCOUNTS_FILE ?? path.join(root, ".data/passkeys.json")),
  // Orders and sales survive restarts (the judges may test while the api is redeployed).
  store: new OrderStore(env.ORDERS_FILE ?? path.join(root, ".data/orders.json")),
  salesFile: env.SALES_FILE ?? path.join(root, ".data/sales.json"),
  // Lost webhooks and orders interrupted by a restart are picked up again.
  reconcileEveryMs: 30_000,
});

app.listen({ port, host: "0.0.0.0" }).then(
  (address) =>
    console.log(
      `${SERVICE_NAME} listening on ${address} (quotes: ${quoter.source}, orders: ${
        deployment && issuerKey ? "on-chain" : "off"
      })`,
    ),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
