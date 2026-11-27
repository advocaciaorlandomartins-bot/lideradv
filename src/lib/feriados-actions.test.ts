import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./session", () => ({ getSession: vi.fn() }));
vi.mock("./feriados-db", () => ({
  criarFeriadoLocal: vi.fn(),
  removerFeriado: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { getSession } from "./session";
import { removerFeriado } from "./feriados-db";
import {
  criarFeriadoLocalAction,
  removerFeriadoAction,
} from "./feriados-actions";

const ADMIN = {
  id: "u1",
  categoria: "administrador",
  permissoes: { configuracoes: ["editar"] },
} as any;
const ID_OK = "123e4567-e89b-42d3-a456-426614174000";

describe("feriados-actions", () => {
  beforeEach(() => {
    vi.mocked(getSession).mockReset();
    vi.mocked(removerFeriado).mockReset();
  });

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

  it("removerFeriadoAction recusa id que não é UUID sem tocar no banco", async () => {
    vi.mocked(getSession).mockResolvedValue(ADMIN);
    const r = await removerFeriadoAction("1 OR 1=1");
    expect(r?.error).toBe("ID inválido.");
    expect(removerFeriado).not.toHaveBeenCalled();
  });

  it("removerFeriadoAction devolve erro quando nada foi apagado (seed)", async () => {
    vi.mocked(getSession).mockResolvedValue(ADMIN);
    vi.mocked(removerFeriado).mockResolvedValueOnce(false);
    const r = await removerFeriadoAction(ID_OK);
    expect(r?.error).toBeTruthy();
    expect(removerFeriado).toHaveBeenCalledWith(ID_OK);
  });

  it("removerFeriadoAction ok quando um feriado manual foi apagado", async () => {
    vi.mocked(getSession).mockResolvedValue(ADMIN);
    vi.mocked(removerFeriado).mockResolvedValueOnce(true);
    expect(await removerFeriadoAction(ID_OK)).toBeNull();
  });
});
