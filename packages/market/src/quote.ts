import { ASSETS, BRL_DECIMALS, REFERENCE_BRL_PER_USD, USD_DECIMALS, type Asset } from "./catalog";
import { formatUnits, parseUnits, withSlippage } from "./units";

export interface Quoter {
  readonly source: "reference" | "uniswap-v3";
  /** Asset units received for `brlIn` BRLx units (fees included, before price protection). */
  quoteBuy(asset: Asset, brlIn: bigint): Promise<bigint>;
  /** BRLx units received for selling `amountIn` asset units (fees included). */
  quoteSell(asset: Asset, amountIn: bigint): Promise<bigint>;
}

/** Default price protection: 1% (docs: "se o preço mudar mais de 1%..."). */
export const PRICE_PROTECTION_BPS = 100;

const FEE_NUM = 997n; // one 0,3% pool fee per hop
const FEE_DEN = 1000n;

/**
 * Quotes from the reference prices with the same math as the seeded pools (mid price and a
 * 0,3% fee per hop, no price impact). Used for local development and tests; production quotes
 * come from the on-chain QuoterV2.
 */
export class ReferenceQuoter implements Quoter {
  readonly source = "reference" as const;
  private readonly brlPerUsd = parseUnits(REFERENCE_BRL_PER_USD, BRL_DECIMALS);

  async quoteBuy(asset: Asset, brlIn: bigint): Promise<bigint> {
    const usd = (brlIn * 10n ** BigInt(USD_DECIMALS) * FEE_NUM) / (this.brlPerUsd * FEE_DEN);
    if (asset.token === "usd") return usd;
    const price = parseUnits(asset.referenceUsd, USD_DECIMALS);
    if (asset.kind === "fund") return (usd * 10n ** 6n) / price;
    return (usd * 10n ** BigInt(asset.decimals) * FEE_NUM) / (price * FEE_DEN);
  }

  async quoteSell(asset: Asset, amountIn: bigint): Promise<bigint> {
    const price = parseUnits(asset.referenceUsd, USD_DECIMALS);
    let usd: bigint;
    if (asset.token === "usd") usd = amountIn;
    else if (asset.kind === "fund") usd = (amountIn * price) / 10n ** 6n;
    else usd = (amountIn * price * FEE_NUM) / (10n ** BigInt(asset.decimals) * FEE_DEN);
    return (usd * this.brlPerUsd * FEE_NUM) / (10n ** BigInt(USD_DECIMALS) * FEE_DEN);
  }
}

export interface BuyQuote {
  assetId: string;
  source: Quoter["source"];
  /** Decimal strings, ready for display and for the API. */
  brlIn: string;
  amountOut: string;
  /** Minimum accepted on-chain (price protection), in asset units. */
  minOutUnits: string;
  /** Price paid per 1 unit of the asset, in BRL with 2 decimals. */
  priceBrl: string;
}

/** Price per unit in BRL (2 decimals, rounded down) given what was paid and received. */
export function unitPriceBrl(brlIn: bigint, amountOut: bigint, decimals: number): string {
  if (amountOut === 0n) return "0";
  const brlPerUnit = (brlIn * 10n ** BigInt(decimals)) / amountOut; // BRL units (6 decimals)
  const cents = brlPerUnit / 10n ** BigInt(BRL_DECIMALS - 2);
  return formatUnits(cents, 2);
}

export async function buyQuote(quoter: Quoter, asset: Asset, brl: string): Promise<BuyQuote> {
  const brlIn = parseUnits(brl, BRL_DECIMALS);
  const out = await quoter.quoteBuy(asset, brlIn);
  return {
    assetId: asset.id,
    source: quoter.source,
    brlIn: formatUnits(brlIn, BRL_DECIMALS),
    amountOut: formatUnits(out, asset.decimals),
    minOutUnits: withSlippage(out, PRICE_PROTECTION_BPS).toString(),
    priceBrl: unitPriceBrl(brlIn, out, asset.decimals),
  };
}

export interface ListedAsset extends Asset {
  /** Buy price per unit in BRL (from a R$ 1.000,00 quote), 2 decimals. */
  priceBrl: string;
}

/** The catalog with current buy prices, in display order (featured first, then alphabetical). */
export async function listAssets(quoter: Quoter, assets: readonly Asset[] = ASSETS) {
  const probe = parseUnits("1000", BRL_DECIMALS);
  const listed: ListedAsset[] = [];
  for (const asset of assets) {
    const out = await quoter.quoteBuy(asset, probe);
    listed.push({ ...asset, priceBrl: unitPriceBrl(probe, out, asset.decimals) });
  }
  return listed;
}

export interface SellQuote {
  assetId: string;
  source: Quoter["source"];
  /** Quantity sold, decimal string. */
  amountIn: string;
  /** Expected BRL, decimal string with 2 places (rounded down). */
  brlOut: string;
  /** Minimum BRL accepted on-chain (1% price protection), 2 places: goes into the sentence. */
  minBrl: string;
  /** Same minimum in BRLx units (6 decimals), whole cents. */
  minBrlUnits: string;
}

const CENT = 10n ** BigInt(BRL_DECIMALS - 2);

/** Rounds BRLx units down to whole cents and formats with exactly 2 places. */
export function toCents(units: bigint): string {
  const cents = units / CENT;
  const s = formatUnits(cents, 2);
  const [int, frac = ""] = s.split(".");
  return `${int}.${frac.padEnd(2, "0")}`;
}

export async function sellQuote(quoter: Quoter, asset: Asset, amount: string): Promise<SellQuote> {
  const amountIn = parseUnits(amount, asset.decimals);
  const out = await quoter.quoteSell(asset, amountIn);
  const min = (withSlippage(out, PRICE_PROTECTION_BPS) / CENT) * CENT;
  return {
    assetId: asset.id,
    source: quoter.source,
    amountIn: formatUnits(amountIn, asset.decimals),
    brlOut: toCents(out),
    minBrl: toCents(min),
    minBrlUnits: min.toString(),
  };
}
