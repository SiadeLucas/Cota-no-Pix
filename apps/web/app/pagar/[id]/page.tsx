import { notFound } from "next/navigation";
import { PixCode } from "@/components/PixCode";
import { ButtonLink, Header, Screen } from "@/components/ui";
import { API_URL, type PublicOrder } from "@/lib/api";
import { formatMoney, interpolate } from "@/lib/format";
import messages from "@/messages/pt-BR.json";

const t = messages.jornada.pagar;

/** C5 · Pagar: the real Pix charge of the order (QR, copy-and-paste, open the bank app). */
export default async function PayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const res = await fetch(`${API_URL}/orders/${id}`, { cache: "no-store" });
  if (!res.ok) notFound();
  const order = (await res.json()) as PublicOrder;

  return (
    <Screen
      header={<Header backHref={`/investir/${order.assetId}`} />}
      footer={<ButtonLink href={order.pix.bankUrl}>{t.abrirBanco}</ButtonLink>}
    >
      <h1 className="text-title leading-tight font-semibold">
        {interpolate(t.titulo, { valor: formatMoney(order.brl) })}
      </h1>
      <PixCode code={order.pix.copiaECola} />
      <p className="flex gap-[12px] rounded-card bg-surface p-md">
        <span aria-hidden="true" className="font-bold text-action">
          i
        </span>
        {t.vencimento}
      </p>
    </Screen>
  );
}
