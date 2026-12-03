/** Server-side access to the api service (apps/api). */
export const API_URL = process.env.API_URL ?? "http://localhost:4000";

export type OrderState =
  "CREATED" | "PAID" | "ISSUING" | "RECEIPT_READY" | "REJECTED" | "NEEDS_REVIEW";

export interface PublicOrder {
  id: string;
  assetId: string;
  assetName: string;
  brl: string;
  quotedOut: string;
  amountOut?: string;
  state: OrderState;
  pix: { copiaECola: string; bankUrl: string };
  txHash?: string;
  explorerUrl?: string;
  receiptCode: string;
  /** Pix id from the Central Bank's system (endToEndId), once paid. */
  endToEndId?: string;
  error?: string;
  timings: { startedAt: string; createdAt: string; paidAt?: string; issuedAt?: string };
}

/** Cookie with the account that receives the assets. */
export const ACCOUNT_COOKIE = "cota_conta";

/** Key in sessionStorage with the moment the person started the journey (home screen tap). */
export const JOURNEY_START_KEY = "cota_inicio";

/** Cookie set only in visitor mode (judges test without creating an account). */
export const VISITOR_COOKIE = "cota_visitante";
