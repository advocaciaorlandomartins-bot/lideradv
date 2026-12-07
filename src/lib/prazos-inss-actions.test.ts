import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./session", () => ({ getSession: vi.fn() }));
vi.mock("./prazos-inss-db", () => ({
  salvarConfigPrazoInss: vi.fn(),
  removerConfigPrazoInss: vi.fn(),
}));
vi.mock("./audit", () => ({ logAction: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { getSession } from "./session";
import {
  salvarConfigPrazoInss,
  removerConfigPrazoInss,
} from "./prazos-inss-db";
import { salvarConfigPrazoInssAction } from "./prazos-inss-actions";

const ADMIN = {
  id: "u1",
  categoria: "administrador",
  permissoes: { configuracoes: ["editar"] },
} as any;

function fd(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

describe("salvarConfigPrazoInssAction", () => {
  beforeEach(() => {
    vi.mocked(getSession).mockReset();
    vi.mocked(salvarConfigPrazoInss).mockReset();
    vi.mocked(removerConfigPrazoInss).mockReset();
  });

  it("recusa sem permissão configuracoes/editar", async () => {
    vi.mocked(getSession).mockResolvedValue({
      id: "u1",
      permissoes: {},
    } as any);
    const r = await salvarConfigPrazoInssAction(
      null,
      fd({ tipo_requerimento: "exigencia", dias: "15", modo: "uteis" })
    );
    expect(r?.error).toBeTruthy();
    expect(salvarConfigPrazoInss).not.toHaveBeenCalled();
  });

  it("recusa tipo_requerimento fora de exigencia/recurso", async () => {
    vi.mocked(getSession).mockResolvedValue(ADMIN);
    const r = await salvarConfigPrazoInssAction(
      null,
      fd({ tipo_requerimento: "outro", dias: "15", modo: "uteis" })
    );
    expect(r?.error).toBeTruthy();
    expect(salvarConfigPrazoInss).not.toHaveBeenCalled();
  });

  it("dias vazio e modo vazio juntos: remove o padrão (volta a exigir digitar manualmente)", async () => {
    vi.mocked(getSession).mockResolvedValue(ADMIN);
    const r = await salvarConfigPrazoInssAction(
      null,
      fd({ tipo_requerimento: "recurso", dias: "", modo: "" })
    );
    expect(r?.success).toBe(true);
    expect(removerConfigPrazoInss).toHaveBeenCalledWith("recurso");
    expect(salvarConfigPrazoInss).not.toHaveBeenCalled();
  });

  it("recusa dias preenchido sem modo (não permite um sem o outro)", async () => {
    vi.mocked(getSession).mockResolvedValue(ADMIN);
    const r = await salvarConfigPrazoInssAction(
      null,
      fd({ tipo_requerimento: "exigencia", dias: "15", modo: "" })
    );
    expect(r?.error).toBeTruthy();
    expect(salvarConfigPrazoInss).not.toHaveBeenCalled();
  });

  it("recusa dias não numérico ou zero/negativo", async () => {
    vi.mocked(getSession).mockResolvedValue(ADMIN);
    const r1 = await salvarConfigPrazoInssAction(
      null,
      fd({ tipo_requerimento: "exigencia", dias: "abc", modo: "uteis" })
    );
    expect(r1?.error).toBeTruthy();
    const r2 = await salvarConfigPrazoInssAction(
      null,
      fd({ tipo_requerimento: "exigencia", dias: "0", modo: "uteis" })
    );
    expect(r2?.error).toBeTruthy();
    expect(salvarConfigPrazoInss).not.toHaveBeenCalled();
  });

  it("recusa modo fora de uteis/corridos", async () => {
    vi.mocked(getSession).mockResolvedValue(ADMIN);
    const r = await salvarConfigPrazoInssAction(
      null,
      fd({ tipo_requerimento: "exigencia", dias: "15", modo: "invalido" })
    );
    expect(r?.error).toBeTruthy();
    expect(salvarConfigPrazoInss).not.toHaveBeenCalled();
  });

  it("salva quando dias e modo estão preenchidos e válidos", async () => {
    vi.mocked(getSession).mockResolvedValue(ADMIN);
    const r = await salvarConfigPrazoInssAction(
      null,
      fd({ tipo_requerimento: "exigencia", dias: "15", modo: "uteis" })
    );
    expect(r?.success).toBe(true);
    expect(salvarConfigPrazoInss).toHaveBeenCalledWith(
      "exigencia",
      15,
      "uteis"
    );
  });
});
