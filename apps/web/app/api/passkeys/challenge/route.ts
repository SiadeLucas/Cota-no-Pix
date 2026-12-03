import { relay } from "@/lib/account";
import { API_URL } from "@/lib/api";

/** POST /api/passkeys/challenge — one-time challenge to create a passkey or sign in with one. */
export async function POST(): Promise<Response> {
  return relay(await fetch(`${API_URL}/passkeys/challenge`, { method: "POST" }));
}
