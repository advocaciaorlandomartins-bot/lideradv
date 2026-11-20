import { describe, it, expect, vi } from "vitest";
vi.mock("./contas-db");
vi.mock("./db", () => ({ comConta: (id: string, fn: () => any) => fn() }));
import { listarContasAtivas } from "./contas-db";
import { paraCadaContaAtiva } from "./contas-loop";

describe("paraCadaContaAtiva", () => {
  it("roda a função pra cada conta ativa e isola falhas", async () => {
    vi.mocked(listarContasAtivas).mockResolvedValue([
      { id: "c1" } as any,
      { id: "c2" } as any,
    ]);
    const resultados = await paraCadaContaAtiva(async (conta) => {
      if (conta.id === "c1") throw new Error("falhou c1");
      return "ok-c2";
    });
    expect(resultados[0].erro).toContain("falhou c1");
    expect(resultados[1].resultado).toBe("ok-c2");
  });
});
