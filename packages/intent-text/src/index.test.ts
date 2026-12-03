import { keccak256, stringToBytes } from "viem";
import { describe, expect, it } from "vitest";
import { formatMoney, formatShares, renderRedeem, textHash, verifyRedeemText } from "./index";

const example = {
  shares: "4",
  navUsd: "10.20",
  navDate: "01/12/2026",
  payoutBrl: "199.92",
  deadlineHHmm: "14:35",
};

describe("renderRedeem", () => {
  it("renders the documented example exactly", () => {
    expect(renderRedeem(example)).toBe(
      "Você autoriza resgatar 4 cotas pelo valor do dia (US$ 10,20 cada, de 01/12/2026) " +
        "e receber R$ 199,92 via Pix na sua conta cadastrada. Válido até 14:35.",
    );
  });

  it("is deterministic for equivalent decimal inputs", () => {
    expect(renderRedeem({ ...example, shares: "4.000000" })).toBe(renderRedeem(example));
  });

  it("rejects malformed date and time", () => {
    expect(() => renderRedeem({ ...example, navDate: "2026-12-01" })).toThrow();
    expect(() => renderRedeem({ ...example, deadlineHHmm: "25:00" })).toThrow();
  });
});

describe("formatting", () => {
  it.each([
    ["199.92", "199,92"],
    ["1000", "1.000,00"],
    ["1234567.5", "1.234.567,50"],
    ["0.1", "0,10"],
  ])("formatMoney(%s) = %s", (input, expected) => {
    expect(formatMoney(input)).toBe(expected);
  });

  it("never rounds money", () => {
    expect(() => formatMoney("10.005")).toThrow();
    expect(() => formatMoney("1e3")).toThrow();
    expect(() => formatMoney("-5")).toThrow();
  });

  it.each([
    ["1", "1 cota"],
    ["1.5", "1,5 cota"],
    ["10.000000", "10 cotas"],
    ["1.960784", "1,960784 cota"],
    ["2000", "2.000 cotas"],
  ])("formatShares(%s) = %s", (input, expected) => {
    expect(formatShares(input)).toBe(expected);
  });

  it("rejects more than 6 share decimals", () => {
    expect(() => formatShares("1.0000001")).toThrow();
  });
});

describe("textHash / verifyRedeemText (rule V6)", () => {
  const text = renderRedeem(example);

  it("hashes the NFC-normalized UTF-8 bytes", () => {
    expect(textHash(text)).toBe(keccak256(stringToBytes(text.normalize("NFC"))));
  });

  it("gives the same hash for NFD and NFC input", () => {
    expect(textHash(text.normalize("NFD"))).toBe(textHash(text));
  });

  it("accepts the sentence that was signed", () => {
    expect(verifyRedeemText(example, textHash(text))).toBe(true);
  });

  it("refuses when any parameter differs from what was signed", () => {
    const signed = textHash(text);
    expect(verifyRedeemText({ ...example, payoutBrl: "199.93" }, signed)).toBe(false);
    expect(verifyRedeemText({ ...example, shares: "5" }, signed)).toBe(false);
    expect(verifyRedeemText({ ...example, navUsd: "10.21" }, signed)).toBe(false);
  });
});
