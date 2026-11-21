import { describe, it, expect, beforeEach, vi } from "vitest";

// Mocka o client do Neon no nível mais baixo (não ./contas-db) pra exercitar
// o SQL real que criarConta monta — em particular, a mudança de assinatura
// do Review Focus (Task 11, Steps 9-10): ativo precisa ir no próprio INSERT,
// nunca como um atualizarConta(...) separado depois.
const queries: { texto: string; valores: unknown[] }[] = [];

vi.mock("@neondatabase/serverless", () => {
  function sqlTag(strings: TemplateStringsArray, ...values: unknown[]) {
    queries.push({ texto: strings.join("?"), valores: values });
    // Simula o RETURNING: devolve uma linha com os valores literais que
    // foram passados pro INSERT, já no formato camelCase que mapRow espera
    // (SELECT_COLUMNS real já faz esse alias — aqui simulamos o resultado,
    // não a sintaxe SQL em si).
    return Promise.resolve([
      {
        id: "11111111-1111-1111-1111-111111111111",
        slug: values[0],
        nome: values[1],
        databaseUrlEnc: values[2],
        prevbotApiKeyHash: values[3],
        ativo: values[4],
        eContaControladora: false,
        createdAt: "2026-11-20T00:00:00.000Z",
      },
    ]);
  }
  sqlTag.unsafe = (s: string) => s;
  return { neon: () => sqlTag };
});

import { criarConta } from "./contas-db";

describe("criarConta", () => {
  beforeEach(() => {
    queries.length = 0;
    process.env.CONTAS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  });

  it("sem `ativo` explícito, a linha nasce ativo=true (mesmo default do schema — não quebra chamadores antigos)", async () => {
    const conta = await criarConta({
      slug: "silva-advogados",
      nome: "Silva Advogados",
      databaseUrl: "postgresql://nova",
    });

    expect(conta.ativo).toBe(true);
    expect(queries[0].texto).toContain("ativo");
    expect(queries[0].valores[4]).toBe(true);
  });

  it("com `ativo: false` explícito, vai direto no INSERT — nunca precisa de um atualizarConta separado depois", async () => {
    const conta = await criarConta({
      slug: "silva-advogados",
      nome: "Silva Advogados",
      databaseUrl: "postgresql://nova",
      ativo: false,
    });

    expect(conta.ativo).toBe(false);
    expect(queries[0].valores[4]).toBe(false);
  });
});
