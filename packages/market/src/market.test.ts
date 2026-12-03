import { describe, expect, it } from "vitest";
import {
  ASSETS,
  ReferenceQuoter,
  buyQuote,
  encodePath,
  formatUnits,
  getAsset,
  listAssets,
  parseUnits,
  searchAssets,
  withSlippage,
} from "./index";

const asset = (id: string) => {
  const a = getAsset(id);
  if (!a) throw new Error(id);
  return a;
};

describe("units", () => {
  it("parses and formats without floating point", () => {
    expect(parseUnits("510.00", 6)).toBe(510_000_000n);
    expect(parseUnits("0.00104632", 8)).toBe(104_632n);
    expect(formatUnits(104_632n, 8)).toBe("0.00104632");
    expect(formatUnits(510_000_000n, 6)).toBe("510");
  });

  it("rejects more decimals than the token has", () => {
    expect(() => parseUnits("1.123456789", 8)).toThrow();
    expect(() => parseUnits("-1", 6)).toThrow();
  });

  it("applies the 1% price protection rounding down", () => {
    expect(withSlippage(104_632n, 100)).toBe(103_585n);
  });
});

describe("catalog and search", () => {
  it("lists the fund first, then coins in alphabetical order", () => {
    expect(ASSETS.map((a) => a.name)).toEqual([
      "Cota Fundo Global",
      "Bitcoin",
      "BNB",
      "Dólar digital",
      "Ethereum",
    ]);
    expect(ASSETS.filter((a) => a.featured).map((a) => a.id)).toEqual(["cota-fundo-global"]);
  });

  it.each([
    ["bit", ["bitcoin"]],
    ["BTC", ["bitcoin"]],
    ["dolar", ["dolar-digital"]],
    ["Dólar", ["dolar-digital"]],
    ["fundo", ["cota-fundo-global"]],
    ["eth", ["ethereum"]],
    ["xyz", []],
  ])("searching %s finds %j", (query, ids) => {
    expect(searchAssets(query).map((a) => a.id)).toEqual(ids);
  });

  it("an empty search returns everything", () => {
    expect(searchAssets("  ")).toHaveLength(ASSETS.length);
  });
});

describe("ReferenceQuoter (same math as the seeded pools)", () => {
  const q = new ReferenceQuoter();

  it("R$ 510,00 buys ~0,00104632 Bitcoin (two 0,3% fees), matching the fork test", async () => {
    expect(await q.quoteBuy(asset("bitcoin"), 510_000_000n)).toBe(104_632n);
  });

  it("R$ 510,00 buys ~9,7745 fund shares at NAV US$ 10,20", async () => {
    expect(await q.quoteBuy(asset("cota-fundo-global"), 510_000_000n)).toBe(9_774_509n);
  });

  it("R$ 510,00 buys US$ 99,70 of dollar (one fee)", async () => {
    expect(await q.quoteBuy(asset("dolar-digital"), 510_000_000n)).toBe(99_700_000n);
  });

  it("selling Bitcoin back pays the fees again", async () => {
    const brl = await q.quoteSell(asset("bitcoin"), 104_632n);
    expect(Number(brl) / 1e6).toBeCloseTo(503.9, 0);
  });

  it("buyQuote returns display strings and the on-chain minimum", async () => {
    const quote = await buyQuote(q, asset("bitcoin"), "510.00");
    expect(quote).toEqual({
      assetId: "bitcoin",
      source: "reference",
      brlIn: "510",
      amountOut: "0.00104632",
      minOutUnits: "103585",
      priceBrl: "487422.58",
    });
  });

  it("lists every asset with a buy price", async () => {
    const listed = await listAssets(q);
    expect(listed.map((a) => [a.id, a.priceBrl])).toEqual([
      ["cota-fundo-global", "52.17"],
      ["bitcoin", "487422.07"],
      ["bnb", "3334.97"],
      ["dolar-digital", "5.11"],
      ["ethereum", "17444.51"],
    ]);
  });
});

describe("encodePath", () => {
  it("encodes token | fee | token as Uniswap V3 expects", () => {
    const a = "0x0000000000000000000000000000000000000001";
    const b = "0x0000000000000000000000000000000000000002";
    expect(encodePath([a, b])).toBe(`${a}000bb8${b.slice(2)}`);
  });
});

describe("sellQuote", () => {
  it("quotes selling Bitcoin with a whole-cent minimum for the sentence", async () => {
    const { sellQuote } = await import("./index");
    const q = await sellQuote(new ReferenceQuoter(), asset("bitcoin"), "0.00104632");
    expect(q.brlOut).toBe("503.90");
    expect(q.minBrl).toBe("498.86");
    expect(q.minBrlUnits).toBe("498860000");
  });

  it("formats whole amounts with two decimals", async () => {
    const { toCents } = await import("./index");
    expect(toCents(510_000_000n)).toBe("510.00");
    expect(toCents(5_009_999n)).toBe("5.00");
  });
});
