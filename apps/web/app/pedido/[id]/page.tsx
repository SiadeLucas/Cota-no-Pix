import { notFound } from "next/navigation";
import { OrderProgress } from "@/components/OrderProgress";
import { Header } from "@/components/ui";
import { API_URL, type PublicOrder } from "@/lib/api";

/** Where the bank sends the person back: C6 (buying) until it turns into C7 (receipt). */
export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const res = await fetch(`${API_URL}/orders/${id}`, { cache: "no-store" });
  if (!res.ok) notFound();
  const order = (await res.json()) as PublicOrder;

  return (
    <main className="mx-auto flex min-h-dvh max-w-[430px] flex-col bg-bg">
      <Header />
      <OrderProgress initial={order} />
    </main>
  );
}
