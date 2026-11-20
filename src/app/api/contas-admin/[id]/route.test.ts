import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/contas-admin-auth", () => ({
  verifyContasAdminToken: vi.fn((token: string) => token === "token-valido"),
}));

const buscarContaPorIdMock = vi.fn();
const atualizarContaMock = vi.fn();
vi.mock("@/lib/contas-db", () => ({
  buscarContaPorId: buscarContaPorIdMock,
  atualizarConta: atualizarContaMock,
}));

const CONTA_ID = "11111111-1111-1111-1111-111111111111";

function patchRequest(body: unknown, token = "token-valido") {
  return new Request(`http://localhost/api/contas-admin/${CONTA_ID}`, {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

function params(id = CONTA_ID) {
  return { params: Promise.resolve({ id }) };
}

describe("PATCH /api/contas-admin/[id]", () => {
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
    atualizarContaMock.mockImplementation(async (id, campos) => ({
      id,
      slug: "silva-advogados",
      nome: campos.nome ?? "Silva Advogados",
      databaseUrlEnc: "enc",
      ativo: campos.ativo ?? true,
      eContaControladora: false,
      prevbotApiKeyHash: "hash",
      createdAt: "2026-11-20T00:00:00.000Z",
    }));
  });

  it("rejeita sem token válido", async () => {
    const { PATCH } = await import("./route");
    const res = await PATCH(
      patchRequest({ ativo: false }, "chave-errada"),
      params()
    );
    expect(res.status).toBe(401);
    expect(atualizarContaMock).not.toHaveBeenCalled();
  });

  it("rejeita id que não é UUID", async () => {
    const { PATCH } = await import("./route");
    const res = await PATCH(patchRequest({ ativo: false }), params("abc"));
    expect(res.status).toBe(400);
  });

  it("404 se a conta não existe", async () => {
    buscarContaPorIdMock.mockResolvedValue(null);
    const { PATCH } = await import("./route");
    const res = await PATCH(patchRequest({ ativo: false }), params());
    expect(res.status).toBe(404);
  });

  it("desativa uma conta normal", async () => {
    const { PATCH } = await import("./route");
    const res = await PATCH(patchRequest({ ativo: false }), params());
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.conta.ativo).toBe(false);
    expect(atualizarContaMock).toHaveBeenCalledWith(CONTA_ID, {
      ativo: false,
    });
  });

  it("atualiza o nome", async () => {
    const { PATCH } = await import("./route");
    const res = await PATCH(
      patchRequest({ nome: "Silva & Associados" }),
      params()
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.conta.nome).toBe("Silva & Associados");
  });

  it("nunca desativa a conta controladora", async () => {
    buscarContaPorIdMock.mockResolvedValue({
      id: CONTA_ID,
      slug: "lideradv",
      nome: "LiderAdv",
      databaseUrlEnc: "enc",
      ativo: true,
      eContaControladora: true,
      prevbotApiKeyHash: null,
      createdAt: "2026-11-20T00:00:00.000Z",
    });

    const { PATCH } = await import("./route");
    const res = await PATCH(patchRequest({ ativo: false }), params());
    expect(res.status).toBe(400);
    expect(atualizarContaMock).not.toHaveBeenCalled();
  });

  it("400 se não há nada pra atualizar", async () => {
    const { PATCH } = await import("./route");
    const res = await PATCH(patchRequest({}), params());
    expect(res.status).toBe(400);
    expect(atualizarContaMock).not.toHaveBeenCalled();
  });
});
