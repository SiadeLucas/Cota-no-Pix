"use client";

import { useEffect, useState } from "react";
import type { PublicOrder } from "@/lib/api";
import { formatMoney, formatPrice, formatQuantity, interpolate } from "@/lib/format";
import messages from "@/messages/pt-BR.json";
import { AssetIcon } from "./AssetIcon";
import { ButtonLink } from "./ui";

const t = messages.jornada;
const UNITS: Record<string, string> = { "cota-fundo-global": "cota", "dolar-digital": "dólar" };

type StepState = "done" | "active" | "pending" | "error";

export function Step({ state, children }: { state: StepState; children: string }) {
  const icon = {
    done: (
      <span className="flex size-8 items-center justify-center rounded-full bg-success font-bold text-bg">
        ✓
      </span>
    ),
    active: (
      <span className="flex size-8 items-center justify-center rounded-full border-[3px] border-action font-bold text-action">
        …
      </span>
    ),
    pending: <span className="block size-8 rounded-full border-2 border-border" />,
    error: (
      <span className="flex size-8 items-center justify-center rounded-full bg-danger font-bold text-bg">
        !
      </span>
    ),
  }[state];
  return (
    <li className="flex items-center gap-[12px]">
      <span aria-hidden="true" className="shrink-0">
        {icon}
      </span>
      <span
        className={
          state === "active"
            ? "font-semibold"
            : state === "pending"
              ? "text-text-muted"
              : state === "error"
                ? "font-semibold text-danger-fg"
                : ""
        }
      >
        {children}
      </span>
    </li>
  );
}

const seconds = (from?: string, to?: string) =>
  from && to ? Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000)) : undefined;

/** Price per unit paid, "R$ 487.520" (BRL string / quantity string, display only). */
function unitPrice(brl: string, amount: string): string {
  const value = Number(brl) / Number(amount);
  return Number.isFinite(value) ? formatPrice(value.toFixed(2)) : "-";
}

/** C6 · Comprando and C7 · Recibo: follows the order until the asset is in the account. */
export function OrderProgress({ initial }: { initial: PublicOrder }) {
  const [order, setOrder] = useState(initial);
  const [now, setNow] = useState(() => Date.now());
  const finished = ["RECEIPT_READY", "REJECTED", "NEEDS_REVIEW"].includes(order.state);

  useEffect(() => {
    if (finished) return;
    const timer = setInterval(async () => {
      setNow(Date.now());
      const res = await fetch(`/api/orders/${order.id}`, { cache: "no-store" });
      if (res.ok) setOrder((await res.json()) as PublicOrder);
    }, 700);
    return () => clearInterval(timer);
  }, [finished, order.id]);

  if (order.state === "RECEIPT_READY" && order.amountOut) {
    const total = seconds(order.timings.startedAt, order.timings.issuedAt) ?? 0;
    return (
      <>
        <section className="flex flex-1 flex-col gap-md px-lg pt-sm pb-md">
          <p className="flex gap-[12px] rounded-card bg-success-bg p-md text-success-fg">
            <span aria-hidden="true" className="font-bold">
              ✓
            </span>
            {interpolate(t.recibo.recebeuAtivo, {
              quantidade: formatQuantity(order.amountOut),
              ativo: order.assetName,
            })}
          </p>
          <dl className="flex flex-col">
            {[
              [t.recibo.vocePagou, `R$ ${formatMoney(order.brl)}`],
              [t.recibo.voceRecebeu, `${formatQuantity(order.amountOut)} ${order.assetName}`],
              [
                t.recibo.precoMedio,
                interpolate(t.recibo.porUnidade, {
                  preco: unitPrice(order.brl, order.amountOut),
                  unidade: UNITS[order.assetId] ?? order.assetName,
                }),
              ],
              [t.recibo.situacao, t.recibo.situacaoConcluida],
              [t.recibo.rede, t.recibo.redeNome],
              ...(order.endToEndId ? [[t.recibo.idPix, order.endToEndId]] : []),
              [t.recibo.comprovante, order.receiptCode],
            ].map(([label, value]) => (
              <div
                key={label}
                className="flex justify-between gap-md border-b border-border py-[12px]"
              >
                <dt className="text-text-muted">{label}</dt>
                <dd className="min-w-0 text-right font-semibold [overflow-wrap:anywhere]">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <div className="rounded-card bg-surface p-md">
            <p className="font-semibold">{interpolate(t.recibo.tempoTotal, { segundos: total })}</p>
          </div>
        </section>
        <footer className="flex flex-col gap-sm px-lg pt-sm pb-[34px]">
          {order.explorerUrl ? (
            <a
              href={order.explorerUrl}
              target="_blank"
              rel="noreferrer"
              className="flex h-[var(--button-height)] w-full items-center justify-center rounded-card border-2 border-action font-semibold text-action"
            >
              {t.recibo.conferir}
            </a>
          ) : null}
          <ButtonLink href="/minhas-moedas">{t.recibo.verMoedas}</ButtonLink>
        </footer>
      </>
    );
  }

  if (order.state === "REJECTED" || order.state === "NEEDS_REVIEW") {
    const e = messages.erros;
    const msg =
      order.state === "NEEDS_REVIEW"
        ? e.emAnalise
        : order.error === "amount_mismatch"
          ? { titulo: e.valorDiferente.titulo, aviso: e.valorDiferente.avisoSimples }
          : e.precoMudou;
    return (
      <>
        <section className="flex flex-1 flex-col gap-md px-lg pt-sm pb-md">
          <h1 className="text-title leading-tight font-semibold">{msg.titulo}</h1>
          <p role="alert" className="flex gap-[12px] rounded-card bg-danger-bg p-md text-danger-fg">
            <span aria-hidden="true" className="font-bold">
              !
            </span>
            {msg.aviso}
          </p>
        </section>
        <footer className="flex flex-col gap-sm px-lg pt-sm pb-[34px]">
          <ButtonLink href="/investir">{e.naoConfirmado.inicio}</ButtonLink>
        </footer>
      </>
    );
  }

  const paid = order.state !== "CREATED";
  const elapsed = Math.max(0, Math.round((now - Date.parse(order.timings.startedAt)) / 1000));
  return (
    <section className="flex flex-1 flex-col gap-md px-lg pt-sm pb-md">
      <span className="flex w-fit items-center gap-[10px] rounded-full bg-surface py-[6px] pr-md pl-[6px] font-semibold">
        <AssetIcon assetId={order.assetId} size={32} />
        {order.assetName}
      </span>
      <h1 className="text-title leading-tight font-semibold">{t.aguardando.titulo}</h1>
      <p className="text-text-muted">{t.aguardando.texto}</p>
      <ol aria-live="polite" className="flex flex-col gap-[20px] pt-sm">
        <Step state={paid ? "done" : "active"}>
          {paid ? t.aguardando.pixRecebido : t.aguardando.aguardandoPix}
        </Step>
        <Step state={paid ? "active" : "pending"}>
          {interpolate(t.aguardando.comprando, { ativo: order.assetName })}
        </Step>
        <Step state="pending">{t.aguardando.pronto}</Step>
      </ol>
      {/* A running clock: server and client render different seconds by design. */}
      <span
        suppressHydrationWarning
        className="w-fit rounded-full bg-surface px-[14px] py-[6px] text-caption text-text-muted"
      >
        {interpolate(t.aguardando.tempo, {
          tempo: `00:${String(Math.min(elapsed, 99)).padStart(2, "0")}`,
        })}
      </span>
    </section>
  );
}
