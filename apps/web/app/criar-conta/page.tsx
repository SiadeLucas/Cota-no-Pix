import { SignUpForm } from "@/components/SignUpForm";
import { Header, Screen } from "@/components/ui";

/** T1a · Criar conta, then C3 (choose what to invest in). */
export default function SignUpPage() {
  return (
    <Screen header={<Header backHref="/" />}>
      <SignUpForm />
    </Screen>
  );
}
