"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { JOURNEY_START_KEY } from "@/lib/api";
import messages from "@/messages/pt-BR.json";
import { Button } from "./ui";

const t = messages.visitante;

/** "Testar sem criar conta": visitor mode for the judges, straight to choosing an asset. */
export function VisitorButton() {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "opening" | "error">("idle");

  async function open() {
    setState("opening");
    try {
      sessionStorage.setItem(JOURNEY_START_KEY, new Date().toISOString());
    } catch {
      // Private mode: the order falls back to its own creation time.
    }
    try {
      const res = await fetch("/api/visitor", { method: "POST" });
      if (!res.ok) throw new Error(String(res.status));
      router.push("/investir");
      router.refresh();
    } catch {
      setState("error");
    }
  }

  return (
    <>
      {state === "error" ? (
        <p role="alert" className="text-center text-danger-fg">
          {t.erro}
        </p>
      ) : null}
      <Button type="button" variant="text" onClick={open} disabled={state === "opening"}>
        {state === "opening" ? t.entrando : t.botao}
      </Button>
    </>
  );
}
