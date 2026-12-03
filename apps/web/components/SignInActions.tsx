"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { fromB64url, getAssertion, isCancelled, passkeysAvailable } from "@/lib/webauthn";
import messages from "@/messages/pt-BR.json";
import { Button, ButtonLink } from "./ui";

const t = messages.jornada.entrar;

/** T1c · Entrar: Face ID / fingerprint with the passkey saved on this phone, then C8. */
export function SignInActions() {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "signing" | "error" | "unsupported">("idle");

  async function signIn() {
    if (!passkeysAvailable()) {
      setState("unsupported");
      return;
    }
    setState("signing");
    try {
      const res = await fetch("/api/passkeys/challenge", { method: "POST" });
      if (!res.ok) throw new Error(String(res.status));
      const { challenge } = (await res.json()) as { challenge: string };
      const assertion = await getAssertion(fromB64url(challenge));
      const session = await fetch("/api/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(assertion),
      });
      if (!session.ok) throw new Error(String(session.status));
      router.push("/minhas-moedas");
    } catch (error) {
      setState(isCancelled(error) ? "idle" : "error");
    }
  }

  return (
    <>
      {state === "error" || state === "unsupported" ? (
        <p role="alert" className="text-danger-fg">
          {state === "error" ? t.erro : t.semSuporte}
        </p>
      ) : null}
      <Button type="button" onClick={signIn} disabled={state === "signing"}>
        {state === "signing" ? t.entrando : t.continuar}
      </Button>
      <ButtonLink href="/criar-conta" variant="text">
        {t.outroEmail}
      </ButtonLink>
    </>
  );
}
