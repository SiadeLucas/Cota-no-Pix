import { getAsset } from "@cota/market";
import { notFound, redirect } from "next/navigation";
import { SellFlow } from "@/components/SellFlow";
import { Header } from "@/components/ui";
import { isVisitor, knownAccount } from "@/lib/account";
import { getHoldings } from "@/lib/holdings";

/** C10/C11 · Vender: only for assets the person holds. */
export default async function SellPage({ params }: { params: Promise<{ asset: string }> }) {
  const { asset: id } = await params;
  const asset = getAsset(id);
  if (!asset) notFound();
  const account = await knownAccount();
  if (!account) redirect("/entrar");
  const holding = account
    ? (await getHoldings(account))?.holdings.find((h) => h.assetId === asset.id)
    : undefined;
  if (!holding) redirect(`/moeda/${asset.id}`);

  return (
    <main className="mx-auto flex min-h-dvh max-w-[430px] flex-col bg-bg">
      <Header backHref={`/moeda/${asset.id}`} />
      <SellFlow
        asset={{ id: asset.id, name: asset.name, kind: asset.kind, decimals: asset.decimals }}
        available={holding.amount}
        visitor={await isVisitor()}
      />
    </main>
  );
}
