import { endSession } from "@/lib/account";

/** GET /sair — leaves the session (and the visitor mode) and goes back to the home screen. */
export async function GET(request: Request): Promise<Response> {
  await endSession();
  return Response.redirect(new URL("/", request.url), 303);
}
