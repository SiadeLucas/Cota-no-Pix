/**
 * Assets the app offers. The fund share is featured; coins are listed in alphabetical order,
 * without "recommended" labels (the app explains and executes, it does not recommend).
 * Spec: docs-site "Desafio 08 · 7. Mercado Cripto & DEX", section 2.
 */

/** Keys of the deployed contracts (packages/contracts/deployments/base-sepolia.json). */
export type TokenKey = "brl" | "usd" | "btc" | "eth" | "bnb" | "fund";

export type AssetKind = "fund" | "dex";

export interface Asset {
  id: string;
  name: string;
  /** Ticker shown as secondary text. */
  symbol: string;
  kind: AssetKind;
  featured: boolean;
  decimals: number;
  /** Contract that holds the asset. */
  token: TokenKey;
  /** Buy route from BRLx (fund: up to USDx, then subscription at NAV). */
  route: TokenKey[];
  /** Fictitious reference price in USD (pool seeding and reference quotes). */
  referenceUsd: string;
  /** Extra words people may type in the search. */
  aliases: string[];
  /** Short description for the list ("Fundo em dólar"). */
  description: string;
}

export const BRL_DECIMALS = 6;
export const USD_DECIMALS = 6;
/** Buy-side reference FX: R$ 5,10 per US$ 1 (the BRLx/USDx pool price). */
export const REFERENCE_BRL_PER_USD = "5.10";
/** Uniswap V3 fee tier used by every pool (0,3%). */
export const POOL_FEE = 3000;

export const ASSETS: readonly Asset[] = [
  {
    id: "cota-fundo-global",
    name: "Cota Fundo Global",
    symbol: "COTA",
    kind: "fund",
    featured: true,
    decimals: 6,
    token: "fund",
    route: ["brl", "usd"],
    referenceUsd: "10.20",
    aliases: ["cota", "fundo", "fundo global", "investimento"],
    description: "Fundo em dólar",
  },
  {
    id: "bitcoin",
    name: "Bitcoin",
    symbol: "BTC",
    kind: "dex",
    featured: false,
    decimals: 8,
    token: "btc",
    route: ["brl", "usd", "btc"],
    referenceUsd: "95000",
    aliases: ["btc", "bitcoin"],
    description: "BTC",
  },
  {
    id: "bnb",
    name: "BNB",
    symbol: "BNB",
    kind: "dex",
    featured: false,
    decimals: 18,
    token: "bnb",
    route: ["brl", "usd", "bnb"],
    referenceUsd: "650",
    aliases: ["bnb", "binance"],
    description: "BNB",
  },
  {
    id: "dolar-digital",
    name: "Dólar digital",
    symbol: "USD",
    kind: "dex",
    featured: false,
    decimals: 6,
    token: "usd",
    route: ["brl", "usd"],
    referenceUsd: "1",
    aliases: ["dolar", "usd", "dólar", "usdt", "usdc", "stablecoin"],
    description: "USD",
  },
  {
    id: "ethereum",
    name: "Ethereum",
    symbol: "ETH",
    kind: "dex",
    featured: false,
    decimals: 18,
    token: "eth",
    route: ["brl", "usd", "eth"],
    referenceUsd: "3400",
    aliases: ["eth", "ether", "ethereum"],
    description: "ETH",
  },
];

export function getAsset(id: string): Asset | undefined {
  return ASSETS.find((a) => a.id === id);
}
