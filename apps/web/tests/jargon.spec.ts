import { describe, expect, it } from "vitest";
import { CHECKED_NAMESPACES, findJargon, findSimulationWording, findTerms } from "../lib/jargon";
import messages from "../messages/pt-BR.json";

describe("the app reads as a real product", () => {
  it("no text says it is a demo, simulated or fictitious", () => {
    // The visitor mode for the judges (edital 9.2-A(d)) is the one place that must say it.
    const product = Object.fromEntries(
      Object.entries(messages).filter(([namespace]) => namespace !== "visitante"),
    );
    const hits = findSimulationWording(product);
    expect(hits, JSON.stringify(hits, null, 2)).toEqual([]);
  });

  it("the visitor mode says clearly that money and Pix are not real", () => {
    expect(findSimulationWording(messages.visitante).length).toBeGreaterThan(0);
  });

  it("catches simulation wording", () => {
    expect(findSimulationWording({ a: "Banco simulado", b: "Valores fictícios" })).toHaveLength(2);
    expect(findSimulationWording({ a: "DEMO · dinheiro fictício" })).toHaveLength(2);
  });
});

describe("jargon lint (no technical words in the main journey)", () => {
  it.each(CHECKED_NAMESPACES)("namespace %s has no forbidden term", (namespace) => {
    const hits = findJargon(messages[namespace], namespace);
    expect(hits, JSON.stringify(hits, null, 2)).toEqual([]);
  });

  it("the details layer is allowed to use technical words", () => {
    expect(findJargon(messages.detalhes).length).toBeGreaterThan(0);
  });
});

describe("findTerms", () => {
  it("catches terms regardless of accents and case", () => {
    expect(findTerms("Pague o GAS da TRANSACAO")).toEqual(["gás", "gas", "transação"]);
    expect(findTerms("Conecte sua Carteira")).toEqual(["carteira"]);
  });

  it("matches whole words only, including plurals", () => {
    expect(findTerms("Leve o agasalho")).toEqual([]);
    expect(findTerms("Confirme com Face ID")).toEqual([]);
    expect(findTerms("Seus tokens e carteiras")).toEqual(["carteira", "token"]);
    expect(findTerms("Suas transações")).toEqual(["transações"]);
  });

  it("catches multi-word terms", () => {
    expect(findTerms("Guarde sua frase de recuperação")).toEqual(["frase de recuperação"]);
  });
});
