import { isVisitor } from "@/lib/account";
import messages from "@/messages/pt-BR.json";

const t = messages.visitante;

/** Shown on every screen in visitor mode: the money, the Pix and the confirmation are not real. */
export async function VisitorBanner() {
  if (!(await isVisitor())) return null;
  return (
    <div
      role="note"
      className="sticky top-0 z-10 flex items-center justify-center gap-sm bg-text px-md py-[10px] text-center text-caption text-bg"
    >
      <span>{t.aviso}</span>
      <a href="/sair" className="shrink-0 font-semibold underline underline-offset-2">
        {t.sair}
      </a>
    </div>
  );
}
