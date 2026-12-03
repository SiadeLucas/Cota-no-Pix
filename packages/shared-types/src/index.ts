/**
 * Shared data contracts of Cota no Pix.
 * Spec: docs-site "Desafio 08 · Arquitetura & Contrato de Dados", section 4.
 */

/** Monetary values are always decimal strings, never floats. */
export type Decimal = string;

export type Hex = `0x${string}`;

export type OrderState =
  | "CREATED" // charge created on the simulated PSP
  | "PAID" // valid webhook received (once)
  | "ISSUING" // issuance sent to the network
  | "ISSUED" // CotaIssued event confirmed
  | "RECEIPT_READY" // receipt generated
  | "EXPIRED" // charge expired without payment
  | "REJECTED" // amount mismatch / invalid signature
  | "NEEDS_REVIEW"; // reconciliation inconclusive -> a person from the team

export interface JourneyTimings {
  /** Tap on "Começar" (ISO, server clock). */
  startedAt: string;
  authenticatedAt?: string;
  chargeCreatedAt?: string;
  /** Webhook reception. */
  paidAt?: string;
  /** Block timestamp of the issuance. */
  issuedBlockTime?: string;
  /** End of the stopwatch. */
  receiptShownAt?: string;
}

export interface PurchaseOrder {
  id: string;
  userId: string;
  accountAddress: Hex;
  /** 26-35 chars, BACEN pattern, DEMO prefix. */
  txid: string;
  amountBrl: Decimal;
  fxBrlPerUsd: Decimal;
  navUsd: Decimal;
  shares: Decimal;
  /** keccak256(txid) */
  issuanceId: Hex;
  state: OrderState;
  chainTxHash?: Hex;
  timings: JourneyTimings;
}

/** Webhook payload inspired by the BACEN Pix API. */
export interface PixWebhookPayload {
  pix: Array<{
    endToEndId: string;
    txid: string;
    valor: Decimal;
    horario: string;
    infoPagador?: string;
  }>;
}

export interface ReceiptStep {
  label: string;
  seconds: number;
}

export interface Receipt {
  orderId: string;
  paidBrl: Decimal;
  sharesReceived: Decimal;
  navUsd: Decimal;
  fxBrlPerUsd: Decimal;
  network: "Base Sepolia (rede de teste)";
  explorerUrl: string;
  proofUrl: string;
  totalSeconds: number;
  steps: ReceiptStep[];
}

export interface RedeemIntent {
  account: Hex;
  shares: Decimal;
  navId: number;
  navUsd: Decimal;
  fxBrlPerUsd: Decimal;
  payoutBrl: Decimal;
  /** Hash of the registered DEMO Pix key alias. */
  payoutRef: Hex;
  deadline: number;
  /** Portuguese sentence shown before confirmation. */
  text: string;
  /** keccak256(utf8(NFC(text))) */
  textHash: Hex;
}

export interface AuditEntry {
  seq: number;
  at: string;
  actor: "api" | "issuer" | "verifier" | "operator";
  action: string;
  ref: string;
  payloadHash: string;
  prevHash: string;
  hash: string;
}
