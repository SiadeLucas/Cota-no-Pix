import { knownAccount, relay } from "@/lib/account";
import { API_URL } from "@/lib/api";

/**
 * POST /api/sales — builds a sale for the person's account (the api checks the sentence hash)
 * and returns the challenge their passkey must sign.
 */
export async function POST(request: Request): Promise<Response> {
  const account = await knownAccount();
  if (!account) return Response.json({ error: "not_signed_in" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return relay(
    await fetch(`${API_URL}/sales`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, account }),
    }),
  );
}
