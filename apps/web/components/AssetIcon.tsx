/** Round asset icon, same as the "Ícone de ativo" component in FigCraft. Decorative. */
const ICONS: Record<string, { className: string; glyph: string }> = {
  "cota-fundo-global": { className: "bg-action", glyph: "↗" },
  bitcoin: { className: "bg-[#F7931A]", glyph: "₿" },
  bnb: { className: "bg-[#F0B90B]", glyph: "B" },
  "dolar-digital": { className: "bg-[#26A17B]", glyph: "$" },
  ethereum: { className: "bg-[#627EEA]", glyph: "Ξ" },
};

export function AssetIcon({ assetId, size = 44 }: { assetId: string; size?: number }) {
  const icon = ICONS[assetId] ?? { className: "bg-accent", glyph: "•" };
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: size * 0.45 }}
      className={`flex shrink-0 items-center justify-center rounded-full font-bold text-white ${icon.className}`}
    >
      {icon.glyph}
    </span>
  );
}
