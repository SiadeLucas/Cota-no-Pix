interface LogoProps {
  size?: number;
  className?: string;
}

/** App icon, same geometry as "Logo · Ícone" in design/cota-no-pix.figcraft. */
export function LogoIcon({ size = 88, className }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 88 88"
      aria-hidden="true"
      className={className}
      fill="none"
    >
      <rect width="88" height="88" rx="24" className="fill-action" />
      {/* A coin with an arrow going up: the Pix becomes an investment. */}
      <circle cx="44" cy="44" r="26.4" className="fill-action-fg" />
      <g className="stroke-action" strokeWidth="6.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M33.7 54.3 L53.5 34.5 M39.6 33.7 L54.3 33.7 L54.3 48.4" />
      </g>
    </svg>
  );
}
