"use client";

import { useEffect, useState } from "react";
import { formatMoney, formatQuantity, interpolate } from "@/lib/format";
import messages from "@/messages/pt-BR.json";
import { Step } from "./OrderProgress";
import { ButtonLink } from "./ui";

const t = messages.venda;
const recibo = messages.jornada.recibo;

export interface PublicSale {
  id: string;
  assetId: string;
  assetName: string;
  amount: string;
  minBrl: string;
  state: "AUTHORIZING" | "CONFIRMED" | "SELLING" | "SOLD" | "PAID_OUT" | "FAILED";
  brlOut?: string;
  explorerUrl?: string;
  /** Pix id of the payout (endToEndId), once sent. */
  payoutEndToEndId?: string;
  error?: string;
}

/** C12 · Venda em andamento: sale on-chain, then the Pix back to the person. */
export function SaleProgress({ initial }: { initial: PublicSale }) {
  const [sale, setSale] = useState(initial);
  const finished = sale.state === "PAID_OUT" || sale.state === "FAILED";

  useEffect(() => {
    if (finished) return;
    const timer = setInterval(async () => {
      const res = await fetch(`/api/sales/${sale.id}`, { cache: "no-store" });
      if (res.ok) setSale((await res.json()) as PublicSale);
    }, 700);
    return () => clearInterval(timer);
  }, [finished, sale.id]);

  const amount =
    sale.assetId === "cota-fundo-global"
      ? `${formatQuantity(sale.amount, 6)} cotas`
      : `${formatQuantity(sale.amount)} ${sale.assetName}`;

  if (sale.state === "FAILED") {
    return (
      <>
        <section className="flex flex-1 flex-col gap-md px-lg pt-sm pb-md">
          <h1 className="text-title leading-tight font-semibold">{t.falhaTitulo}</h1>
          <p role="alert" className="flex gap-[12px] rounded-card bg-danger-bg p-md text-danger-fg">
            <span aria-hidden="true" className="font-bold">
              !
            </span>
            {sale.error === "price_moved" ? t.falhaPreco : t.falhaGeral}
          </p>
        </section>
        <footer className="flex flex-col gap-sm px-lg pt-sm pb-[34px]">
          <ButtonLink href="/minhas-moedas">{t.voltar}</ButtonLink>
        </footer>
      </>
    );
  }

  const sold = sale.state === "SOLD" || sale.state === "PAID_OUT";
  const paid = sale.state === "PAID_OUT";
  return (
    <>
      <section className="flex flex-1 flex-col gap-md px-lg pt-sm pb-md">
        <h1 className="text-title leading-tight font-semibold">
          {paid ? t.concluidaTitulo : t.andamentoTitulo}
        </h1>
        <ol aria-live="polite" className="flex flex-col gap-[20px]">
          <Step state="done">{t.pedidoRecebido}</Step>
          <Step state={sold ? "done" : "active"}>
            {interpolate(t.vendido, { ativo: sale.assetName })}
          </Step>
          <Step state={paid ? "done" : sold ? "active" : "pending"}>
            {paid ? t.pixEnviado : t.pixACaminho}
          </Step>
        </ol>
        {paid && sale.brlOut ? (
          <p className="flex gap-[12px] rounded-card bg-success-bg p-md text-success-fg">
            <span aria-hidden="true" className="font-bold">
              ✓
            </span>
            {interpolate(t.concluida, { valor: formatMoney(sale.brlOut) })}
          </p>
        ) : (
          <p className="flex gap-[12px] rounded-card bg-surface p-md">
            <span aria-hidden="true" className="font-bold text-action">
              i
            </span>
            {t.aviso}
          </p>
        )}
        <dl className="flex flex-col">
          {[
            [t.vendidoLinha, amount],
            [
              paid ? t.voceRecebeu : t.voceRecebe,
              `R$ ${formatMoney(sale.brlOut ?? sale.minBrl)}${sale.brlOut ? "" : " ou mais"}`,
            ],
            [recibo.situacao, paid ? t.situacaoConcluida : t.situacaoAndamento],
            [recibo.rede, recibo.redeNome],
            ...(sale.payoutEndToEndId ? [[t.idPixVolta, sale.payoutEndToEndId]] : []),
          ].map(([label, value]) => (
            <div
              key={label}
              className="flex justify-between gap-md border-b border-border py-[12px]"
            >
              <dt className="text-text-muted">{label}</dt>
              <dd className="min-w-0 text-right font-semibold [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <footer className="flex flex-col gap-sm px-lg pt-sm pb-[34px]">
        {sale.explorerUrl ? (
          <a
            href={sale.explorerUrl}
            target="_blank"
            rel="noreferrer"
            className="flex h-[var(--button-height)] w-full items-center justify-center rounded-card border-2 border-action font-semibold text-action"
          >
            {messages.jornada.recibo.conferir}
          </a>
        ) : null}
        <ButtonLink href="/minhas-moedas">{t.voltar}</ButtonLink>
      </footer>
    </>
  );
}
