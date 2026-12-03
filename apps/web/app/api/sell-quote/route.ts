import { API_URL } from "@/lib/api";

/** GET /api/sell-quote?asset=bitcoin&amount=0.001 — forwarded to the api (live pools). */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const query = new URLSearchParams({
    asset: url.searchParams.get("asset") ?? "",
    amount: url.searchParams.get("amount") ?? "",
  });
  try {
    const res = await fetch(`${API_URL}/sell-quote?${query}`, { cache: "no-store" });
    return new Response(await res.text(), {
      status: res.status,
      headers: { "content-type": "application/json" },
    });
  } catch {
    return Response.json({ error: "quotes_unavailable" }, { status: 503 });
  }
}
