import { getAsset } from "@cota/market";
import { notFound } from "next/navigation";
import { AssetIcon } from "@/components/AssetIcon";
import { ButtonLink, Header, Screen } from "@/components/ui";
import { knownAccount } from "@/lib/account";
import { API_URL } from "@/lib/api";
import { formatMoney, formatPrice, formatQuantity, interpolate } from "@/lib/format";
import { getHoldings } from "@/lib/holdings";
import messages from "@/messages/pt-BR.json";

const t = messages.ativo;
const UNITS: Record<string, string> = { "cota-fundo-global": "cota", "dolar-digital": "dólar" };

/** C9 · Detalhe do ativo: price today, what the person holds, buy more or sell. */
export default async function AssetPage({ params }: { params: Promise<{ asset: string }> }) {
  const { asset: id } = await params;
  const asset = getAsset(id);
  if (!asset) notFound();

  const account = await knownAccount();
  const [data, prices] = await Promise.all([
    account ? getHoldings(account) : null,
    fetch(`${API_URL}/assets`, { next: { revalidate: 15 } })
      .then((r) =>
        r.ok ? (r.json() as Promise<{ assets: { id: string; priceBrl: string }[] }>) : null,
      )
      .catch(() => null),
  ]);
  const holding = data?.holdings.find((h) => h.assetId === asset.id);
  const price = prices?.assets.find((a) => a.id === asset.id)?.priceBrl;
  const quantity = holding
    ? asset.kind === "fund"
      ? `${formatQuantity(holding.amount, 6)} cotas`
      : `${formatQuantity(holding.amount)} ${asset.name}`
    : undefined;

  return (
    <Screen
      header={<Header backHref="/minhas-moedas" />}
      footer={
        <>
          <ButtonLink href={`/investir/${asset.id}`}>{t.comprarMais}</ButtonLink>
          {holding ? (
            <ButtonLink href={`/vender/${asset.id}`} variant="secondary">
              {t.vender}
            </ButtonLink>
          ) : null}
        </>
      }
    >
      <span className="flex w-fit items-center gap-[10px] rounded-full bg-surface py-[6px] pr-md pl-[6px] font-semibold">
        <AssetIcon assetId={asset.id} size={32} />
        {asset.name}
      </span>
      {price ? (
        <p className="text-display leading-tight font-semibold">R$ {formatPrice(price)}</p>
      ) : null}
      {price ? (
        <p className="text-caption text-text-muted">
          {interpolate(t.precoHoje, {
            preco: formatPrice(price),
            unidade: UNITS[asset.id] ?? asset.name,
          })}
        </p>
      ) : null}
      {holding && quantity ? (
        <dl className="flex flex-col">
          {[
            [t.voceTem, quantity],
            [t.valorHoje, `R$ ${formatMoney(holding.valueBrl)}`],
          ].map(([label, value]) => (
            <div
              key={label}
              className="flex justify-between gap-md border-b border-border py-[12px]"
            >
              <dt className="text-text-muted">{label}</dt>
              <dd className="text-right font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-text-muted">{interpolate(t.semSaldo, { ativo: asset.name })}</p>
      )}
    </Screen>
  );
}
