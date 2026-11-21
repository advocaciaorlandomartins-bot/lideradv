import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/contas-admin-auth", () => ({
  verifyContasAdminToken: vi.fn((token: string) => token === "token-valido"),
}));

const criarContaMock = vi.fn();
const listarContasAtivasMock = vi.fn();
const atualizarContaMock = vi.fn();
const buscarContaPorSlugMock = vi.fn();

vi.mock("@/lib/contas-db", () => ({
  criarConta: criarContaMock,
  listarContasAtivas: listarContasAtivasMock,
  atualizarConta: atualizarContaMock,
  buscarContaPorSlug: buscarContaPorSlugMock,
}));

const criarBranchParaContaMock = vi.fn();
vi.mock("@/lib/neon-provisionamento", () => ({
  criarBranchParaConta: criarBranchParaContaMock,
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

const rodarMigrationsMock = vi.fn();
vi.mock("@/lib/migrations-lideradv", () => ({
  rodarMigrations: rodarMigrationsMock,
}));

const CONTA_ID = "11111111-1111-1111-1111-111111111111";

function postRequest(body: unknown, token = "token-valido") {
  return new Request("http://localhost/api/contas-admin", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/contas-admin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    criarBranchParaContaMock.mockResolvedValue({
      branchId: "br-novo",
      databaseUrl: "postgresql://nova",
    });
    buscarContaPorSlugMock.mockResolvedValue(null);
    criarContaMock.mockResolvedValue({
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
      nome: "Silva Advogados",
      databaseUrlEnc: "enc",
      ativo: campos.ativo ?? true,
      eContaControladora: false,
      prevbotApiKeyHash: "hash",
      createdAt: "2026-11-20T00:00:00.000Z",
    }));
  });

  it("rejeita sem token válido", async () => {
    const { POST } = await import("./route");
    const res = await POST(
      postRequest({ slug: "x", nome: "X" }, "chave-errada")
    );
    expect(res.status).toBe(401);
    expect(criarBranchParaContaMock).not.toHaveBeenCalled();
  });

  it("caminho de sucesso: ativa a conta só depois de migrations + 2 usuários criados", async () => {
    rodarMigrationsMock.mockResolvedValue([
      { name: "crm_leads.contrato_id", ok: true },
    ]);

    const { POST } = await import("./route");
    const res = await POST(
      postRequest({ slug: "silva-advogados", nome: "Silva Advogados" })
    );
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.conta.ativo).toBe(true);
    expect(json.adminLogin).toBe("silva-advogados");
    expect(typeof json.senhaTemporaria).toBe("string");
    expect(json.senhaTemporaria.length).toBeGreaterThan(0);
    // chave PrevBot em texto puro, só nesta resposta
    expect(json.prevbotApiKey).toMatch(/^[0-9a-f]{64}$/);

    // ativo:false foi passado direto no INSERT (criarConta) — nunca existiu
    // uma linha ativo=true, nem por um instante. atualizarConta só é
    // chamado UMA vez, no final, pra virar ativo=true.
    expect(criarContaMock).toHaveBeenCalledWith(
      expect.objectContaining({ ativo: false })
    );
    expect(atualizarContaMock).toHaveBeenCalledTimes(1);
    expect(atualizarContaMock).toHaveBeenCalledWith(CONTA_ID, {
      ativo: true,
    });

    // os dois INSERTs em usuarios (admin da firma + usuário de suporte)
    expect(sqlMock).toHaveBeenCalledTimes(2);
    const corpoChamadas = sqlMock.mock.calls.map((c) => c[0].join("?"));
    expect(corpoChamadas.some((s) => s.includes("Administrador(a)"))).toBe(
      true
    );
    expect(corpoChamadas.some((s) => s.includes("e_suporte"))).toBe(true);
  });

  it("falha parcial (migration quebra): conta fica ativo=false, nunca chega a criar usuário nem a reativar", async () => {
    rodarMigrationsMock.mockRejectedValue(new Error("conexão caiu"));

    const { POST } = await import("./route");
    const res = await POST(
      postRequest({ slug: "silva-advogados", nome: "Silva Advogados" })
    );
    const json = await res.json();

    expect(res.status).toBe(500);
    expect(json.contaId).toBe(CONTA_ID);
    expect(json.slug).toBe("silva-advogados");
    expect(String(json.detalhe)).toContain("conexão caiu");

    // a linha já nasceu ativo=false (passado direto pro criarConta) —
    // atualizarConta nunca precisa ser chamado pra fechar nada, e nunca é
    // chamado pra reabrir (ativo=true)
    expect(atualizarContaMock).not.toHaveBeenCalled();

    // nenhum usuário chegou a ser criado
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it("falha parcial (uma migration individual reporta ok:false): mesmo resultado — ativo=false, sem usuários", async () => {
    rodarMigrationsMock.mockResolvedValue([
      { name: "crm_leads.contrato_id", ok: true },
      { name: "password_reset_tokens", ok: false, error: "permissão negada" },
    ]);

    const { POST } = await import("./route");
    const res = await POST(
      postRequest({ slug: "silva-advogados", nome: "Silva Advogados" })
    );
    const json = await res.json();

    expect(res.status).toBe(500);
    expect(json.contaId).toBe(CONTA_ID);
    expect(String(json.detalhe)).toContain("password_reset_tokens");
    expect(atualizarContaMock).not.toHaveBeenCalled();
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it("branch Neon criado mas criarConta falha: erro devolve branchId + slug pra inspeção manual", async () => {
    criarContaMock.mockRejectedValue(new Error("conexão com o banco caiu"));

    const { POST } = await import("./route");
    const res = await POST(
      postRequest({ slug: "silva-advogados", nome: "Silva Advogados" })
    );
    const json = await res.json();

    expect(res.status).toBe(500);
    expect(json.branchId).toBe("br-novo");
    expect(json.slug).toBe("silva-advogados");
    expect(String(json.error)).toContain("conexão com o banco caiu");
    expect(atualizarContaMock).not.toHaveBeenCalled();
  });

  it("recusa slug já existente (inativo) e devolve o id pra inspeção, sem tocar no Neon", async () => {
    buscarContaPorSlugMock.mockResolvedValue({
      id: CONTA_ID,
      slug: "silva-advogados",
      nome: "Silva Advogados",
      databaseUrlEnc: "enc",
      ativo: false,
      eContaControladora: false,
      prevbotApiKeyHash: null,
      createdAt: "2026-11-20T00:00:00.000Z",
    });

    const { POST } = await import("./route");
    const res = await POST(
      postRequest({ slug: "silva-advogados", nome: "Silva Advogados" })
    );
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(json.contaId).toBe(CONTA_ID);
    expect(json.ativo).toBe(false);
    expect(criarBranchParaContaMock).not.toHaveBeenCalled();
  });

  it("rejeita slug em formato inválido", async () => {
    const { POST } = await import("./route");
    const res = await POST(
      postRequest({ slug: "Silva Advogados!", nome: "Silva Advogados" })
    );
    expect(res.status).toBe(400);
    expect(buscarContaPorSlugMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/contas-admin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejeita sem token", async () => {
    const { GET } = await import("./route");
    const res = await GET(new Request("http://localhost/api/contas-admin"));
    expect(res.status).toBe(401);
  });

  it("lista contas ativas sem expor database_url_enc/prevbot_api_key_hash", async () => {
    listarContasAtivasMock.mockResolvedValue([
      {
        id: CONTA_ID,
        slug: "silva-advogados",
        nome: "Silva Advogados",
        databaseUrlEnc: "segredo-cifrado",
        ativo: true,
        eContaControladora: false,
        prevbotApiKeyHash: "hash-secreto",
        createdAt: "2026-11-20T00:00:00.000Z",
      },
    ]);

    const { GET } = await import("./route");
    const res = await GET(
      new Request("http://localhost/api/contas-admin", {
        headers: { authorization: "Bearer token-valido" },
      })
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.contas).toHaveLength(1);
    expect(json.contas[0].slug).toBe("silva-advogados");
    expect(JSON.stringify(json)).not.toContain("segredo-cifrado");
    expect(JSON.stringify(json)).not.toContain("hash-secreto");
  });

  it("inclui saúde básica (colaboradores/clientes) por conta, sem derrubar a listagem se uma conta falhar", async () => {
    listarContasAtivasMock.mockResolvedValue([
      {
        id: CONTA_ID,
        slug: "silva-advogados",
        nome: "Silva Advogados",
        databaseUrlEnc: "enc",
        ativo: true,
        eContaControladora: false,
        prevbotApiKeyHash: "hash",
        createdAt: "2026-11-20T00:00:00.000Z",
      },
    ]);
    sqlMock
      .mockResolvedValueOnce([{ n: 3 }]) // colaboradores
      .mockResolvedValueOnce([{ n: 7 }]); // clientes

    const { GET } = await import("./route");
    const res = await GET(
      new Request("http://localhost/api/contas-admin", {
        headers: { authorization: "Bearer token-valido" },
      })
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.contas[0].saude).toEqual({
      ok: true,
      colaboradores: 3,
      clientes: 7,
    });
  });

  it("marca saude.ok=false (sem derrubar a resposta) se a conta estiver inacessível", async () => {
    listarContasAtivasMock.mockResolvedValue([
      {
        id: CONTA_ID,
        slug: "silva-advogados",
        nome: "Silva Advogados",
        databaseUrlEnc: "enc",
        ativo: true,
        eContaControladora: false,
        prevbotApiKeyHash: "hash",
        createdAt: "2026-11-20T00:00:00.000Z",
      },
    ]);
    sqlMock.mockRejectedValue(new Error("conexão caiu"));

    const { GET } = await import("./route");
    const res = await GET(
      new Request("http://localhost/api/contas-admin", {
        headers: { authorization: "Bearer token-valido" },
      })
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.contas[0].saude.ok).toBe(false);
    expect(json.contas[0].saude.erro).toContain("conexão caiu");
  });
});
