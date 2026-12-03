import { readFileSync } from "node:fs";
import type { Deployment } from "@cota/market";
import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  parseAbi,
  parseEventLogs,
  stringToBytes,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

export interface SettleInput {
  txid: string;
  account: Address;
  asset: Address;
  brlUnits: bigint;
  minOut: bigint;
}

export interface Settlement {
  txHash: Hex;
  amountOut: bigint;
  blockTime: Date;
}

/** Settles a paid Pix on-chain (OnRampRouter.settleBuy). */
export interface Issuer {
  settleBuy(input: SettleInput): Promise<Settlement>;
}

/** issuanceId = keccak256(txid): the same Pix can never buy twice on-chain. */
export function issuanceId(txid: string): Hex {
  return keccak256(stringToBytes(txid));
}

const onRampAbi = parseAbi([
  "function settleBuy(bytes32 issuanceId, address account, address asset, uint256 brlAmount, uint256 minOut) returns (uint256)",
  "function settled(bytes32 issuanceId) view returns (bool)",
  "event Bought(bytes32 indexed issuanceId, address indexed account, address indexed asset, uint256 brlAmount, uint256 amountOut)",
]);

/** Real issuer on Base Sepolia, signing with the testnet issuer key. */
export class ViemIssuer implements Issuer {
  private readonly publicClient;
  private readonly walletClient;

  constructor(
    rpcUrl: string,
    privateKey: Hex,
    private readonly onRamp: Address,
  ) {
    const account = privateKeyToAccount(privateKey);
    const transport = http(rpcUrl);
    this.publicClient = createPublicClient({ chain: baseSepolia, transport });
    this.walletClient = createWalletClient({ account, chain: baseSepolia, transport });
  }

  async settleBuy(input: SettleInput): Promise<Settlement> {
    const id = issuanceId(input.txid);
    // Reconcile first: a previous attempt may have landed before the network dropped.
    const existing = await this.findSettlement(id);
    if (existing) return existing;

    let hash: Hex;
    try {
      hash = await this.walletClient.writeContract({
        address: this.onRamp,
        abi: onRampAbi,
        functionName: "settleBuy",
        args: [id, input.account, input.asset, input.brlUnits, input.minOut],
      });
    } catch (error) {
      const landed = await this.findSettlement(id);
      if (landed) return landed;
      throw error;
    }
    const receipt = await this.publicClient.waitForTransactionReceipt({
      hash,
      pollingInterval: 500,
    });
    if (receipt.status !== "success") throw new Error(`settleBuy reverted: ${hash}`);
    const [bought] = parseEventLogs({ abi: onRampAbi, logs: receipt.logs, eventName: "Bought" });
    const block = await this.publicClient.getBlock({ blockNumber: receipt.blockNumber });
    return {
      txHash: hash,
      amountOut: bought?.args.amountOut ?? 0n,
      blockTime: new Date(Number(block.timestamp) * 1000),
    };
  }

  private async findSettlement(id: Hex): Promise<Settlement | undefined> {
    const done = await this.publicClient.readContract({
      address: this.onRamp,
      abi: onRampAbi,
      functionName: "settled",
      args: [id],
    });
    if (!done) return undefined;
    const latest = await this.publicClient.getBlockNumber();
    const logs = await this.publicClient.getContractEvents({
      address: this.onRamp,
      abi: onRampAbi,
      eventName: "Bought",
      args: { issuanceId: id },
      fromBlock: latest > 10_000n ? latest - 10_000n : 0n,
    });
    const log = logs[0];
    if (!log?.transactionHash) return undefined;
    const block = await this.publicClient.getBlock({ blockNumber: log.blockNumber });
    return {
      txHash: log.transactionHash,
      amountOut: log.args.amountOut ?? 0n,
      blockTime: new Date(Number(block.timestamp) * 1000),
    };
  }
}

export function loadDeployment(file: string): Deployment {
  return JSON.parse(readFileSync(file, "utf-8")) as Deployment;
}
