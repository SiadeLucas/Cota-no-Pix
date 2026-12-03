"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { JOURNEY_START_KEY } from "@/lib/api";
import { buttonClasses, type Variant } from "./ui";

/** Button link on the home screen that starts the journey stopwatch (docs: 60 s budget). */
export function JourneyLink({
  href,
  variant = "primary",
  children,
}: {
  href: string;
  variant?: Variant;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={buttonClasses(variant)}
      onClick={() => {
        try {
          sessionStorage.setItem(JOURNEY_START_KEY, new Date().toISOString());
        } catch {
          // Private mode: the order falls back to its own creation time.
        }
      }}
    >
      {children}
    </Link>
  );
}
