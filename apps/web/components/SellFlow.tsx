"use client";

import { formatDeadline, renderSell, textHash } from "@cota/intent-text";
import { parseUnits, type SellQuote } from "@cota/market";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { formatMoney, formatQuantity, interpolate, parseQuantityInput } from "@/lib/format";
import { getAssertion, hexToBytes, isCancelled } from "@/lib/webauthn";
import messages from "@/messages/pt-BR.json";
import { AssetIcon } from "./AssetIcon";
import { Button } from "./ui";

const t = messages.venda;
/** The authorization is valid for 10 minutes (shown in the sentence as "Válido até HH:mm"). */
const VALIDITY_SECONDS = 600;

interface Props {
  asset: { id: string; name: string; kind: "fund" | "dex"; decimals: number };
  /** Quantity held, decimal string. */
  available: string;
  /** Visitor mode (judges): the api confirms with the account's software passkey. */
  visitor?: boolean;
}

/** A ready quote keeps the amount it was made for: while a new amount waits for its quote,
 * the previous one must not reach the sentence (its minimum would be for another amount). */
type Quote =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; quote: SellQuote; amount: string }
  | { kind: "error" };

function toInput(value: string): string {
  return value.replace(".", ",");
}

/** C10 · Vender and C11 · Autorizar: quantity, live quote, then the exact Portuguese sentence. */
export function SellFlow({ asset, available, visitor = false }: Props) {
  const inputId = useId();
  const router = useRouter();
  const [text, setText] = useState(toInput(available));
  const [quote, setQuote] = useState<Quote>({ kind: "idle" });
  /** The sale built by the api for the sentence on screen, waiting for Face ID. */
  const [review, setReview] = useState<{
    sentence: string;
    saleId: string;
    challenge: string;
    credentialId: string;
  } | null>(null);
  const [preparing, setPreparing] = useState<"idle" | "preparing" | "error">("idle");
  const [sending, setSending] = useState<"idle" | "sending" | "error" | "cancelled">("idle");

  const amount = parseQuantityInput(text, asset.decimals);
  const units = amount ? parseUnits(amount, asset.decimals) : 0n;
  const valid = units > 0n && units <= parseUnits(available, asset.decimals);
  const availableLabel =
    asset.kind === "fund"
      ? `${formatQuantity(available, 6)} cotas`
      : `${formatQuantity(available, asset.decimals)} ${asset.name}`;

  useEffect(() => {
    if (!valid || !amount) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setQuote({ kind: "loading" });
      try {
        const res = await fetch(`/api/sell-quote?asset=${asset.id}&amount=${amount}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        setQuote({ kind: "ready", quote: (await res.json()) as SellQuote, amount });
      } catch {
        if (!controller.signal.aborted) setQuote({ kind: "error" });
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [asset.id, amount, valid]);

  const ready =
    valid && quote.kind === "ready" && quote.amount === amount ? quote.quote : undefined;

  /** Renders the sentence and has the api build the sale it describes (same hash). */
  async function startReview() {
    if (!ready || !amount) return;
    const deadline = Math.floor(Date.now() / 1000) + VALIDITY_SECONDS;
    const sentence = renderSell({
      amount,
      assetName: asset.name,
      kind: asset.kind,
      minBrl: ready.minBrl,
      deadlineHHmm: formatDeadline(deadline),
    });
    setPreparing("preparing");
    try {
      const res = await fetch("/api/sales", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          assetId: asset.id,
          amount,
          minBrl: ready.minBrl,
          deadline,
          textHash: textHash(sentence),
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const sale = (await res.json()) as { id: string; challenge: string; credentialId: string };
      setSending("idle");
      setReview({
        sentence,
        saleId: sale.id,
        challenge: sale.challenge,
        credentialId: sale.credentialId,
      });
      setPreparing("idle");
    } catch {
      setPreparing("error");
    }
  }

  /** Face ID / fingerprint over the sale, right on the tap (Safari on iPhone requires it). */
  async function confirm() {
    if (!review) return;
    setSending("sending");
    try {
      const assertion = visitor
        ? {}
        : await getAssertion(hexToBytes(review.challenge), review.credentialId);
      const res = await fetch(`/api/sales/${review.saleId}/confirm`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(assertion),
      });
      if (!res.ok) throw new Error(String(res.status));
      router.push(`/venda/${review.saleId}`);
    } catch (error) {
      setSending(isCancelled(error) ? "cancelled" : "error");
    }
  }

  if (review) {
    return (
      <>
        <section className="flex flex-1 flex-col gap-md px-lg pt-sm pb-md">
          <h1 className="text-title leading-tight font-semibold">{t.autorizarTitulo}</h1>
          <div className="flex flex-col gap-sm rounded-card border-2 border-accent bg-surface p-[20px]">
            <p className="text-caption text-text-muted">{t.fraseTitulo}</p>
            <p>{review.sentence}</p>
          </div>
          <p className="text-text-muted">{t.soVoce}</p>
          {sending === "error" || sending === "cancelled" ? (
            <p role="alert" className="text-danger-fg">
              {sending === "error" ? t.erro : t.cancelado}
            </p>
          ) : null}
        </section>
        <footer className="flex flex-col gap-sm px-lg pt-sm pb-[34px]">
          <Button type="button" onClick={confirm} disabled={sending === "sending"}>
            {sending === "sending"
              ? t.confirmando
              : visitor
                ? messages.visitante.confirmar
                : t.confirmar}
          </Button>
          <Button type="button" variant="secondary" onClick={() => setReview(null)}>
            {t.cancelar}
          </Button>
        </footer>
      </>
    );
  }

  return (
    <>
      <section className="flex flex-1 flex-col gap-md px-lg pt-sm pb-md">
        <span className="flex w-fit items-center gap-[10px] rounded-full bg-surface py-[6px] pr-md pl-[6px] font-semibold">
          <AssetIcon assetId={asset.id} size={32} />
          {asset.name}
        </span>
        <label htmlFor={inputId} className="text-text-muted">
          {asset.kind === "fund" ? t.rotuloCotas : interpolate(t.rotulo, { ativo: asset.name })}
        </label>
        <div className="border-b-2 border-action pb-xs">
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
          {valid
            ? interpolate(t.disponivel, { quantidade: availableLabel })
            : interpolate(t.quantidadeInvalida, { quantidade: availableLabel })}
        </p>
        <div aria-live="polite">
          {valid && quote.kind === "loading" ? (
            <p className="text-text-muted">{t.calculando}</p>
          ) : null}
          {valid && quote.kind === "error" ? (
            <p className="text-danger-fg">{t.falhaGeral}</p>
          ) : null}
          {ready ? (
            <p className="font-semibold">
              {interpolate(t.recebe, { valor: formatMoney(ready.brlOut) })}
            </p>
          ) : null}
        </div>
        <Button type="button" variant="text" onClick={() => setText(toInput(available))}>
          {t.venderTudo}
        </Button>
        {preparing === "error" ? (
          <p role="alert" className="text-danger-fg">
            {t.erro}
          </p>
        ) : null}
      </section>
      <footer className="flex flex-col gap-sm px-lg pt-sm pb-[34px]">
        <Button type="button" onClick={startReview} disabled={!ready || preparing === "preparing"}>
          {preparing === "preparing" ? t.preparando : t.revisar}
        </Button>
      </footer>
    </>
  );
}
