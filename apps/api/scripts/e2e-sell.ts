// End-to-end buy and sell against the running api + pix-sim and Base Sepolia, with a
// software passkey standing in for the phone's Face ID (same WebAuthn data, P-256).
// Usage (from cota-no-pix): pnpm --filter @cota/api exec tsx scripts/e2e-sell.ts [asset] [brl] [parts: 1|2]
import { formatDeadline, renderSell, textHash } from "@cota/intent-text";
import { formatUnits, getAsset, parseUnits } from "@cota/market";
import { hexToBytes, type Hex } from "viem";
import { SoftPasskey } from "../src/soft-passkey";

const API = process.env.API_URL ?? "http://localhost:4000";
const [assetId = "bitcoin", brl = "510.00", parts = "1"] = process.argv.slice(2);
const asset = getAsset(assetId);
if (!asset) throw new Error(`unknown asset ${assetId}`);

const secs = (ms: number) => (ms / 1000).toFixed(1).replace(".", ",");
async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`${res.url} -> ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}
const post = (path: string, body?: unknown) =>
  fetch(`${API}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
async function poll<T extends { state: string }>(path: string, done: string[]): Promise<T> {
  for (;;) {
    const value = await json<T>(await fetch(`${API}${path}`));
    if (done.includes(value.state)) return value;
    await new Promise((r) => setTimeout(r, 500));
  }
}

const passkey = new SoftPasskey(process.env.WEB_BASE_URL ?? "http://localhost:3000");
const { challenge } = await json<{ challenge: string }>(await post("/passkeys/challenge"));
const { address } = await json<{ address: string }>(
  await post("/accounts", passkey.registration(challenge)),
);
console.log(`Conta (smart account da passkey): ${address}`);

// Buy
const order = await json<{ id: string; pix: { bankUrl: string } }>(
  await post("/orders", { assetId, brl, account: address }),
);
await json(await fetch(`${order.pix.bankUrl}/pagar`, { method: "POST" }));
const bought = await poll<{ state: string; amountOut?: string }>(`/orders/${order.id}`, [
  "RECEIPT_READY",
  "REJECTED",
  "NEEDS_REVIEW",
]);
console.log(`Compra: ${bought.state}, ${bought.amountOut} ${asset.name}`);
if (bought.state !== "RECEIPT_READY" || !bought.amountOut) process.exit(1);

// Sell what was bought: in one go, or in two parts ("2") so the second sale runs on the
// already deployed account (the first one also deploys it).
async function sell(amount: string): Promise<boolean> {
  const t0 = Date.now();
  const quote = await json<{ brlOut: string; minBrl: string }>(
    await fetch(`${API}/sell-quote?asset=${assetId}&amount=${amount}`),
  );
  const deadline = Math.floor(Date.now() / 1000) + 600;
  const text = renderSell({
    amount,
    assetName: asset!.name,
    kind: asset!.kind,
    minBrl: quote.minBrl,
    deadlineHHmm: formatDeadline(deadline),
  });
  console.log(`Frase: ${text}`);
  const sale = await json<{ id: string; challenge: Hex }>(
    await post("/sales", {
      account: address,
      assetId,
      amount,
      minBrl: quote.minBrl,
      deadline,
      textHash: textHash(text),
    }),
  );
  const t1 = Date.now();
  await json(
    await post(`/sales/${sale.id}/confirm`, {
      account: address,
      ...passkey.assert(hexToBytes(sale.challenge)),
    }),
  );
  const sold = await poll<{
    state: string;
    brlOut?: string;
    explorerUrl?: string;
    payoutEndToEndId?: string;
    error?: string;
  }>(`/sales/${sale.id}`, ["PAID_OUT", "FAILED"]);
  console.log(`Venda: ${sold.state}${sold.error ? ` (${sold.error})` : ""}`);
  console.log(
    `Recebe: R$ ${sold.brlOut} (mínimo R$ ${quote.minBrl}) · Pix ${sold.payoutEndToEndId}`,
  );
  console.log(`Transação: ${sold.explorerUrl}`);
  console.log(
    `Da revisão ao Pix: ${secs(Date.now() - t0)} s · da confirmação ao Pix: ${secs(Date.now() - t1)} s`,
  );
  return sold.state === "PAID_OUT";
}

const units = parseUnits(bought.amountOut, asset.decimals);
const amounts =
  parts === "2"
    ? [units / 2n, units - units / 2n].map((u) => formatUnits(u, asset.decimals))
    : [bought.amountOut];
let ok = true;
for (const amount of amounts) ok = (await sell(amount)) && ok;
process.exit(ok ? 0 : 1);
