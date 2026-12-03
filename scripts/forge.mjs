// Runs Foundry inside its official Docker image, so nothing needs to be installed on Windows.
// Usage: node scripts/forge.mjs <task> [extra forge args]
// Tasks that need the testnet key (deploy, balance) read it from ../.env and pass it to the
// container through the environment, so it never appears on a command line or in the output.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const IMAGE = process.env.FOUNDRY_IMAGE ?? "ghcr.io/foundry-rs/foundry:stable";
const PUBLIC_BASE_SEPOLIA_RPC = "https://sepolia.base.org";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const contractsDir = path.join(root, "packages/contracts");

const tasks = {
  install:
    "forge install --no-git foundry-rs/forge-std@v1.9.7 OpenZeppelin/openzeppelin-contracts@v5.4.0",
  build: "forge build",
  fmt: "forge fmt --check src test script",
  // Unit, fuzz and invariant tests. Fork tests skip themselves without BASE_SEPOLIA_RPC_URL.
  test: "forge test -vv",
  // Fork tests against the official Uniswap V3 contracts on Base Sepolia.
  fork: "forge test -vv --match-path 'test/fork/*'",
  // Simulates the full deployment on a Base Sepolia fork (no broadcast, no key needed).
  "deploy:dry": "forge script script/DeployMarket.s.sol --fork-url $BASE_SEPOLIA_RPC_URL",
  // Real deployment to Base Sepolia with the testnet key from .env; writes deployments/base-sepolia.json.
  deploy:
    "forge script script/DeployMarket.s.sol --rpc-url $BASE_SEPOLIA_RPC_URL --broadcast --slow --private-key $DEPLOYER_PRIVATE_KEY",
  // ETH balance of the testnet deployer.
  balance: "cast balance $DEPLOYER_ADDRESS --rpc-url $BASE_SEPOLIA_RPC_URL --ether",
};

const NEEDS_RPC = new Set(["fork", "deploy:dry", "deploy", "balance"]);
const NEEDS_KEY = new Set(["deploy", "balance"]);

/** Minimal .env reader (KEY=value lines). */
function readDotEnv() {
  const file = path.join(root, ".env");
  if (!existsSync(file)) return {};
  return Object.fromEntries(
    readFileSync(file, "utf-8")
      .split(/\r?\n/)
      .map((line) => /^([A-Z0-9_]+)=(.*)$/.exec(line.trim()))
      .filter(Boolean)
      .map((m) => [m[1], m[2]]),
  );
}

const [task, ...extra] = process.argv.slice(2);
if (!task || !(task in tasks)) {
  console.error(`Usage: node scripts/forge.mjs <${Object.keys(tasks).join("|")}> [args]`);
  process.exit(2);
}

const dotenv = readDotEnv();
const childEnv = { ...process.env };
const dockerEnv = [];
if (NEEDS_RPC.has(task)) {
  childEnv.BASE_SEPOLIA_RPC_URL =
    process.env.BASE_SEPOLIA_RPC_URL || dotenv.RPC_URL || PUBLIC_BASE_SEPOLIA_RPC;
  dockerEnv.push("-e", "BASE_SEPOLIA_RPC_URL");
}
if (NEEDS_KEY.has(task)) {
  if (!dotenv.DEPLOYER_PRIVATE_KEY || !dotenv.DEPLOYER_ADDRESS) {
    console.error("No testnet key in .env. Run: pnpm keys:testnet");
    process.exit(1);
  }
  // Passed by name only: docker reads the values from this process's environment.
  childEnv.DEPLOYER_PRIVATE_KEY = dotenv.DEPLOYER_PRIVATE_KEY;
  childEnv.DEPLOYER_ADDRESS = dotenv.DEPLOYER_ADDRESS;
  dockerEnv.push("-e", "DEPLOYER_PRIVATE_KEY", "-e", "DEPLOYER_ADDRESS");
}
if (task === "deploy:dry") {
  childEnv.DRY_RUN = "true";
  dockerEnv.push("-e", "DRY_RUN");
}

const command = [tasks[task], ...extra].join(" ");
const result = spawnSync(
  "docker",
  ["run", "--rm", ...dockerEnv, "-v", `${contractsDir}:/app`, "-w", "/app", IMAGE, command],
  { stdio: "inherit", env: childEnv },
);
process.exit(result.status ?? 1);
