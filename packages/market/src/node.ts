import { readFileSync } from "node:fs";
import { UniswapQuoter, type Deployment } from "./onchain";
import { ReferenceQuoter, type Quoter } from "./quote";
import { createPublicClient, http } from "viem";

/**
 * Node-only entry (`@cota/market/node`): reads the deployment file.
 * Live quotes from Uniswap V3 when RPC_URL and DEPLOYMENT_FILE are set
 * (packages/contracts/deployments/base-sepolia.json); otherwise the reference quoter.
 */
export function createQuoter(env: NodeJS.ProcessEnv = process.env): Quoter {
  const { RPC_URL, DEPLOYMENT_FILE } = env;
  if (!RPC_URL || !DEPLOYMENT_FILE) return new ReferenceQuoter();
  const deployment = JSON.parse(readFileSync(DEPLOYMENT_FILE, "utf-8")) as Deployment;
  // Read-only eth_calls: no chain-specific formatters needed.
  const client = createPublicClient({ transport: http(RPC_URL) });
  return new UniswapQuoter(client, deployment);
}
