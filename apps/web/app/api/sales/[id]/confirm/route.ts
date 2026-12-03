import { currentAccount, relay } from "@/lib/account";
import { API_URL } from "@/lib/api";

/** POST /api/sales/:id/confirm — the passkey's answer to the sale's challenge (Face ID). */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const account = await currentAccount();
  if (!account || !/^[0-9a-f-]{36}$/.test(id)) {
    return Response.json({ error: "not_found" }, { status: 404 });
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return relay(
    await fetch(`${API_URL}/sales/${id}/confirm`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, account }),
    }),
  );
}
