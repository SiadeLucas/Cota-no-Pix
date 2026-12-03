import { getAsset } from "@cota/market";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AssetIcon } from "@/components/AssetIcon";
import { ButtonLink, Header, Screen } from "@/components/ui";
import { knownAccount } from "@/lib/account";
import { formatMoney, formatQuantity, interpolate } from "@/lib/format";
import { getHoldings } from "@/lib/holdings";
import messages from "@/messages/pt-BR.json";

const t = messages.moedas;

/** C8 · Minhas moedas: balance in BRL, the assets held (read on-chain) and recent activity. */
export default async function HoldingsPage() {
  const account = await knownAccount();
  if (!account) redirect("/entrar");
  const data = await getHoldings(account);
  const neverInvested = data !== null && data.holdings.length === 0 && data.history.length === 0;

  return (
    <Screen header={<Header />} footer={<ButtonLink href="/investir">{t.investir}</ButtonLink>}>
      <h1 className="text-title leading-tight font-semibold">{t.titulo}</h1>

      {!data ? (
        <p role="alert" className="rounded-card bg-danger-bg p-md text-danger-fg">
          {t.indisponivel}
        </p>
      ) : neverInvested ? (
        <div className="flex flex-col gap-sm rounded-card bg-surface p-lg">
          <p className="font-semibold">{t.vazioTitulo}</p>
          <p className="text-text-muted">{t.vazioTexto}</p>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-xs rounded-card bg-surface p-[20px]">
            <p className="text-display leading-tight font-semibold">
              R$ {formatMoney(data.totalBrl)}
            </p>
            <p className="text-caption text-text-muted">{t.saldo}</p>
          </div>
          <h2 className="text-caption text-text-muted">{t.investimentos}</h2>
          {data.holdings.length === 0 ? (
            <p className="text-text-muted">{t.semInvestimentos}</p>
          ) : (
            <ul className="flex flex-col gap-sm">
              {data.holdings.map((h) => (
                <li key={h.assetId}>
                  <Link
                    href={`/moeda/${h.assetId}`}
                    className="flex min-h-[72px] items-center gap-[12px] rounded-card bg-surface px-md py-[12px] focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-text"
                  >
                    <AssetIcon assetId={h.assetId} />
                    <span className="flex flex-1 flex-col">
                      <span className="font-semibold">{h.name}</span>
                      <span className="text-caption text-text-muted">
                        {h.kind === "fund"
                          ? `${formatQuantity(h.amount, 6)} cotas`
                          : `${formatQuantity(h.amount)} ${h.symbol}`}
                      </span>
                    </span>
                    <span className="font-semibold">R$ {formatMoney(h.valueBrl)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {data.history.length > 0 ? (
            <>
              <h2 className="text-caption text-text-muted">{t.historico}</h2>
              <ul className="flex flex-col">
                {data.history.slice(0, 5).map((item) => (
                  <li
                    key={`${item.kind}-${item.assetId}-${item.at}`}
                    className="flex items-center justify-between gap-md border-b border-border py-[12px]"
                  >
                    <span className="flex flex-col">
                      <span>
                        {interpolate(item.kind === "compra" ? t.compra : t.venda, {
                          ativo: getAsset(item.assetId)?.name ?? item.assetId,
                        })}
                      </span>
                      <span className="text-caption text-text-muted">
                        {new Date(item.at).toLocaleDateString("pt-BR", {
                          timeZone: "America/Sao_Paulo",
                        })}
                      </span>
                    </span>
                    <span className="font-semibold">R$ {formatMoney(item.brl)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      )}
      <ButtonLink href="/perdi-o-celular" variant="text">
        {messages.seguranca.perdiCelular}
      </ButtonLink>
    </Screen>
  );
}
