import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/contas-admin-auth", () => ({
  verifyContasAdminToken: vi.fn((token: string) => token === "token-valido"),
}));

const buscarContaPorIdMock = vi.fn();
vi.mock("@/lib/contas-db", () => ({
  buscarContaPorId: buscarContaPorIdMock,
}));

const sqlMock = vi.fn(
  async (
    _strings: TemplateStringsArray,
    ..._values: unknown[]
  ): Promise<Record<string, unknown>[]> => []
);
vi.mock("@/lib/db", () => ({
  default: sqlMock,
  comConta: (_id: string, fn: () => unknown) => fn(),
}));

const createSessionMock = vi.fn();
vi.mock("@/lib/session", () => ({
  createSession: createSessionMock,
}));

const CONTA_ID = "11111111-1111-1111-1111-111111111111";
// id de um usuário REAL (admin da firma) — nunca deve ser o id usado pra
// emitir a sessão de "entrar como".
const ADMIN_FIRMA_ID = "22222222-2222-2222-2222-222222222222";
const SUPORTE_ID = "33333333-3333-3333-3333-333333333333";

function postRequest(token = "token-valido") {
  return new Request(
    `http://localhost/api/contas-admin/${CONTA_ID}/entrar-como`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    }
  );
}

function params(id = CONTA_ID) {
  return { params: Promise.resolve({ id }) };
}

describe("POST /api/contas-admin/[id]/entrar-como", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    buscarContaPorIdMock.mockResolvedValue({
      id: CONTA_ID,
      slug: "silva-advogados",
      nome: "Silva Advogados",
      databaseUrlEnc: "enc",
      ativo: true,
      eContaControladora: false,
      prevbotApiKeyHash: "hash",
      createdAt: "2026-11-20T00:00:00.000Z",
    });
    // Linha de usuarios encontrada pelo SELECT dentro de comConta — simula
    // o usuário sintético de suporte criado pelo Task 11.
    sqlMock.mockResolvedValue([
      {
        id: SUPORTE_ID,
        login: "suporte-lideradv",
        nome: "Suporte LiderAdv",
        categoria: "Administrador(a)",
        permissoes: null,
      },
    ]);
  });

  it("rejeita sem token válido", async () => {
    const { POST } = await import("./route");
    const res = await POST(postRequest("chave-errada"), params());
    expect(res.status).toBe(401);
    expect(buscarContaPorIdMock).not.toHaveBeenCalled();
    expect(createSessionMock).not.toHaveBeenCalled();
  });

  it("rejeita id que não é UUID", async () => {
    const { POST } = await import("./route");
    const res = await POST(postRequest(), params("abc"));
    expect(res.status).toBe(400);
    expect(createSessionMock).not.toHaveBeenCalled();
  });

  it("404 se a conta não existe", async () => {
    buscarContaPorIdMock.mockResolvedValue(null);
    const { POST } = await import("./route");
    const res = await POST(postRequest(), params());
    expect(res.status).toBe(404);
    expect(createSessionMock).not.toHaveBeenCalled();
  });

  it("emite sessão pro usuário sintético de suporte daquela conta, nunca pra um usuário real", async () => {
    const { POST } = await import("./route");
    const res = await POST(postRequest(), params());
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.contaId).toBe(CONTA_ID);

    expect(createSessionMock).toHaveBeenCalledTimes(1);
    const sessao = createSessionMock.mock.calls[0][0];

    // id da sessão emitida é o do usuário sintético de suporte — nunca o
    // de qualquer usuário real da firma (ex: o admin criado no mesmo
    // provisionamento, ADMIN_FIRMA_ID).
    expect(sessao.id).toBe(SUPORTE_ID);
    expect(sessao.id).not.toBe(ADMIN_FIRMA_ID);
    expect(sessao.login).toBe("suporte-lideradv");
    expect(sessao.categoria).toBe("Administrador(a)");
    expect(sessao.contaId).toBe(CONTA_ID);
    expect(sessao.permissoes).toBeTruthy();
    expect(typeof sessao.permissoes).toBe("object");
  });

  it("500 se a conta não tem usuário de suporte (não deveria acontecer, mas não quebra silenciosamente)", async () => {
    sqlMock.mockResolvedValue([]);
    const { POST } = await import("./route");
    const res = await POST(postRequest(), params());
    expect(res.status).toBe(500);
    expect(createSessionMock).not.toHaveBeenCalled();
  });
});
