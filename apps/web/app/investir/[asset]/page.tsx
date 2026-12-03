import { getAsset } from "@cota/market";
import { notFound, redirect } from "next/navigation";
import { AmountForm } from "@/components/AmountForm";
import { Header } from "@/components/ui";
import { knownAccount } from "@/lib/account";

/** Word used in "Preço de hoje: R$ X por <unit>". */
const UNITS: Record<string, string> = {
  "cota-fundo-global": "cota",
  "dolar-digital": "dólar",
};

/** C4 · Valor for the chosen asset. */
export default async function AmountPage({ params }: { params: Promise<{ asset: string }> }) {
  const { asset: id } = await params;
  const asset = getAsset(id);
  if (!asset) notFound();
  // Purchases go to the passkey's account: sign in (or create one) first.
  if (!(await knownAccount())) redirect("/entrar");

  return (
    <main className="mx-auto flex min-h-dvh max-w-[430px] flex-col bg-bg">
      <Header backHref="/investir" />
      <AmountForm assetId={asset.id} assetName={asset.name} unit={UNITS[asset.id] ?? asset.name} />
    </main>
  );
}
