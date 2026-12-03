// Creates a TESTNET-ONLY deployer key with Foundry's `cast wallet new` (inside Docker) and
// stores it in ../.env (git-ignored). Prints only the public address, to fund at a faucet.
// Never use this key on mainnet or with real funds.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const IMAGE = process.env.FOUNDRY_IMAGE ?? "ghcr.io/foundry-rs/foundry:stable";
const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.env");
const current = existsSync(envPath) ? readFileSync(envPath, "utf-8") : "";

const existing = /^DEPLOYER_ADDRESS=(0x[0-9a-fA-F]{40})$/m.exec(current);
if (/^DEPLOYER_PRIVATE_KEY=/m.test(current) && existing) {
  console.log(`A testnet key already exists in .env. Address: ${existing[1]}`);
  process.exit(0);
}

const result = spawnSync("docker", ["run", "--rm", IMAGE, "cast wallet new --json"], {
  encoding: "utf-8",
});
if (result.status !== 0) {
  console.error("Could not run Foundry in Docker. Is Docker Desktop running?");
  console.error(result.stderr);
  process.exit(1);
}

const [wallet] = JSON.parse(result.stdout);
const lines = [
  current.trimEnd(),
  "# Base Sepolia TESTNET ONLY - created by scripts/new-testnet-key.mjs. Never commit.",
  `DEPLOYER_PRIVATE_KEY=${wallet.private_key}`,
  `DEPLOYER_ADDRESS=${wallet.address}`,
  "",
].filter((line, i) => i > 0 || line.length > 0);
writeFileSync(envPath, lines.join("\n"), { encoding: "utf-8", mode: 0o600 });

console.log("Testnet key saved to .env (git-ignored).");
console.log(`Address to fund at the Base Sepolia faucet: ${wallet.address}`);
