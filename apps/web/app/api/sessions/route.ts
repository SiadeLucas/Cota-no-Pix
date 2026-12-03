import { relay, startSession } from "@/lib/account";
import { API_URL } from "@/lib/api";

/** POST /api/sessions — signs in with the passkey (the api checks the signed challenge). */
export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await fetch(`${API_URL}/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) return relay(res);
  const { address } = (await res.json()) as { address: string };
  await startSession(address);
  return Response.json({ address });
}
