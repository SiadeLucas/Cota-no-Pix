import { ButtonLink, Header, Screen } from "@/components/ui";
import messages from "@/messages/pt-BR.json";

const t = messages.seguranca.recuperar;

/** What happens when the person loses the phone: the passkey syncs with Google or iCloud. */
export default function LostPhonePage() {
  return (
    <Screen
      header={<Header backHref="/minhas-moedas" />}
      footer={<ButtonLink href="/entrar">{t.entrar}</ButtonLink>}
    >
      <h1 className="text-title leading-tight font-semibold">{t.titulo}</h1>
      <p className="text-text-muted">{t.texto}</p>
      <ol className="flex flex-col gap-[12px]">
        {t.passos.map((passo) => (
          <li key={passo} className="rounded-card bg-surface p-md">
            {passo}
          </li>
        ))}
      </ol>
      <p className="flex gap-[12px] rounded-card bg-success-bg p-md text-success-fg">
        <span aria-hidden="true" className="font-bold">
          ✓
        </span>
        {t.roubo}
      </p>
      <p className="text-caption text-text-muted">{t.aviso}</p>
    </Screen>
  );
}
