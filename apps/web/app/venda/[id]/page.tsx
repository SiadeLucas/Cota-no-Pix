import { notFound } from "next/navigation";
import { SaleProgress, type PublicSale } from "@/components/SaleProgress";
import { Header } from "@/components/ui";
import { API_URL } from "@/lib/api";

/** C12 · Venda em andamento. */
export default async function SalePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const res = await fetch(`${API_URL}/sales/${id}`, { cache: "no-store" });
  if (!res.ok) notFound();
  const sale = (await res.json()) as PublicSale;

  return (
    <main className="mx-auto flex min-h-dvh max-w-[430px] flex-col bg-bg">
      <Header />
      <SaleProgress initial={sale} />
    </main>
  );
}
