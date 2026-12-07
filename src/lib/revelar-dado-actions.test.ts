import { describe, it, expect, vi, beforeEach } from "vitest";

const sqlMock = vi.fn();
vi.mock("./db", () => ({ default: (...args: unknown[]) => sqlMock(...args) }));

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

import { revelarDadoClienteAction } from "./revelar-dado-actions";

const SESSION = { id: "u1", login: "orlando" };
const CLIENTE_ID = "11111111-1111-1111-1111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  getSessionMock.mockResolvedValue(SESSION);
  podeAcessarClienteMock.mockResolvedValue(true);
});

describe("revelarDadoClienteAction", () => {
  it("sem sessão retorna erro e não consulta nem loga", async () => {
    getSessionMock.mockResolvedValue(null);
    const r = await revelarDadoClienteAction(CLIENTE_ID, "doc");
    expect(r.error).toBeDefined();
    expect(logActionMock).not.toHaveBeenCalled();
  });

  it("sem acesso ao cliente retorna erro", async () => {
    podeAcessarClienteMock.mockResolvedValue(false);
    const r = await revelarDadoClienteAction(CLIENTE_ID, "doc");
    expect(r.error).toBeDefined();
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it("revela o CPF e registra no audit log quem/quando", async () => {
    sqlMock.mockResolvedValueOnce([{ valor: "123.456.789-01" }]);
    const r = await revelarDadoClienteAction(CLIENTE_ID, "doc");
    expect(r.valor).toBe("123.456.789-01");
    expect(logActionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: "revelar_dado_sensivel",
        entidade: "cliente",
        entidadeId: CLIENTE_ID,
      })
    );
  });

  it("cliente não encontrado retorna erro sem logar", async () => {
    sqlMock.mockResolvedValueOnce([]);
    const r = await revelarDadoClienteAction(CLIENTE_ID, "email");
    expect(r.error).toBeDefined();
    expect(logActionMock).not.toHaveBeenCalled();
  });
});
