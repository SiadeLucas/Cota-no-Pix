import { describe, expect, it } from "vitest";
import {
  formatMoney,
  formatPrice,
  formatQuantity,
  interpolate,
  parseBrlInput,
} from "../lib/format";

describe("format", () => {
  it("formats prices like the design (no cents above R$ 1.000)", () => {
    expect(formatPrice("487422.07")).toBe("487.422");
    expect(formatPrice("52.17")).toBe("52,17");
    expect(formatPrice("5.1")).toBe("5,10");
  });

  it("formats money with cents", () => {
    expect(formatMoney("510")).toBe("510,00");
    expect(formatMoney("1234.5")).toBe("1.234,50");
  });

  it("truncates quantities, never rounding up", () => {
    expect(formatQuantity("0.00104632")).toBe("0,00104632");
    expect(formatQuantity("0.000000019")).toBe("0,00000001");
    expect(formatQuantity("99.7")).toBe("99,7");
  });

  it.each([
    ["510,00", "510.00"],
    ["R$ 1.234,56", "1234.56"],
    ["1234", "1234"],
    ["12,345", null],
    ["abc", null],
    ["", null],
  ])("parses typed amount %s", (input, expected) => {
    expect(parseBrlInput(input)).toBe(expected);
  });

  it("interpolates placeholders", () => {
    expect(interpolate("Você recebe ≈ {q} {a}.", { q: "0,001", a: "Bitcoin" })).toBe(
      "Você recebe ≈ 0,001 Bitcoin.",
    );
  });
});

describe("parseQuantityInput", () => {
  it.each([
    ["0,00104464", 8, "0.00104464"],
    ["1.500,5", 18, "1500.5"],
    ["0,123456789", 8, null],
    ["abc", 8, null],
  ])("parses %s (%i decimals)", async (input, decimals, expected) => {
    const { parseQuantityInput } = await import("../lib/format");
    expect(parseQuantityInput(input, decimals)).toBe(expected);
  });
});
