import { API_URL } from "@/lib/api";

/**
 * GET /api/quote?asset=bitcoin&brl=510.00 — forwarded to the api, which quotes the live
 * Uniswap V3 pools (the same quote that fixes the order's price protection).
 */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const query = new URLSearchParams({
    asset: url.searchParams.get("asset") ?? "",
    brl: url.searchParams.get("brl") ?? "",
  });
  try {
    const res = await fetch(`${API_URL}/quote?${query}`, { cache: "no-store" });
    return new Response(await res.text(), {
      status: res.status,
      headers: { "content-type": "application/json" },
    });
  } catch {
    return Response.json({ error: "quotes_unavailable" }, { status: 503 });
  }
}
