"use client";

import { useState } from "react";
import messages from "@/messages/pt-BR.json";

const t = messages.jornada.pagar;

/** Deterministic QR-like grid for the copy-and-paste code (the real QR comes from the PSP). */
function QrGrid({ seed }: { seed: string }) {
  let x = [...seed].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const next = () => {
    x = (x * 1103515245 + 12345) >>> 0;
    return x / 2 ** 32;
  };
  const cells: { cx: number; cy: number }[] = [];
  const finder = (gx: number, gy: number) =>
    (gx < 8 && gy < 8) || (gx > 12 && gy < 8) || (gx < 8 && gy > 12);
  for (let gy = 0; gy < 21; gy++)
    for (let gx = 0; gx < 21; gx++)
      if (!finder(gx, gy) && next() < 0.45) cells.push({ cx: gx, cy: gy });
  const marker = (gx: number, gy: number) => (
    <g key={`${gx}-${gy}`}>
      <rect x={gx + 0.5} y={gy + 0.5} width={6} height={6} fill="none" stroke="#1C1B19" />
      <rect x={gx + 2} y={gy + 2} width={3} height={3} fill="#1C1B19" />
    </g>
  );
  return (
    <svg viewBox="-2 -2 25 25" width="208" height="208" role="img" aria-label="QR Code Pix">
      <rect x={-2} y={-2} width={25} height={25} fill="#FFFFFF" />
      {marker(0, 0)}
      {marker(14, 0)}
      {marker(0, 14)}
      {cells.map(({ cx, cy }) => (
        <rect key={`${cx}-${cy}`} x={cx} y={cy} width={1} height={1} fill="#1C1B19" />
      ))}
    </svg>
  );
}

/** QR + copy-and-paste code with a copy button (screen C5). */
export function PixCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <div className="flex justify-center">
        <div className="rounded-[12px] border border-border bg-white">
          <QrGrid seed={code} />
        </div>
      </div>
      <p className="text-caption text-text-muted">{t.copiaECola}</p>
      <p className="rounded-[12px] bg-surface px-md py-[12px] break-all text-text-muted">{code}</p>
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(code);
          setCopied(true);
        }}
        className="flex h-[var(--button-height)] w-full items-center justify-center rounded-card border-2 border-action font-semibold text-action focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-text"
      >
        <span aria-live="polite">{copied ? t.copiado : t.copiar}</span>
      </button>
    </>
  );
}
