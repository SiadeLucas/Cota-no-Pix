import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import messages from "@/messages/pt-BR.json";

export type Variant = "primary" | "secondary" | "text";

const focus = "focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-text";

const variants: Record<Variant, string> = {
  primary: "bg-action text-action-fg",
  secondary: "border-2 border-action text-action",
  text: "text-action underline underline-offset-4",
};

export function buttonClasses(variant: Variant): string {
  const height = variant === "text" ? "min-h-12" : "h-[var(--button-height)]";
  return `flex w-full items-center justify-center rounded-card px-lg font-semibold ${height} ${variants[variant]} ${focus}`;
}

/** Button that navigates (design component "Botão"). */
export function ButtonLink({
  href,
  variant = "primary",
  children,
}: {
  href: string;
  variant?: Variant;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={buttonClasses(variant)}>
      {children}
    </Link>
  );
}

/** Button that acts (design component "Botão"). */
export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button className={`${buttonClasses(variant)} ${className}`} {...props} />;
}

/** Top bar with an optional back link (design component "Cabeçalho"). */
export function Header({ backHref }: { backHref?: string }) {
  return (
    <header className="flex h-16 items-center px-sm">
      {backHref ? (
        <Link
          href={backHref}
          aria-label={messages.comum.voltar}
          className={`flex size-12 items-center justify-center rounded-full text-4xl leading-none ${focus}`}
        >
          ‹
        </Link>
      ) : null}
    </header>
  );
}

/** Full-height mobile screen with content and a bottom action area. */
export function Screen({
  header,
  children,
  footer,
}: {
  header?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[430px] flex-col bg-bg">
      {header}
      <section className="flex flex-1 flex-col gap-md px-lg pt-sm pb-md">{children}</section>
      {footer ? (
        // Sticky: the main action stays on screen even when the content is long.
        <footer className="sticky bottom-0 z-10 flex flex-col gap-sm bg-bg px-lg pt-sm pb-[34px]">
          {footer}
        </footer>
      ) : null}
    </main>
  );
}
