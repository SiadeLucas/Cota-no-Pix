"use client";

import { searchAssets, type ListedAsset } from "@cota/market";
import Link from "next/link";
import { useId, useState } from "react";
import { formatPrice, interpolate } from "@/lib/format";
import messages from "@/messages/pt-BR.json";
import { AssetIcon } from "./AssetIcon";

const t = messages.jornada.investir;

function AssetRow({ asset }: { asset: ListedAsset }) {
  return (
    <li>
      <Link
        href={`/investir/${asset.id}`}
        aria-label={`${asset.name}, ${interpolate(t.precoDe, {
          ativo: asset.name,
          preco: formatPrice(asset.priceBrl),
        })}`}
        className="flex min-h-[72px] items-center gap-[12px] rounded-card bg-surface px-md py-[12px] focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-text"
      >
        <AssetIcon assetId={asset.id} />
        <span className="flex flex-1 flex-col">
          <span className="font-semibold">{asset.name}</span>
          <span className="text-caption text-text-muted">{asset.description}</span>
        </span>
        <span className="font-semibold">R$ {formatPrice(asset.priceBrl)}</span>
      </Link>
    </li>
  );
}

/** C3 · Escolha onde investir: search + featured fund + coins (design page 05). */
export function AssetPicker({ assets }: { assets: ListedAsset[] }) {
  const [query, setQuery] = useState("");
  const inputId = useId();
  const results = searchAssets(query, assets);
  const searching = query.trim().length > 0;

  return (
    <div className="flex flex-col gap-md">
      <label htmlFor={inputId} className="sr-only">
        {t.buscar}
      </label>
      <div className="flex h-[52px] items-center gap-[10px] rounded-[12px] border border-border bg-surface px-md focus-within:outline-4 focus-within:outline-offset-2 focus-within:outline-text">
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22" fill="none">
          <path
            d="M16 9 A7 7 0 1 1 2 9 A7 7 0 1 1 16 9 M14.2 14.2 L20 20"
            className="stroke-text-muted"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        <input
          id={inputId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.buscar}
          autoComplete="off"
          className="h-full flex-1 bg-transparent text-body text-text outline-none placeholder:text-text-muted"
        />
      </div>

      <div aria-live="polite" className="flex flex-col gap-md">
        {searching ? (
          results.length === 0 ? (
            <div className="flex flex-col gap-sm pt-lg text-center">
              <p className="font-semibold">
                {interpolate(t.semResultado, { busca: query.trim() })}
              </p>
              <p className="text-text-muted">{t.dica}</p>
            </div>
          ) : (
            <>
              <p className="text-caption text-text-muted">
                {results.length === 1
                  ? t.umResultado
                  : interpolate(t.resultados, { n: results.length })}
              </p>
              <ul className="flex flex-col gap-sm">
                {results.map((a) => (
                  <AssetRow key={a.id} asset={a} />
                ))}
              </ul>
            </>
          )
        ) : (
          <>
            <h2 className="text-caption text-text-muted">{t.emDestaque}</h2>
            <ul className="flex flex-col gap-sm">
              {assets
                .filter((a) => a.featured)
                .map((a) => (
                  <AssetRow key={a.id} asset={a} />
                ))}
            </ul>
            <h2 className="text-caption text-text-muted">{t.moedas}</h2>
            <ul className="flex flex-col gap-sm">
              {assets
                .filter((a) => !a.featured)
                .map((a) => (
                  <AssetRow key={a.id} asset={a} />
                ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
