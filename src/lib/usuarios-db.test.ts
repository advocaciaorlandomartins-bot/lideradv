import { describe, it, expect, vi, beforeEach } from "vitest";

const sqlMock = vi.fn(
  async (_strings: TemplateStringsArray, ..._values: unknown[]) => []
);
vi.mock("./db", () => ({
  default: sqlMock,
}));

describe("getAllUsuarios", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("filtra o usuário sintético de suporte (e_suporte) — nunca aparece na Equipe/Usuários de um escritório", async () => {
    const { getAllUsuarios } = await import("./usuarios-db");
    await getAllUsuarios();

    expect(sqlMock).toHaveBeenCalledTimes(1);
    const corpo = sqlMock.mock.calls[0][0].join("?");
    expect(corpo).toContain("e_suporte");
    expect(corpo).toMatch(/WHERE\s+u\.e_suporte\s*=\s*FALSE/i);
  });
});
