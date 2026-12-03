import { relay, startSession } from "@/lib/account";
import { API_URL } from "@/lib/api";

/**
 * POST /api/visitor — visitor mode for the judges (edital 9.2-A(d)): a fresh test-network
 * account confirmed by the api, so the journey runs without creating an account or biometrics.
 */
export async function POST(): Promise<Response> {
  const res = await fetch(`${API_URL}/visitor/accounts`, { method: "POST" });
  if (!res.ok) return relay(res);
  const { address } = (await res.json()) as { address: string };
  await startSession(address, { visitor: true });
  return Response.json({ address, visitor: true }, { status: 201 });
}
