// End-to-end purchase against the running api + pix-sim and Base Sepolia:
// order -> Pix charge -> "pay" at the bank -> signed webhook -> settleBuy on-chain -> receipt.
// Usage: node scripts/e2e-buy.mjs [asset=bitcoin] [brl=510.00]
import { randomBytes } from "node:crypto";

const API = process.env.API_URL ?? "http://localhost:4000";
const [assetId = "bitcoin", brl = "510.00"] = process.argv.slice(2);
const account = `0x${randomBytes(20).toString("hex")}`;
const t0 = Date.now();
const secs = (ms) => (ms / 1000).toFixed(1).replace(".", ",");

const created = await fetch(`${API}/orders`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ assetId, brl, account, startedAt: new Date(t0).toISOString() }),
});
if (!created.ok) {
  console.error(`POST /orders -> ${created.status}`, await created.text());
  process.exit(1);
}
const order = await created.json();
console.log(
  `Pedido ${order.id}: ${order.assetName}, R$ ${order.brl}, cotação ≈ ${order.quotedOut}`,
);

const paid = await fetch(`${order.pix.bankUrl}/pagar`, { method: "POST" });
if (!paid.ok) {
  console.error(`Banco -> ${paid.status}`, await paid.text());
  process.exit(1);
}
console.log(`Pix pago em ${secs(Date.now() - t0)} s`);

let current = order;
while (["CREATED", "PAID", "ISSUING"].includes(current.state)) {
  if (Date.now() - t0 > 120_000) break;
  await new Promise((r) => setTimeout(r, 500));
  current = await (await fetch(`${API}/orders/${order.id}`)).json();
}

const total = Date.now() - t0;
console.log(`Estado: ${current.state}${current.error ? ` (${current.error})` : ""}`);
if (current.state === "RECEIPT_READY") {
  const { paidAt, issuedAt } = current.timings;
  console.log(`Recebido: ${current.amountOut} ${current.assetName} (cotado ${current.quotedOut})`);
  console.log(`Transação: ${current.explorerUrl}`);
  console.log(
    `Tempos: Pix ${secs(Date.parse(paidAt) - t0)} s · compra on-chain ${secs(
      Date.parse(issuedAt) - Date.parse(paidAt),
    )} s (bloco) · recibo em ${secs(total)} s`,
  );
}
process.exit(current.state === "RECEIPT_READY" ? 0 : 1);
