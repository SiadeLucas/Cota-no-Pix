import { cookies } from "next/headers";
import { ACCOUNT_COOKIE, API_URL, VISITOR_COOKIE } from "./api";

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/** The address in the session cookie, if any (not checked with the api). */
export async function currentAccount(): Promise<string | undefined> {
  const value = (await cookies()).get(ACCOUNT_COOKIE)?.value;
  return value && ADDRESS.test(value) ? value : undefined;
}

/**
 * The signed-in account: the cookie points to a passkey account the api knows. The cookie only
 * opens screens; moving money always needs the passkey itself (Face ID on each sale).
 */
export async function knownAccount(): Promise<string | undefined> {
  const account = await currentAccount();
  if (!account) return undefined;
  try {
    const res = await fetch(`${API_URL}/accounts/${account}`, { cache: "no-store" });
    return res.ok ? account : undefined;
  } catch {
    return undefined;
  }
}

/** Visitor mode (judges): set only when the session started with "Testar sem criar conta". */
export async function isVisitor(): Promise<boolean> {
  return (await cookies()).get(VISITOR_COOKIE)?.value === "1";
}

/**
 * Remembers the account after the passkey created it or signed in with it (or after the visitor
 * mode created a test account). Only callable from route handlers or server actions.
 */
export async function startSession(
  address: string,
  options: { visitor?: boolean } = {},
): Promise<void> {
  const jar = await cookies();
  const cookie = { httpOnly: true, sameSite: "lax" as const, path: "/" };
  jar.set(ACCOUNT_COOKIE, address, { ...cookie, maxAge: 60 * 60 * 24 * 30 });
  if (options.visitor) jar.set(VISITOR_COOKIE, "1", { ...cookie, maxAge: 60 * 60 * 24 });
  else jar.delete(VISITOR_COOKIE);
}

/** Forgets the session (account and visitor mode). Route handlers only. */
export async function endSession(): Promise<void> {
  const jar = await cookies();
  jar.delete(ACCOUNT_COOKIE);
  jar.delete(VISITOR_COOKIE);
}

/** Forwards the api's answer as is. */
export async function relay(res: Response): Promise<Response> {
  return new Response(await res.text(), {
    status: res.status,
    headers: { "content-type": "application/json" },
  });
}
