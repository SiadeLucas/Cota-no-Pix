import { LogoIcon } from "@/components/Logo";
import { SignInActions } from "@/components/SignInActions";
import { Header, Screen } from "@/components/ui";
import messages from "@/messages/pt-BR.json";

const t = messages.jornada.entrar;

/** T1c · Entrar with the passkey (WebAuthn); then C8 (Minhas moedas). */
export default function SignInPage() {
  return (
    <Screen header={<Header backHref="/" />} footer={<SignInActions />}>
      <div className="flex flex-1 flex-col items-center gap-md pt-lg text-center">
        <LogoIcon />
        <h1 className="mt-sm text-title leading-tight font-semibold">{t.titulo}</h1>
        <p className="text-text-muted">{t.texto}</p>
      </div>
    </Screen>
  );
}
