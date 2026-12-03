import { encodePacked, parseAbi, type Address, type PublicClient } from "viem";
import { POOL_FEE, type Asset, type TokenKey } from "./catalog";
import type { Quoter } from "./quote";

/** Shape of packages/contracts/deployments/base-sepolia.json. */
export type Deployment = Record<TokenKey | "quoterV2" | "onRamp" | "offRamp", Address>;

const quoterAbi = parseAbi([
  "function quoteExactInput(bytes path, uint256 amountIn) returns (uint256 amountOut, uint160[] sqrtPriceX96AfterList, uint32[] initializedTicksCrossedList, uint256 gasEstimate)",
]);
const fundAbi = parseAbi(["function navUsd() view returns (uint256)"]);

/** Uniswap V3 path: token | fee | token | fee | token ... */
export function encodePath(tokens: Address[]): `0x${string}` {
  const types: ("address" | "uint24")[] = [];
  const values: (Address | number)[] = [];
  tokens.forEach((token, i) => {
    if (i > 0) {
      types.push("uint24");
      values.push(POOL_FEE);
    }
    types.push("address");
    values.push(token);
  });
  return encodePacked(types, values);
}

/** Live quotes from the official Uniswap V3 QuoterV2 over our pools (same as the routers execute). */
export class UniswapQuoter implements Quoter {
  readonly source = "uniswap-v3" as const;

  constructor(
    private readonly client: PublicClient,
    private readonly deployment: Deployment,
  ) {}

  private path(keys: TokenKey[]): `0x${string}` {
    return encodePath(keys.map((k) => this.deployment[k]));
  }

  private async quote(path: `0x${string}`, amountIn: bigint): Promise<bigint> {
    const { result } = await this.client.simulateContract({
      address: this.deployment.quoterV2,
      abi: quoterAbi,
      functionName: "quoteExactInput",
      args: [path, amountIn],
    });
    return result[0];
  }

  private async nav(): Promise<bigint> {
    return this.client.readContract({
      address: this.deployment.fund,
      abi: fundAbi,
      functionName: "navUsd",
    });
  }

  async quoteBuy(asset: Asset, brlIn: bigint): Promise<bigint> {
    const out = await this.quote(this.path(asset.route), brlIn);
    if (asset.kind !== "fund") return out;
    return (out * 10n ** 6n) / (await this.nav());
  }

  async quoteSell(asset: Asset, amountIn: bigint): Promise<bigint> {
    const back = [...asset.route].reverse();
    if (asset.kind !== "fund") return this.quote(this.path(back), amountIn);
    const usd = (amountIn * (await this.nav())) / 10n ** 6n;
    return this.quote(this.path(back), usd);
  }
}
