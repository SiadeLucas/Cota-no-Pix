import { endSession } from "@/lib/account";

/**
 * GET /sair — leaves the session (and the visitor mode) and goes back to the home screen.
 * The redirect is relative: behind a proxy (Railway), request.url carries the internal
 * address (0.0.0.0:<port>), not the public one.
 */
export async function GET(): Promise<Response> {
  await endSession();
  return new Response(null, { status: 303, headers: { Location: "/" } });
}
