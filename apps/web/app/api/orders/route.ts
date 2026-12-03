import { knownAccount, relay } from "@/lib/account";
import { API_URL } from "@/lib/api";

/** POST /api/orders — creates the purchase order (and its Pix charge) for the person's account. */
export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as {
    assetId?: string;
    brl?: string;
    startedAt?: string;
  };
  const account = await knownAccount();
  if (!account) return Response.json({ error: "not_signed_in" }, { status: 401 });
  return relay(
    await fetch(`${API_URL}/orders`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, account }),
    }),
  );
}
