import { ASSETS, type Asset } from "./catalog";

export function normalizeSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

/**
 * Accent- and case-insensitive search by name, ticker or alias ("dolar" finds "Dólar digital").
 * An empty query returns every asset. Order is preserved: featured first, then alphabetical.
 */
export function searchAssets<T extends Asset = Asset>(
  query: string,
  assets: readonly T[] = ASSETS as readonly T[],
): T[] {
  const q = normalizeSearch(query);
  if (!q) return [...assets];
  return assets.filter((a) =>
    [a.name, a.symbol, ...a.aliases].some((term) => normalizeSearch(term).includes(q)),
  );
}
