import { ASSETS, type Deployment } from "@cota/market";
import {
  concat,
  createPublicClient,
  createWalletClient,
  decodeErrorResult,
  encodeFunctionData,
  erc20Abi,
  http,
  parseAbi,
  parseEventLogs,
  type Address,
  type Hex,
} from "viem";
import {
  entryPoint06Abi,
  entryPoint06Address,
  getUserOperationHash,
  toCoinbaseSmartAccount,
  type UserOperation,
  type WebAuthnAccount,
} from "viem/account-abstraction";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { addressOnlyOwner } from "./passkeys";

export interface SellParams {
  asset: Address;
  amountIn: bigint;
  minBrlOut: bigint;
  textHash: Hex;
  deadline: bigint;
}

export interface SellResult {
  txHash: Hex;
  requestId: Hex;
  brlOut: bigint;
  /** textHash recorded in the SellRequested event (checked again by the verifier rule V6). */
  textHash: Hex;
  blockTime: Date;
}

/** A sale built for the person's smart account, waiting for their passkey. */
export interface PreparedSell {
  /** User operation hash: the WebAuthn challenge the passkey signs. */
  hash: Hex;
  userOperation: UserOperation<"0.6">;
}

/** Balances and sales of the passkey smart accounts. */
export interface Wallets {
  /** Asset units held, by asset id. */
  balances(account: Address): Promise<Record<string, bigint>>;
  /** Smart account address owned by this passkey public key (x || y). */
  accountAddress(publicKey: Hex): Promise<Address>;
  /** approve + OffRampRouter.sell as one user operation; returns the hash to sign. */
  prepareSell(publicKey: Hex, params: SellParams): Promise<PreparedSell>;
  /** Signs with the person's assertion, submits through the EntryPoint and reads the event. */
  submitSell(prepared: PreparedSell, owner: WebAuthnAccount): Promise<SellResult>;
}

const offRampAbi = parseAbi([
  "function sell(address asset, uint256 amountIn, uint256 minBrlOut, bytes32 textHash, uint256 deadline) returns (bytes32, uint256)",
  "event SellRequested(bytes32 indexed requestId, address indexed account, address indexed asset, uint256 amountIn, uint256 brlOut, bytes32 textHash)",
  "error Expired(uint256 deadline)",
  "error ZeroAmount()",
]);

/** Coinbase Smart Wallet v1.1: passkey (P-256) owners, verified with the RIP-7212 precompile. */
const SMART_ACCOUNT_VERSION = "1.1";
/** Gas limits for approve + sell (2-hop swap); generous because the app pays (fees are 0). */
const CALL_GAS = 700_000n;
const VERIFICATION_GAS = 800_000n;
const VERIFICATION_GAS_WITH_DEPLOY = 1_200_000n;
const PRE_VERIFICATION_GAS = 100_000n;

/**
 * Smart accounts (ERC-4337 v0.6) owned by passkeys. The api is the bundler: the issuer submits
 * EntryPoint.handleOps and pays the gas itself, so user operations carry zero fees. Production
 * swaps this for a bundler + paymaster service without changing the account or the contracts.
 */
export class SmartAccountWallets implements Wallets {
  private readonly publicClient;
  private readonly issuer;

  constructor(
    rpcUrl: string,
    issuerKey: Hex,
    private readonly deployment: Deployment,
  ) {
    const transport = http(rpcUrl);
    this.publicClient = createPublicClient({ chain: baseSepolia, transport });
    this.issuer = createWalletClient({
      account: privateKeyToAccount(issuerKey),
      chain: baseSepolia,
      transport,
    });
  }

  async balances(account: Address): Promise<Record<string, bigint>> {
    const entries = await Promise.all(
      ASSETS.map(async (asset) => {
        const balance = await this.publicClient.readContract({
          address: this.deployment[asset.token],
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [account],
        });
        return [asset.id, balance] as const;
      }),
    );
    return Object.fromEntries(entries);
  }

  async accountAddress(publicKey: Hex): Promise<Address> {
    return (await this.smartAccount(addressOnlyOwner(publicKey))).getAddress();
  }

