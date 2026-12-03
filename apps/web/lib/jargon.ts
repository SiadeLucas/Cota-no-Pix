/**
 * Copy lints for the app texts (messages/pt-BR.json).
 *
 * 1. Jargon: the main journey must never show technical words.
 *    Spec: docs-site "Desafio 08 · 1. Experiência & Telas", section 4.
 * 2. Simulation wording: the app is presented as a real product; every
 *    "this is simulated" disclaimer lives in the video and the README only.
 */

export const FORBIDDEN_TERMS = [
  "blockchain",
  "cadeia de blocos",
  "on-chain",
  "onchain",
  "carteira",
  "wallet",
  "token",
  "tokenizado",
  "tokenizada",
  "gás",
  "gas",
  "seed",
  "frase de recuperação",
  "12 palavras",
  "doze palavras",
  "chave privada",
  "assinar",
  "assinatura digital",
  "transação",
  "transações",
  "hash",
  "txid",
  "smart contract",
  "contrato inteligente",
  "metamask",
  "conectar",
] as const;

export const SIMULATION_TERMS = [
  "demo",
  "demonstração",
  "fictício",
  "fictícia",
  "simulado",
  "simulada",
  "simulação",
  "de mentira",
  "ilustrativo",
  "ilustrativa",
  "teste",
  "testnet",
] as const;

/** Namespaces of messages/pt-BR.json that the person sees in the main journey. */
export const CHECKED_NAMESPACES = [
  "comum",
  "jornada",
  "resgate",
  "seguranca",
  "erros",
  "moedas",
  "ativo",
  "venda",
] as const;

export interface TermHit {
  key: string;
  term: string;
  text: string;
}

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface Pattern {
  term: string;
  regex: RegExp;
}

function compile(terms: readonly string[]): Pattern[] {
  return terms.map((term) => ({
    term,
    // Whole word, with an optional plural "s" ("tokens", "carteiras").
    regex: new RegExp(
      `(^|[^\\p{L}\\p{N}])${escapeRegExp(normalize(term))}s?($|[^\\p{L}\\p{N}])`,
      "u",
    ),
  }));
}

const JARGON = compile(FORBIDDEN_TERMS);
const SIMULATION = compile(SIMULATION_TERMS);

function match(text: string, patterns: Pattern[]): string[] {
  const normalized = normalize(text);
  return patterns.filter(({ regex }) => regex.test(normalized)).map(({ term }) => term);
}

function walk(messages: unknown, patterns: Pattern[], prefix: string): TermHit[] {
  if (typeof messages === "string") {
    return match(messages, patterns).map((term) => ({ key: prefix, term, text: messages }));
  }
  if (Array.isArray(messages)) {
    return messages.flatMap((value, index) => walk(value, patterns, `${prefix}[${index}]`));
  }
  if (messages !== null && typeof messages === "object") {
    return Object.entries(messages).flatMap(([key, value]) =>
      walk(value, patterns, prefix ? `${prefix}.${key}` : key),
    );
  }
  return [];
}

/** Technical words found in a single text (whole words, accent and case insensitive). */
export function findTerms(text: string): string[] {
  return match(text, JARGON);
}

/** Each string of a messages object that contains a technical word. */
export function findJargon(messages: unknown, prefix = ""): TermHit[] {
  return walk(messages, JARGON, prefix);
}

/** Each string of a messages object that says the app is simulated, fictitious or a demo. */
export function findSimulationWording(messages: unknown, prefix = ""): TermHit[] {
  return walk(messages, SIMULATION, prefix);
}
