import { randomBytes, randomUUID } from "node:crypto";
import { JsonSnapshot } from "./snapshot";

export type OrderState =
  | "CREATED" // Pix charge created, waiting for payment
  | "PAID" // valid webhook received (once)
  | "ISSUING" // settleBuy sent to the network
  | "RECEIPT_READY" // asset delivered, receipt available
  | "REJECTED" // amount mismatch or price moved beyond the protection: refunded
  | "NEEDS_REVIEW"; // could not settle after retries: a person from the team checks it

export interface Order {
  id: string;
  /** Pix charge id (BACEN: 26-35 alphanumeric). Also the source of the on-chain issuanceId. */
  txid: string;
  assetId: string;
  account: `0x${string}`;
  /** Amount paid by Pix, "510.00". */
  brl: string;
  /** Minimum asset units accepted on-chain (1% price protection over the quote). */
  minOutUnits: string;
  /** Quoted amount, decimal string, shown before paying. */
  quotedOut: string;
  state: OrderState;
  pix: { copiaECola: string; bankUrl: string };
  endToEndId?: string;
  /**
   * Pix received for this charge when the order was no longer waiting for one (a second
   * payment, or one after a refund): the money must go back, so the team reviews it.
   */
  reviewPix?: string[];
  amountOut?: string;
  txHash?: `0x${string}`;
  error?: string;
  timings: {
    startedAt: string;
    createdAt: string;
    paidAt?: string;
    issuedAt?: string;
  };
}

export function newTxid(): string {
  // 32 alphanumeric characters, inside the BACEN 26-35 range.
  return randomBytes(16).toString("hex");
}

interface OrderFile {
  orders: Order[];
  endToEndIds: string[];
}

/**
 * Order store with the idempotency rules of the docs (one order per txid, each endToEndId
 * processed once), kept in a JSON file when one is given so it survives restarts. The on-chain
 * issuanceId is the second, durable layer.
 */
export class OrderStore {
  private readonly byId = new Map<string, Order>();
  private readonly byTxid = new Map<string, string>();
  private readonly seenEndToEnd = new Set<string>();
  private readonly snapshot: JsonSnapshot<OrderFile>;

  /** @param file JSON file with the orders, or undefined to keep them in memory. */
  constructor(file?: string) {
    this.snapshot = new JsonSnapshot(file);
    const saved = this.snapshot.load();
    for (const order of saved?.orders ?? []) {
      this.byId.set(order.id, order);
      this.byTxid.set(order.txid, order.id);
    }
    for (const id of saved?.endToEndIds ?? []) this.seenEndToEnd.add(id);
  }

  create(data: Omit<Order, "id" | "state">): Order {
    if (this.byTxid.has(data.txid)) throw new Error(`txid already used: ${data.txid}`);
    const order: Order = { ...data, id: randomUUID(), state: "CREATED" };
    this.byId.set(order.id, order);
    this.byTxid.set(order.txid, order.id);
    this.persist();
    return order;
  }

  get(id: string): Order | undefined {
    return this.byId.get(id);
  }

  all(): Order[] {
    return [...this.byId.values()];
  }

  byAccount(account: string): Order[] {
    const a = account.toLowerCase();
    return [...this.byId.values()].filter((o) => o.account.toLowerCase() === a);
  }

  getByTxid(txid: string): Order | undefined {
    const id = this.byTxid.get(txid);
    return id ? this.byId.get(id) : undefined;
  }

  /** Returns false when this endToEndId was already processed (duplicate webhook). */
  markEndToEnd(endToEndId: string): boolean {
    if (this.seenEndToEnd.has(endToEndId)) return false;
    this.seenEndToEnd.add(endToEndId);
    this.persist();
    return true;
  }

  update(id: string, patch: Partial<Order>): Order {
    const order = this.byId.get(id);
    if (!order) throw new Error(`unknown order ${id}`);
    Object.assign(order, patch, { timings: { ...order.timings, ...patch.timings } });
    this.persist();
    return order;
  }

  private persist(): void {
    this.snapshot.save({ orders: [...this.byId.values()], endToEndIds: [...this.seenEndToEnd] });
  }
}
