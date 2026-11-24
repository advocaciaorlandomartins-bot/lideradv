import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./session", () => ({ getSession: vi.fn() }));
vi.mock("./feriados-db", () => ({
  criarFeriadoLocal: vi.fn(),
  removerFeriado: vi.fn(),
}));

import { getSession } from "./session";
import { criarFeriadoLocalAction } from "./feriados-actions";

describe("feriados-actions", () => {
  beforeEach(() => vi.mocked(getSession).mockReset());

  it("recusa sem permissão configuracoes/editar", async () => {
    vi.mocked(getSession).mockResolvedValue({
      id: "u1",
      permissoes: {},
    } as any);
    const fd = new FormData();
    fd.set("data", "2027-06-24");
    fd.set("nome", "Teste");
    fd.set("abrangencia", "municipal");
    const r = await criarFeriadoLocalAction(null, fd);
    expect(r?.error).toBeTruthy();
  });
});
