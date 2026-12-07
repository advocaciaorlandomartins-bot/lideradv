import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const getSessionMock = vi.fn();
vi.mock("./session", () => ({
  getSession: (...args: unknown[]) => getSessionMock(...args),
}));

const podeAcessarClienteMock = vi.fn();
vi.mock("./acesso", () => ({
  podeAcessarCliente: (...args: unknown[]) => podeAcessarClienteMock(...args),
}));

const logActionMock = vi.fn();
vi.mock("./audit", () => ({
  logAction: (...args: unknown[]) => logActionMock(...args),
}));

const salvarCalculoFinanceiroMock = vi.fn();
vi.mock("./calculos-financeiros-db", () => ({
  salvarCalculoFinanceiro: (...args: unknown[]) =>
    salvarCalculoFinanceiroMock(...args),
}));

import { salvarCalculoFinanceiroAction } from "./calculos-financeiros-actions";

const SESSION = {
  id: "u1",
  login: "orlando",
  categoria: "Advogado(a)",
  permissoes: { clientes: ["ver", "editar"] },
};
const CLIENTE_ID = "11111111-1111-1111-1111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  getSessionMock.mockResolvedValue(SESSION);
  podeAcessarClienteMock.mockResolvedValue(true);
  salvarCalculoFinanceiroMock.mockResolvedValue("calc-1");
});

describe("salvarCalculoFinanceiroAction", () => {
  it("sem sessão retorna erro", async () => {
    getSessionMock.mockResolvedValue(null);
    const r = await salvarCalculoFinanceiroAction({
      clienteId: null,
      tipo: "juros_simples",
      entrada: {},
      resultado: {},
    });
    expect(r.error).toBeDefined();
    expect(salvarCalculoFinanceiroMock).not.toHaveBeenCalled();
  });

  it("sem acesso ao cliente informado retorna erro", async () => {
    podeAcessarClienteMock.mockResolvedValue(false);
    const r = await salvarCalculoFinanceiroAction({
      clienteId: CLIENTE_ID,
      tipo: "honorario_percentual",
      entrada: {},
      resultado: {},
    });
    expect(r.error).toBeDefined();
    expect(salvarCalculoFinanceiroMock).not.toHaveBeenCalled();
  });

  it("sem cliente (uso solto da calculadora) salva normalmente", async () => {
    const r = await salvarCalculoFinanceiroAction({
      clienteId: null,
      tipo: "juros_compostos",
      entrada: { capital: 1000 },
      resultado: { montante: 1104.08 },
    });
    expect(r.id).toBe("calc-1");
    expect(podeAcessarClienteMock).not.toHaveBeenCalled();
    expect(logActionMock).toHaveBeenCalledWith(
      expect.objectContaining({ entidade: "calculo_financeiro" })
    );
  });

  it("com cliente válido salva e loga", async () => {
    const r = await salvarCalculoFinanceiroAction({
      clienteId: CLIENTE_ID,
      tipo: "honorario_exito",
      entrada: { valorExito: 80000, percentual: 20 },
      resultado: { resultado: 16000 },
    });
    expect(r.id).toBe("calc-1");
    expect(salvarCalculoFinanceiroMock).toHaveBeenCalledWith(
      expect.objectContaining({ clienteId: CLIENTE_ID, criadoPor: "orlando" })
    );
  });
});
