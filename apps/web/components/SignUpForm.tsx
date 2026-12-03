"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createPasskey, isCancelled, passkeysAvailable } from "@/lib/webauthn";
import messages from "@/messages/pt-BR.json";
import { Button } from "./ui";

const t = messages.jornada.criarConta;

/**
 * T1a · Criar conta: creates the passkey (Face ID / fingerprint) that owns the account,
 * then the person goes straight to choosing what to invest in (C3).
 */
export function SignUpForm() {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "creating" | "error" | "unsupported">("idle");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!passkeysAvailable()) {
      setState("unsupported");
      return;
    }
    const email = String(new FormData(event.currentTarget).get("email") ?? "");
    setState("creating");
    try {
      const res = await fetch("/api/passkeys/challenge", { method: "POST" });
      if (!res.ok) throw new Error(String(res.status));
      const { challenge } = (await res.json()) as { challenge: string };
      const passkey = await createPasskey(email, challenge);
      const account = await fetch("/api/accounts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...passkey, email }),
      });
      if (!account.ok) throw new Error(String(account.status));
      router.push("/investir");
    } catch (error) {
      setState(isCancelled(error) ? "idle" : "error");
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-1 flex-col gap-md">
      <h1 className="text-title leading-tight font-semibold">{t.titulo}</h1>
      <p className="text-text-muted">{t.texto}</p>
      <label className="flex flex-col gap-sm">
        <span className="text-caption text-text-muted">{t.rotuloEmail}</span>
        <input
          type="email"
          name="email"
          required
          autoComplete="email webauthn"
          inputMode="email"
          placeholder={t.placeholderEmail}
          className="h-14 rounded-[12px] border border-border bg-surface px-md text-body text-text placeholder:text-text-muted focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-text"
        />
      </label>
      <p className="text-caption text-text-muted">{t.termos}</p>
      {state === "error" || state === "unsupported" ? (
        <p role="alert" className="text-danger-fg">
          {state === "error" ? t.erro : t.semSuporte}
        </p>
      ) : null}
      <div className="mt-auto pb-[18px]">
        <Button type="submit" disabled={state === "creating"}>
          {state === "creating" ? t.criando : t.continuar}
        </Button>
      </div>
    </form>
  );
}