  async prepareSell(publicKey: Hex, params: SellParams): Promise<PreparedSell> {
    const account = await this.smartAccount(addressOnlyOwner(publicKey));
    const sender = await account.getAddress();
    const [code, nonce, factory, callData] = await Promise.all([
      this.publicClient.getCode({ address: sender }),
      account.getNonce(),
      account.getFactoryArgs(),
      account.encodeCalls([
        {
          to: params.asset,
          data: encodeFunctionData({
            abi: erc20Abi,
            functionName: "approve",
            args: [this.deployment.offRamp, params.amountIn],
          }),
        },
        {
          to: this.deployment.offRamp,
          data: encodeFunctionData({
            abi: offRampAbi,
            functionName: "sell",
            args: [
              params.asset,
              params.amountIn,
              params.minBrlOut,
              params.textHash,
              params.deadline,
            ],
          }),
        },
      ]),
    ]);
    const deployed = code !== undefined && code !== "0x";
    // The first sale also deploys the account (it already holds what the person bought).
    const initCode =
      deployed || !factory.factory || !factory.factoryData
        ? "0x"
        : concat([factory.factory, factory.factoryData]);
    const userOperation: UserOperation<"0.6"> = {
      sender,
      nonce,
      initCode,
      callData,
      callGasLimit: CALL_GAS,
      verificationGasLimit: deployed ? VERIFICATION_GAS : VERIFICATION_GAS_WITH_DEPLOY,
      preVerificationGas: PRE_VERIFICATION_GAS,
      maxFeePerGas: 0n,
      maxPriorityFeePerGas: 0n,
      paymasterAndData: "0x",
      signature: "0x",
    };
    const hash = getUserOperationHash({
      chainId: baseSepolia.id,
      entryPointAddress: entryPoint06Address,
      entryPointVersion: "0.6",
      userOperation,
    });
    return { hash, userOperation };
  }

  async submitSell(prepared: PreparedSell, owner: WebAuthnAccount): Promise<SellResult> {
    const account = await this.smartAccount(owner);
    const signature = await account.signUserOperation({
      ...prepared.userOperation,
      chainId: baseSepolia.id,
    });
    const userOperation = {
      ...prepared.userOperation,
      initCode: prepared.userOperation.initCode ?? "0x",
      paymasterAndData: prepared.userOperation.paymasterAndData ?? "0x",
      signature,
    };

    let hash: Hex;
    try {
      hash = await this.issuer.writeContract({
        address: entryPoint06Address,
        abi: entryPoint06Abi,
        functionName: "handleOps",
        args: [[userOperation], this.issuer.account.address],
      });
    } catch (error) {
      // FailedOp "AA24 signature error" and friends: the passkey did not authorize this.
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(/AA2\d/.test(message) ? "not_authorized" : message, { cause: error });
    }
    const receipt = await this.publicClient.waitForTransactionReceipt({
      hash,
      pollingInterval: 500,
    });
    if (receipt.status !== "success") throw new Error(`handleOps reverted: ${hash}`);

    const [operation] = parseEventLogs({
      abi: entryPoint06Abi,
      logs: receipt.logs,
      eventName: "UserOperationEvent",
    });
    if (!operation?.args.success) {
      const [reason] = parseEventLogs({
        abi: entryPoint06Abi,
        logs: receipt.logs,
        eventName: "UserOperationRevertReason",
      });
      throw new Error(reason ? describeRevert(reason.args.revertReason) : "sale_failed");
    }
    const [event] = parseEventLogs({
      abi: offRampAbi,
      logs: receipt.logs,
      eventName: "SellRequested",
    });
    if (!event) throw new Error(`SellRequested not found in ${hash}`);
    const block = await this.publicClient.getBlock({ blockNumber: receipt.blockNumber });
    return {
      txHash: hash,
      requestId: event.args.requestId,
      brlOut: event.args.brlOut,
      textHash: event.args.textHash,
      blockTime: new Date(Number(block.timestamp) * 1000),
    };
  }

  private smartAccount(owner: WebAuthnAccount) {
    return toCoinbaseSmartAccount({
      client: this.publicClient,
      owners: [owner],
      version: SMART_ACCOUNT_VERSION,
    });
  }
}

/** "Expired", "Too little received"... from the inner call's revert data. */
function describeRevert(data: Hex): string {
  try {
    const decoded = decodeErrorResult({ abi: offRampAbi, data });
    const [first] = decoded.args ?? [];
    return typeof first === "string" ? first : decoded.errorName;
  } catch {
    return "sale_failed";
  }
}
