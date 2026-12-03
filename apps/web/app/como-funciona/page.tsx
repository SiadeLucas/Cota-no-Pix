import { ButtonLink, Header, Screen } from "@/components/ui";
import messages from "@/messages/pt-BR.json";

const t = messages.jornada.comoFunciona;

/** T0 · Como funciona, opened by the "?" on the home screen. */
export default function HowItWorksPage() {
  return (
    <Screen
      header={<Header backHref="/" />}
      footer={<ButtonLink href="/criar-conta">{t.criarConta}</ButtonLink>}
    >
      <div className="flex justify-center pb-sm">
        <div
          aria-hidden="true"
          className="flex size-32 items-center justify-center rounded-full bg-accent text-display font-semibold text-action-fg"
        >
          US$
        </div>
      </div>
      <h1 className="text-title leading-tight font-semibold">{t.titulo}</h1>
      <p className="text-text-muted">{t.texto}</p>
      <ol className="flex flex-col gap-[12px]">
        {t.passos.map((passo) => (
          <li key={passo} className="flex items-center gap-[12px] text-text-muted">
            <span
              aria-hidden="true"
              className="size-8 shrink-0 rounded-full border-2 border-border"
            />
            {passo}
          </li>
        ))}
      </ol>
    </Screen>
  );
}
