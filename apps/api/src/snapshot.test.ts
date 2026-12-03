import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { OrderStore } from "./orders";

describe("orders survive a restart", () => {
  it("reloads orders and the endToEndIds already processed", () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "cota-")), "orders.json");
    const first = new OrderStore(file);
    const order = first.create({
      txid: "a".repeat(32),
      assetId: "bitcoin",
      account: "0x1111111111111111111111111111111111111111",
      brl: "510.00",
      minOutUnits: "1",
      quotedOut: "0.001",
      pix: { copiaECola: "", bankUrl: "" },
      timings: { startedAt: "2026-12-01T00:00:00Z", createdAt: "2026-12-01T00:00:00Z" },
    });
    expect(first.markEndToEnd("E1")).toBe(true);
    first.update(order.id, { state: "RECEIPT_READY" });

    const second = new OrderStore(file);
    expect(second.get(order.id)?.state).toBe("RECEIPT_READY");
    expect(second.getByTxid("a".repeat(32))?.id).toBe(order.id);
    expect(second.markEndToEnd("E1")).toBe(false);
    expect(JSON.parse(readFileSync(file, "utf-8")).orders).toHaveLength(1);
  });
});
