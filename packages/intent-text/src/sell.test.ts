import { describe, expect, it } from "vitest";
import { formatAssetAmount, renderSell, textHash, verifySellText } from "./index";

const bitcoin = {
  amount: "0.00105",
  assetName: "Bitcoin",
  kind: "dex" as const,
  minBrl: "483.89",
  deadlineHHmm: "14:35",
};

describe("renderSell", () => {
  it("renders the sentence shown on screen C11", () => {
    expect(renderSell(bitcoin)).toBe(
      "Você autoriza vender 0,00105 Bitcoin por no mínimo R$ 483,89 e receber via Pix " +
        "na sua conta cadastrada. Válido até 14:35.",
    );
  });

  it("words fund shares as cotas", () => {
    expect(
      renderSell({ ...bitcoin, amount: "4", assetName: "Cota Fundo Global", kind: "fund" }),
    ).toContain("vender 4 cotas da Cota Fundo Global por no mínimo");
  });

  it("verifies the signed sentence and refuses any change", () => {
    const signed = textHash(renderSell(bitcoin));
    expect(verifySellText(bitcoin, signed)).toBe(true);
    expect(verifySellText({ ...bitcoin, minBrl: "483.88" }, signed)).toBe(false);
    expect(verifySellText({ ...bitcoin, assetName: "Ethereum" }, signed)).toBe(false);
  });

  it("formats coin amounts without rounding", () => {
    expect(formatAssetAmount("0.00104632")).toBe("0,00104632");
    expect(formatAssetAmount("1500.5")).toBe("1.500,5");
    expect(() => formatAssetAmount("1e-8")).toThrow();
  });
});

describe("formatDeadline", () => {
  it("formats the deadline in Brasília time", async () => {
    const { formatDeadline } = await import("./index");
    // 2026-12-01 17:35:00 UTC = 14:35 in Brasília (UTC-3)
    expect(formatDeadline(Date.UTC(2026, 11, 1, 17, 35) / 1000)).toBe("14:35");
  });
});
