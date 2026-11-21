import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/contas-admin-auth", () => ({
  verifyContasAdminToken: vi.fn((token: string) => token === "token-valido"),
}));

const criarContaMock = vi.fn();
const listarTodasContasMock = vi.fn();
const atualizarContaMock = vi.fn();
const buscarContaPorSlugMock = vi.fn();
const buscarContaPorIdMock = vi.fn();

vi.mock("@/lib/contas-db", () => ({
  criarConta: criarContaMock,
  listarTodasContas: listarTodasContasMock,
  atualizarConta: atualizarContaMock,
  buscarContaPorSlug: buscarContaPorSlugMock,
  buscarContaPorId: buscarContaPorIdMock,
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
// comConta e comContaEmProvisionamento aqui replicam fielmente o
// comportamento real de src/lib/db.ts, em vez de um passthrough puro
// ((_id, fn) => fn()) — achado C1 da revisão final: foi exatamente esse
// passthrough que deixou passar, sem nenhum teste pegar, a conta nova
// (ativo=false por design, ver route.ts) estourando em
// ContaInvalidaOuInativaError toda vez que o provisionamento chamava
// comConta. comConta real checa `ativo`; comContaEmProvisionamento (achado
// C1, única função nova em db.ts) checa só que a conta existe.
vi.mock("@/lib/db", () => ({
  default: sqlMock,
  comConta: async (contaId: string, fn: () => unknown) => {
    const conta = await buscarContaPorIdMock(contaId);
    if (!conta || !conta.ativo) {
      throw new Error("conta inválida ou inativa");
    }
    return fn();
  },
  comContaEmProvisionamento: async (contaId: string, fn: () => unknown) => {
    const conta = await buscarContaPorIdMock(contaId);
    if (!conta) {
      throw new Error("conta não encontrada (provisionamento)");
    }
    return fn();
  },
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
    // ativo:false — reflete o que criarConta() REALMENTE devolve pra uma
    // conta recém-criada (route.ts passa `ativo: false` explícito, achado
    // C1 da revisão final). buscarContaPorIdMock (usado pelo comConta/
    // comContaEmProvisionamento mockados acima) também devolve ativo:false
    // por padrão aqui — é essa conta, ainda não ativada, que
    // comContaEmProvisionamento precisa aceitar (só checa existência) e
    // que comConta precisa recusar (checa ativo).
    criarContaMock.mockResolvedValue({
      id: CONTA_ID,
      slug: "silva-advogados",
      nome: "Silva Advogados",
      databaseUrlEnc: "enc",
      ativo: false,
      eContaControladora: false,
      prevbotApiKeyHash: "hash",
      createdAt: "2026-11-20T00:00:00.000Z",
    });
    buscarContaPorIdMock.mockResolvedValue({
      id: CONTA_ID,
      slug: "silva-advogados",
      nome: "Silva Advogados",
      databaseUrlEnc: "enc",
      ativo: false,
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

    // Achado C1 da revisão final: a conta usada aqui (buscarContaPorIdMock,
    // ver beforeEach) é ativo=false — a mesma situação real de toda conta
    // em provisionamento. Sem comContaEmProvisionamento (e com o mock de
    // comConta/comContaEmProvisionamento acima replicando fielmente a
    // checagem real de ativo, em vez de um passthrough), rodarMigrations
    // NUNCA seria chamado — a chamada lançaria antes disso. Esta asserção é
    // a prova direta de que a migração roda de verdade durante o
    // provisionamento.
    expect(rodarMigrationsMock).toHaveBeenCalledTimes(1);

    // os três INSERTs em usuarios/escritorio_config (admin da firma,
    // usuário de suporte, achado I2) — todos dentro da mesma conta
    // ativo=false, via comContaEmProvisionamento.
    expect(sqlMock).toHaveBeenCalledTimes(3);
    const corpoChamadas = sqlMock.mock.calls.map((c) => c[0].join("?"));
    expect(corpoChamadas.some((s) => s.includes("Administrador(a)"))).toBe(
      true
    );
    expect(corpoChamadas.some((s) => s.includes("e_suporte"))).toBe(true);
    // Achado I2 da revisão final: linha inicial de escritorio_config —
    // sem ela, getEscritorioConfig() cairia no fallback hardcoded "Advocacia
    // Orlando Martins" pro nome da firma nova.
    expect(corpoChamadas.some((s) => s.includes("escritorio_config"))).toBe(
      true
    );

    // Achado C2 da revisão final: o usuário sintético de suporte precisa
    // nascer ativo=true (ver session.test.ts pra prova, via a checagem
    // REAL de getSession(), de que ativo=false faria "entrar como" cair
    // logo na primeira chamada de getSession() depois do createSession).
    // Checa o literal de verdade usado no INSERT, não um valor assumido.
    const chamadaSuporte = corpoChamadas.find((s) => s.includes("e_suporte"));
    expect(chamadaSuporte).toMatch(/,\s*true,\s*true\)/);
  });

  // Achado C1 da revisão final do branch inteiro, isolado num teste próprio
  // (além da asserção já incluída no teste de "caminho de sucesso" acima):
  // prova, de forma direta e nomeada, que o provisionamento de uma conta
  // nova — que É ativo=false o tempo todo até o atualizarConta final —
  // efetivamente executa rodarMigrations. Contra o route.ts de ANTES deste
  // fix (que chamava comConta, não comContaEmProvisionamento, pras duas
  // chamadas dentro do try), este teste falha: comConta (mockado acima
  // pra replicar fielmente a checagem real de `ativo`) lançaria antes de
  // rodarMigrationsMock ser chamado nenhuma vez.
  it("C1: a conta provisionada é ativo=false o tempo todo, e rodarMigrations MESMO ASSIM é executado (via comContaEmProvisionamento, nunca comConta)", async () => {
    rodarMigrationsMock.mockResolvedValue([
      { name: "crm_leads.contrato_id", ok: true },
    ]);

    const { POST } = await import("./route");
    const res = await POST(
      postRequest({ slug: "silva-advogados", nome: "Silva Advogados" })
    );

    expect(rodarMigrationsMock).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(201);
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
    // saudeDaConta (route.ts) chama comConta(contaId, ...) — o mock de
    // comConta acima (fiel ao real) checa `ativo` via buscarContaPorIdMock;
    // aqui a conta já é ativa (cenário normal de GET, diferente do
    // provisionamento testado no describe acima).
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
  });

  it("rejeita sem token", async () => {
    const { GET } = await import("./route");
    const res = await GET(new Request("http://localhost/api/contas-admin"));
    expect(res.status).toBe(401);
  });

  it("lista contas ativas sem expor database_url_enc/prevbot_api_key_hash", async () => {
    listarTodasContasMock.mockResolvedValue([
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
    listarTodasContasMock.mockResolvedValue([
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
    listarTodasContasMock.mockResolvedValue([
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
