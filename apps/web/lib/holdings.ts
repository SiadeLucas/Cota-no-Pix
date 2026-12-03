import { API_URL } from "./api";

export interface Holding {
  assetId: string;
  name: string;
  symbol: string;
  kind: "fund" | "dex";
  amount: string;
  valueBrl: string;
}

export interface HistoryItem {
  kind: "compra" | "venda";
  assetId: string;
  amount: string;
  brl: string;
  at: string;
}

export interface Holdings {
  totalBrl: string;
  holdings: Holding[];
  history: HistoryItem[];
}

/** Balances read on-chain by the api, or null when it is unreachable. */
export async function getHoldings(account: string): Promise<Holdings | null> {
  try {
    const res = await fetch(`${API_URL}/accounts/${account}/holdings`, { cache: "no-store" });
    return res.ok ? ((await res.json()) as Holdings) : null;
  } catch {
    return null;
  }
}
