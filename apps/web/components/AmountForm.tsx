"use client";

import type { BuyQuote } from "@cota/market";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { formatMoney, formatPrice, formatQuantity, interpolate, parseBrlInput } from "@/lib/format";
import messages from "@/messages/pt-BR.json";
import { AssetIcon } from "./AssetIcon";
import { JOURNEY_START_KEY } from "@/lib/api";
import { Button } from "./ui";

const t = messages.jornada.valor;
const MIN = 10;
const MAX = 50_000;

interface Props {
  assetId: string;
  assetName: string;
  /** Word used after "por": "Bitcoin", "cota", "dólar". */
  unit: string;
  initialBrl?: string;
}

type State =
  { kind: "idle" } | { kind: "loading" } | { kind: "ready"; quote: BuyQuote } | { kind: "error" };

/** C4 · Valor: amount in BRL, live quote and price protection (design page 05). */
export function AmountForm({ assetId, assetName, unit, initialBrl = "510,00" }: Props) {
  const inputId = useId();
  const [text, setText] = useState(initialBrl);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [paying, setPaying] = useState<"idle" | "creating" | "error">("idle");
  const router = useRouter();

  const brl = parseBrlInput(text);
  const value = brl ? Number(brl) : NaN;
  const valid = value >= MIN && value <= MAX;

  useEffect(() => {
    if (!valid || !brl) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setState({ kind: "loading" });
      try {
        const res = await fetch(`/api/quote?asset=${assetId}&brl=${brl}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        setState({ kind: "ready", quote: (await res.json()) as BuyQuote });
      } catch (error) {
        if (!controller.signal.aborted) setState({ kind: "error" });
        void error;
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [assetId, brl, valid]);

  const quote = valid && state.kind === "ready" ? state.quote : undefined;

  /** Creates the order and its Pix charge, then shows the Pix screen (C5). */
  async function pay() {
    if (!brl) return;
    setPaying("creating");
    let startedAt: string | undefined;
    try {
      startedAt = sessionStorage.getItem(JOURNEY_START_KEY) ?? undefined;
    } catch {
      startedAt = undefined;
    }
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assetId, brl, startedAt }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const order = (await res.json()) as { id: string };
      router.push(`/pagar/${order.id}`);
    } catch {
      setPaying("error");
    }
  }

  return (
    <>
      <section className="flex flex-1 flex-col gap-md px-lg pt-sm pb-md">
        <span className="flex w-fit items-center gap-[10px] rounded-full bg-surface py-[6px] pr-md pl-[6px] font-semibold">
          <AssetIcon assetId={assetId} size={32} />
          {assetName}
        </span>

        <label htmlFor={inputId} className="text-text-muted">
          {t.rotulo}
        </label>
        <div className="flex items-baseline gap-sm border-b-2 border-action pb-xs">
          <span className="text-display font-semibold">R$</span>
          <input
            id={inputId}
            inputMode="decimal"
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-describedby={`${inputId}-hint`}
            className="w-full bg-transparent text-display font-semibold text-text outline-none"
          />
        </div>
        <p id={`${inputId}-hint`} className="text-caption text-text-muted">
          {t.limites}
        </p>

        <div aria-live="polite" className="flex flex-col gap-sm">
          {valid && state.kind === "loading" ? (
            <p className="text-text-muted">{t.calculando}</p>
          ) : null}
          {valid && state.kind === "error" ? (
            <p className="text-danger-fg">{t.indisponivel}</p>
          ) : null}
          {quote ? (
            <>
              <p className="font-semibold">
                {interpolate(t.recebeAtivo, {
                  quantidade: formatQuantity(quote.amountOut),
                  ativo: assetName,
                })}
              </p>
              <p className="text-caption text-text-muted">
                {interpolate(t.precoHoje, { preco: formatPrice(quote.priceBrl), unidade: unit })}
              </p>
            </>
          ) : null}
        </div>

        <p className="flex gap-[12px] rounded-card bg-surface p-md">
          <span aria-hidden="true" className="font-bold text-action">
            i
          </span>
          {t.protecao}
        </p>
      </section>

      <footer className="flex flex-col gap-sm px-lg pt-sm pb-[34px]">
        {paying === "error" ? (
          <p role="alert" className="text-center text-danger-fg">
            {t.erroPix}
          </p>
        ) : null}
        {quote && brl ? (
          <Button type="button" onClick={pay} disabled={paying === "creating"}>
            {paying === "creating" ? t.criandoPix : `${t.pagar} · R$ ${formatMoney(brl)}`}
          </Button>
        ) : (
          <button
            type="button"
            disabled
            className="flex h-[var(--button-height)] w-full items-center justify-center rounded-card bg-surface-raised font-semibold text-text-muted"
          >
            {t.pagar}
          </button>
        )}
      </footer>
    </>
  );
}
