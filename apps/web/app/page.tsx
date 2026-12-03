import Link from "next/link";
import { LogoIcon } from "@/components/Logo";
import { JourneyLink } from "@/components/JourneyLink";
import { VisitorButton } from "@/components/VisitorButton";
import messages from "@/messages/pt-BR.json";

const t = messages.jornada.inicio;

/** T00 · Início (design/exports/compra/t00-inicio.png). */
export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[430px] flex-col bg-bg">
      <div className="flex justify-end px-md pt-md">
        <Link
          href="/como-funciona"
          aria-label={t.ajuda}
          className="flex size-12 items-center justify-center rounded-full border border-border bg-surface text-[22px] font-semibold focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-text"
        >
          ?
        </Link>
      </div>

      <section className="flex flex-1 flex-col items-center justify-center gap-md px-xl text-center">
        <LogoIcon />
        <h1 className="mt-xs text-display leading-tight font-semibold">{messages.comum.app}</h1>
        <p className="text-[20px] text-text-muted">{messages.comum.slogan}</p>
        <ul className="mt-sm flex flex-col gap-[10px] text-left text-text-muted">
          {t.beneficios.map((beneficio) => (
            <li key={beneficio} className="flex items-center gap-sm">
              <span aria-hidden="true">✓</span>
              {beneficio}
            </li>
          ))}
        </ul>
      </section>

      <footer className="flex flex-col gap-sm px-lg pt-sm pb-[34px]">
        <JourneyLink href="/criar-conta">{t.criarConta}</JourneyLink>
        <JourneyLink href="/entrar" variant="secondary">
          {t.jaTenhoConta}
        </JourneyLink>
        <VisitorButton />
      </footer>
    </main>
  );
}
