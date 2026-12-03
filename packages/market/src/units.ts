/** Decimal strings <-> integer token units, without floating point. */

const DECIMAL = /^(\d+)(?:\.(\d+))?$/;

/** "510.00" with 6 decimals -> 510000000n. More decimals than the token supports are rejected. */
export function parseUnits(value: string, decimals: number): bigint {
  const match = DECIMAL.exec(value.trim());
  if (!match) throw new Error(`Invalid decimal string: "${value}"`);
  const int = match[1] ?? "0";
  const frac = match[2] ?? "";
  if (frac.length > decimals) {
    throw new Error(`"${value}" has more than ${decimals} decimal places`);
  }
  return BigInt(int + frac.padEnd(decimals, "0"));
}

/** 104632n with 8 decimals -> "0.00104632" (trailing zeros removed). */
export function formatUnits(units: bigint, decimals: number): string {
  if (units < 0n) throw new Error("Negative amounts are not supported");
  const s = units.toString().padStart(decimals + 1, "0");
  const int = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, "");
  return frac ? `${int}.${frac}` : int;
}

/** Applies a price protection of `bps` basis points (100 = 1%), rounding down. */
export function withSlippage(amount: bigint, bps: number): bigint {
  return (amount * BigInt(10_000 - bps)) / 10_000n;
}
