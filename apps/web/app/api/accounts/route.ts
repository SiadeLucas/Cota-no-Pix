import { relay, startSession } from "@/lib/account";
import { API_URL } from "@/lib/api";

/** POST /api/accounts — creates the account owned by the new passkey and signs the person in. */
export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await fetch(`${API_URL}/accounts`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) return relay(res);
  const { address } = (await res.json()) as { address: string };
  await startSession(address);
  return Response.json({ address }, { status: res.status });
}
