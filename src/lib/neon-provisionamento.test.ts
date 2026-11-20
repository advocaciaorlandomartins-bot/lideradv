import { describe, it, expect, vi, beforeEach } from "vitest";

describe("criarBranchParaConta", () => {
  beforeEach(() => {
    process.env.NEON_API_KEY = "k";
    process.env.NEON_PROJECT_ID = "p";
    process.env.NEON_BRANCH_MOLDE_ID = "molde";
  });

  it("cria o branch a partir do molde e devolve a connection string", async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url.includes("/branches")) {
        return {
          ok: true,
          status: 201,
          json: async () => ({
            branch: { id: "br-novo" },
            databases: [{ name: "neondb" }],
            roles: [{ name: "neondb_owner" }],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ uri: "postgresql://nova" }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const { criarBranchParaConta } = await import("./neon-provisionamento");
    const resultado = await criarBranchParaConta("silva-advogados");

    expect(resultado).toEqual({
      branchId: "br-novo",
      databaseUrl: "postgresql://nova",
    });

    // 1ª chamada: cria o branch a partir do molde
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("/projects/p/branches"),
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer k" }),
      })
    );
    const primeiraChamada = fetchMock.mock.calls[0];
    const corpo = JSON.parse(primeiraChamada[1]?.body as string);
    expect(corpo.branch.parent_id).toBe("molde");
    expect(corpo.branch.name).toBe("silva-advogados");

    // 2ª chamada: busca a connection string do branch recém-criado
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("/projects/p/connection_uri"),
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer k" }),
      })
    );
    const segundaChamadaUrl = fetchMock.mock.calls[1][0] as string;
    expect(segundaChamadaUrl).toContain("branch_id=br-novo");
    expect(segundaChamadaUrl).toContain("database_name=neondb");
    expect(segundaChamadaUrl).toContain("role_name=neondb_owner");
  });

  it("lança erro claro se faltar alguma variável de ambiente", async () => {
    delete process.env.NEON_API_KEY;
    const { criarBranchParaConta } = await import("./neon-provisionamento");
    await expect(criarBranchParaConta("silva-advogados")).rejects.toThrow(
      /NEON_API_KEY/
    );
  });

  it("lança erro claro se a criação do branch falhar", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 500 }))
    );
    const { criarBranchParaConta } = await import("./neon-provisionamento");
    await expect(criarBranchParaConta("silva-advogados")).rejects.toThrow(
      /Falha ao criar branch/
    );
  });
});
