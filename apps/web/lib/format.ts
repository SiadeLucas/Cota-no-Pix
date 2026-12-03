/** pt-BR display helpers for decimal strings (no floating point). */

const DECIMAL = /^(\d+)(?:\.(\d+))?$/;

function split(value: string): { int: string; frac: string } {
  const match = DECIMAL.exec(value);
  if (!match) throw new Error(`Invalid decimal string: "${value}"`);
  return { int: (match[1] ?? "0").replace(/^0+(?=\d)/, ""), frac: match[2] ?? "" };
}

function group(int: string): string {
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** "487422.07" -> "487.422" (large prices without cents); "52.17" -> "52,17". */
export function formatPrice(value: string): string {
  const { int, frac } = split(value);
  if (int.length >= 4) return group(int);
  return `${group(int)},${frac.padEnd(2, "0").slice(0, 2)}`;
}

/** "510" -> "510,00"; "1234.5" -> "1.234,50". */
export function formatMoney(value: string): string {
  const { int, frac } = split(value);
  return `${group(int)},${frac.padEnd(2, "0").slice(0, 2)}`;
}

/** Coin quantity, truncated (never rounded up) to `maxDecimals`: "0.00104632" -> "0,00104632". */
export function formatQuantity(value: string, maxDecimals = 8): string {
  const { int, frac } = split(value);
  const cut = frac.slice(0, maxDecimals).replace(/0+$/, "");
  return cut ? `${group(int)},${cut}` : group(int);
}

/** "R$ 1.234,56" / "1234,56" / "1234" typed by the person -> "1234.56", or null if invalid. */
export function parseBrlInput(text: string): string | null {
  const cleaned = text
    .replace(/R\$\s?/i, "")
    .replace(/\s/g, "")
    .replace(/\./g, "")
    .replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(cleaned) ? cleaned : null;
}

/** Replaces {name} placeholders in a message. */
export function interpolate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? `{${key}}`));
}

/** Quantity typed by the person ("0,00104" / "1.500,5") -> "0.00104", or null if invalid. */
export function parseQuantityInput(text: string, decimals: number): string | null {
  const cleaned = text.replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
  const match = /^(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match || (match[2] ?? "").length > decimals) return null;
  return cleaned;
}
