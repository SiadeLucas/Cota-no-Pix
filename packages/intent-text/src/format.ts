/**
 * Decimal formatting for pt-BR without floating point: values come in as
 * decimal strings ("199.92") and are formatted digit by digit.
 */

const DECIMAL = /^(\d+)(?:\.(\d+))?$/;

function splitDecimal(value: string): { int: string; frac: string } {
  const match = DECIMAL.exec(value);
  if (!match) {
    throw new Error(`Invalid decimal string: "${value}"`);
  }
  const int = (match[1] ?? "0").replace(/^0+(?=\d)/, "");
  return { int, frac: match[2] ?? "" };
}

function groupThousands(int: string): string {
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Money with exactly 2 decimal places. More than 2 places is rejected, never rounded. */
export function formatMoney(value: string): string {
  const { int, frac } = splitDecimal(value);
  if (frac.length > 2) {
    throw new Error(`Money must have at most 2 decimal places: "${value}"`);
  }
  return `${groupThousands(int)},${frac.padEnd(2, "0")}`;
}

/** Share quantity with up to 6 decimal places; trailing zeros are dropped. */
export function formatShares(value: string): string {
  const { int, frac } = splitDecimal(value);
  if (frac.length > 6) {
    throw new Error(`Shares must have at most 6 decimal places: "${value}"`);
  }
  const trimmed = frac.replace(/0+$/, "");
  const number = trimmed ? `${groupThousands(int)},${trimmed}` : groupThousands(int);
  const singular = Number(int) < 2;
  return `${number} ${singular ? "cota" : "cotas"}`;
}

/** Coin quantity with up to 18 decimal places ("0.00104632" -> "0,00104632"); never rounds. */
export function formatAssetAmount(value: string): string {
  const { int, frac } = splitDecimal(value);
  if (frac.length > 18) {
    throw new Error(`Amounts must have at most 18 decimal places: "${value}"`);
  }
  const trimmed = frac.replace(/0+$/, "");
  return trimmed ? `${groupThousands(int)},${trimmed}` : groupThousands(int);
}
