import { ASSETS, listAssets, ReferenceQuoter, type ListedAsset } from "@cota/market";
import { AssetPicker } from "@/components/AssetPicker";
import { Header, Screen } from "@/components/ui";
import { API_URL } from "@/lib/api";
import messages from "@/messages/pt-BR.json";

/** Prices change: rebuild the list at most every 15 seconds. */
export const revalidate = 15;

/** Buy prices from the api (live Uniswap V3 pools); reference prices if it is unreachable. */
async function loadAssets(): Promise<ListedAsset[]> {
  try {
    const res = await fetch(`${API_URL}/assets`, { next: { revalidate: 15 } });
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as { assets: { id: string; priceBrl: string }[] };
    const prices = new Map(body.assets.map((a) => [a.id, a.priceBrl]));
    return ASSETS.filter((a) => prices.has(a.id)).map((a) => ({
      ...a,
      priceBrl: prices.get(a.id) ?? "0",
    }));
  } catch {
    return listAssets(new ReferenceQuoter());
  }
}

/** C3 · Escolha onde investir (between sign-in and the amount). */
export default async function InvestPage() {
  const assets = await loadAssets();
  return (
    <Screen header={<Header backHref="/" />}>
      <h1 className="text-title leading-tight font-semibold">{messages.jornada.investir.titulo}</h1>
      <AssetPicker assets={assets} />
    </Screen>
  );
}
