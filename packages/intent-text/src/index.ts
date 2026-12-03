import { keccak256, stringToBytes, type Hex } from "viem";
import { formatAssetAmount, formatMoney, formatShares } from "./format";

export { formatAssetAmount, formatMoney, formatShares } from "./format";

/**
 * Version of the sentence templates. It goes on-chain together with the
 * operation so that a future template change never breaks replaying old events.
 */
export const TEMPLATE_VERSION = 1;

export interface RedeemTextParams {
  /** Decimal string, up to 6 places ("4" or "4.000000"). */
  shares: string;
  /** NAV per share in USD, decimal string with up to 2 places ("10.20"). */
  navUsd: string;
  /** Date of the NAV, "DD/MM/YYYY". */
  navDate: string;
  /** Amount paid out in BRL, decimal string with up to 2 places ("199.92"). */
  payoutBrl: string;
  /** Deadline shown to the person, "HH:mm". */
  deadlineHHmm: string;
}

const DATE = /^\d{2}\/\d{2}\/\d{4}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * The ONLY function that turns a redemption into the Portuguese sentence the
 * person reads before confirming. The app and the verifier both call it, which
 * is what makes "what you read is what you sign" checkable.
 */
export function renderRedeem(p: RedeemTextParams): string {
  if (!DATE.test(p.navDate)) {
    throw new Error(`navDate must be DD/MM/YYYY: "${p.navDate}"`);
  }
  if (!TIME.test(p.deadlineHHmm)) {
    throw new Error(`deadlineHHmm must be HH:mm: "${p.deadlineHHmm}"`);
  }
  return (
    `Você autoriza resgatar ${formatShares(p.shares)} pelo valor do dia ` +
    `(US$ ${formatMoney(p.navUsd)} cada, de ${p.navDate}) e receber ` +
    `R$ ${formatMoney(p.payoutBrl)} via Pix na sua conta cadastrada. ` +
    `Válido até ${p.deadlineHHmm}.`
  );
}

export interface SellTextParams {
  /** Quantity sold, decimal string ("0.00104632"). */
  amount: string;
  /** Asset name as shown in the app ("Bitcoin", "Dólar digital"). */
  assetName: string;
  /** Fund shares are worded as "cotas"; coins as "<amount> <name>". */
  kind: "fund" | "dex";
  /** Minimum paid out in BRL (price protection), decimal string with up to 2 places. */
  minBrl: string;
  /** Deadline shown to the person, "HH:mm". */
  deadlineHHmm: string;
}

/**
 * Sentence for selling any asset through the OffRampRouter (crypto-integrated app).
 * Same contract as renderRedeem: its keccak256 goes into `sell(..., textHash, ...)`.
 */
export function renderSell(p: SellTextParams): string {
  if (!TIME.test(p.deadlineHHmm)) {
    throw new Error(`deadlineHHmm must be HH:mm: "${p.deadlineHHmm}"`);
  }
  const what =
    p.kind === "fund"
      ? `${formatShares(p.amount)} da ${p.assetName}`
      : `${formatAssetAmount(p.amount)} ${p.assetName}`;
  return (
    `Você autoriza vender ${what} por no mínimo R$ ${formatMoney(p.minBrl)} ` +
    `e receber via Pix na sua conta cadastrada. ` +
    `Válido até ${p.deadlineHHmm}.`
  );
}

/** Verifier rule V6 for sales. */
export function verifySellText(params: SellTextParams, signedHash: Hex): boolean {
  return textHash(renderSell(params)).toLowerCase() === signedHash.toLowerCase();
}

/** keccak256 of the NFC-normalized UTF-8 bytes of the sentence. */
export function textHash(text: string): Hex {
  return keccak256(stringToBytes(text.normalize("NFC")));
}

/**
 * Verifier rule V6: re-render the sentence from the on-chain parameters and
 * compare with the hash that was signed.
 */
export function verifyRedeemText(params: RedeemTextParams, signedHash: Hex): boolean {
  return textHash(renderRedeem(params)).toLowerCase() === signedHash.toLowerCase();
}

/**
 * "HH:mm" in Brasília time for a unix deadline. The app and the api both use it, so the
 * sentence rendered on screen and the one re-rendered by the api are byte-for-byte equal.
 */
export function formatDeadline(unixSeconds: number): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(unixSeconds * 1000));
}
