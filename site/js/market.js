/*
 * Regras de mercado e textos do simulador, portadas do repositório do Cota no Pix:
 * - packages/market/src/catalog.ts  (ativos e preços de referência fictícios)
 * - packages/market/src/quote.ts    (ReferenceQuoter: 0,3% de taxa por salto, proteção de preço de 1%)
 * - packages/intent-text/src/*.ts   (renderSell, renderRedeem e formatação pt-BR sem ponto flutuante)
 */
(function (global) {
  "use strict";

  const BRL_DECIMALS = 6;
  const USD_DECIMALS = 6;
  const REFERENCE_BRL_PER_USD = "5.10";
  const FEE_NUM = 997n;
  const FEE_DEN = 1000n;
  const PRICE_PROTECTION_BPS = 100n; // 1%
  const MIN_BRL = "10.00";
  const MAX_BRL = "50000.00"; // limite do simulador

  const ASSETS = [
    { id: "cota-fundo-global", name: "Cota Fundo Global", symbol: "COTA", kind: "fund", decimals: 6, token: "fund", route: ["BRLx", "USDx", "COTA"], referenceUsd: "10.20", description: "Fundo em dólar", color: "#8c5a3c" },
    { id: "bitcoin", name: "Bitcoin", symbol: "BTC", kind: "dex", decimals: 8, token: "btc", route: ["BRLx", "USDx", "BTC"], referenceUsd: "95000", description: "BTC", color: "#d9862b" },
    { id: "bnb", name: "BNB", symbol: "BNB", kind: "dex", decimals: 18, token: "bnb", route: ["BRLx", "USDx", "BNB"], referenceUsd: "650", description: "BNB", color: "#c9a227" },
    { id: "dolar-digital", name: "Dólar digital", symbol: "USD", kind: "dex", decimals: 6, token: "usd", route: ["BRLx", "USDx"], referenceUsd: "1", description: "USD", color: "#2f6b45" },
    { id: "ethereum", name: "Ethereum", symbol: "ETH", kind: "dex", decimals: 18, token: "eth", route: ["BRLx", "USDx", "ETH"], referenceUsd: "3400", description: "ETH", color: "#5b6b9c" },
  ];

  const getAsset = (id) => ASSETS.find((a) => a.id === id);

  // ---------- unidades (bigint) ----------
  function parseUnits(value, decimals) {
    const m = /^(\d+)(?:\.(\d+))?$/.exec(String(value));
    if (!m) throw new Error("Valor inválido: " + value);
    const frac = (m[2] || "").slice(0, decimals).padEnd(decimals, "0");
    return BigInt(m[1]) * 10n ** BigInt(decimals) + BigInt(frac || "0");
  }

  function formatUnits(value, decimals) {
    const neg = value < 0n;
    let v = neg ? -value : value;
    const base = 10n ** BigInt(decimals);
    const int = v / base;
    let frac = (v % base).toString().padStart(decimals, "0").replace(/0+$/, "");
    return (neg ? "-" : "") + int.toString() + (frac ? "." + frac : "");
  }

  const withSlippage = (amount) => (amount * (10000n - PRICE_PROTECTION_BPS)) / 10000n;

  // ---------- cotação (ReferenceQuoter) ----------
  const brlPerUsd = parseUnits(REFERENCE_BRL_PER_USD, BRL_DECIMALS);

  function quoteBuyUnits(asset, brlIn) {
    const usd = (brlIn * 10n ** BigInt(USD_DECIMALS) * FEE_NUM) / (brlPerUsd * FEE_DEN);
    if (asset.token === "usd") return { usd, out: usd };
    const price = parseUnits(asset.referenceUsd, USD_DECIMALS);
    if (asset.kind === "fund") return { usd, out: (usd * 10n ** 6n) / price };
    return { usd, out: (usd * 10n ** BigInt(asset.decimals) * FEE_NUM) / (price * FEE_DEN) };
  }

  function quoteSellUnits(asset, amountIn) {
    const price = parseUnits(asset.referenceUsd, USD_DECIMALS);
    let usd;
    if (asset.token === "usd") usd = amountIn;
    else if (asset.kind === "fund") usd = (amountIn * price) / 10n ** 6n;
    else usd = (amountIn * price * FEE_NUM) / (10n ** BigInt(asset.decimals) * FEE_DEN);
    return (usd * brlPerUsd * FEE_NUM) / (10n ** BigInt(USD_DECIMALS) * FEE_DEN);
  }

  /** Arredonda para baixo, em BRL com 2 casas, um valor em unidades de 6 casas. */
  const brlUnitsToMoney = (units) => formatUnits(units / 10n ** 4n, 2);

  function buyQuote(asset, brl) {
    const brlIn = parseUnits(brl, BRL_DECIMALS);
    const { usd, out } = quoteBuyUnits(asset, brlIn);
    const minOut = withSlippage(out);
    const hops = asset.route.length - 1;
    return {
      brlIn: formatUnits(brlIn, BRL_DECIMALS),
      usd: formatUnits(usd, USD_DECIMALS),
      amountOut: formatUnits(out, asset.decimals),
      amountOutUnits: out,
      minOut: formatUnits(minOut, asset.decimals),
      priceBrl: out === 0n ? "0" : brlUnitsToMoney((brlIn * 10n ** BigInt(asset.decimals)) / out),
      hops,
      feeHops: asset.kind === "fund" ? 1 : hops,
    };
  }

  function sellQuote(asset, amount) {
    const units = parseUnits(amount, asset.decimals);
    const brl = quoteSellUnits(asset, units);
    const minBrl = withSlippage(brl);
    return { amountUnits: units, brl: brlUnitsToMoney(brl), minBrl: brlUnitsToMoney(minBrl) };
  }

  // ---------- formatação pt-BR (intent-text/format.ts) ----------
  function splitDecimal(value) {
    const m = /^(\d+)(?:\.(\d+))?$/.exec(String(value));
    if (!m) throw new Error("Decimal inválido: " + value);
    return { int: m[1].replace(/^0+(?=\d)/, ""), frac: m[2] || "" };
  }
  const groupThousands = (int) => int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

  function formatMoney(value) {
    const { int, frac } = splitDecimal(value);
    if (frac.length > 2) throw new Error("Dinheiro com mais de 2 casas: " + value);
    return groupThousands(int) + "," + frac.padEnd(2, "0");
  }

  function formatShares(value) {
    const { int, frac } = splitDecimal(value);
    const trimmed = frac.slice(0, 6).replace(/0+$/, "");
    const number = trimmed ? groupThousands(int) + "," + trimmed : groupThousands(int);
    return number + (Number(int) < 2 ? " cota" : " cotas");
  }

  function formatAssetAmount(value) {
    const { int, frac } = splitDecimal(value);
    const trimmed = frac.replace(/0+$/, "");
    return trimmed ? groupThousands(int) + "," + trimmed : groupThousands(int);
  }

  /** Quantidade do jeito que o app mostra para cada tipo de ativo. */
  function formatHolding(asset, amount) {
    if (asset.kind === "fund") return formatShares(amount);
    return formatAssetAmount(amount) + " " + asset.symbol;
  }

  function formatDeadline(unixSeconds) {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(unixSeconds * 1000));
  }

  /** Frase de venda, idêntica a renderSell() do pacote intent-text. */
  function renderSell(p) {
    const what =
      p.kind === "fund"
        ? formatShares(p.amount) + " da " + p.assetName
        : formatAssetAmount(p.amount) + " " + p.assetName;
    return (
      "Você autoriza vender " + what + " por no mínimo R$ " + formatMoney(p.minBrl) + " " +
      "e receber via Pix na sua conta cadastrada. " +
      "Válido até " + p.deadlineHHmm + "."
    );
  }

  /** Normaliza o que a pessoa digita ("1.234,56", "510", "510,5") para "1234.56". */
  function normalizeBrlInput(raw) {
    let s = String(raw || "").trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
    if (!s) return null;
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
    const [i, f = ""] = s.split(".");
    return String(BigInt(i)) + "." + f.padEnd(2, "0");
  }

  function compareMoney(a, b) {
    const x = parseUnits(a, 2);
    const y = parseUnits(b, 2);
    return x < y ? -1 : x > y ? 1 : 0;
  }

  global.CPMarket = {
    ASSETS, getAsset, REFERENCE_BRL_PER_USD, MIN_BRL, MAX_BRL,
    buyQuote, sellQuote, parseUnits, formatUnits,
    formatMoney, formatShares, formatAssetAmount, formatHolding, formatDeadline,
    renderSell, normalizeBrlInput, compareMoney,
  };
  if (typeof module !== "undefined") module.exports = global.CPMarket;
})(typeof window !== "undefined" ? window : globalThis);
