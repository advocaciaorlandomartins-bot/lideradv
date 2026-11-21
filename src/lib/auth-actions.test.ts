import { describe, it, expect, vi, beforeEach } from "vitest";
import crypto from "crypto";

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => ({ get: () => null })),
}));

const sqlMock = vi.fn();
const comContaMock = vi.fn((_id: string, fn: () => unknown) => fn());
vi.mock("./db", () => ({
  default: sqlMock,
  comConta: comContaMock,
}));

const buscarContaControladoraMock = vi.fn();
const buscarContaPorSlugMock = vi.fn();
vi.mock("./contas-db", () => ({
  buscarContaControladora: buscarContaControladoraMock,
  buscarContaPorSlug: buscarContaPorSlugMock,
}));

const createSessionMock = vi.fn();
vi.mock("./session", () => ({
  createSession: createSessionMock,
  destroySession: vi.fn(),
  getSession: vi.fn(),
}));

vi.mock("./audit", () => ({ logAction: vi.fn() }));
vi.mock("./email", () => ({ enviarEmailResetSenha: vi.fn() }));

const registrarLoginFalhoMock = vi.fn();
vi.mock("./rate-limit", () => ({
  registroRateLimitExcedido: vi.fn(async () => false),
  loginRateLimitExcedido: vi.fn(async () => false),
  registrarLoginFalho: registrarLoginFalhoMock,
}));

const CONTA_ID = "11111111-1111-1111-1111-111111111111";

function hashSenha(senha: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(senha, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

function formData(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

// Achado C2 da revisão final, self-review do fix: a rejeição de
// e_suporte=true em loginAction precisa ser uma camada INDEPENDENTE,
// adicional à senha aleatória de 32 bytes ser inadivinhável — nunca um
// substituto dela. Este teste simula o cenário hipotético em que a senha
// do usuário de suporte fosse, de algum jeito, conhecida (um hash real,
// verificável, da senha usada no próprio teste) — mesmo assim, o login
// precisa ser rejeitado, SÓ por e_suporte=true.
describe("loginAction — rejeita o usuário sintético de suporte (achado C2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    buscarContaControladoraMock.mockResolvedValue({
      id: CONTA_ID,
      slug: "orlando",
      nome: "Orlando Martins Advocacia",
      ativo: true,
      eContaControladora: true,
      databaseUrlEnc: "enc",
      prevbotApiKeyHash: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
  });

  it("rejeita o login mesmo com a senha CERTA — a checagem de e_suporte é independente da senha ser inadivinhável", async () => {
    const senhaConhecida = "senha-hipoteticamente-exposta";
    sqlMock.mockResolvedValueOnce([
      {
        id: "suporte-id",
        login: "suporte-lideradv",
        nome: "Suporte LiderAdv",
        categoria: "Administrador(a)",
        senha_hash: hashSenha(senhaConhecida),
        ativo: true, // ativo=true depois do fix de C2
        validade: null,
        permissoes: null,
        e_suporte: true,
      },
    ]);

    const { loginAction } = await import("./auth-actions");
    const resultado = await loginAction(
      null,
      formData({ login: "suporte-lideradv", senha: senhaConhecida })
    );

    expect(resultado).toEqual({ error: "Login ou senha incorretos." });
    expect(createSessionMock).not.toHaveBeenCalled();
  });

  it("rejeita o login com senha errada também (e_suporte bloqueia incondicionalmente, não só quando a senha bateria)", async () => {
    sqlMock.mockResolvedValueOnce([
      {
        id: "suporte-id",
        login: "suporte-lideradv",
        nome: "Suporte LiderAdv",
        categoria: "Administrador(a)",
        senha_hash: hashSenha("outra-senha-qualquer"),
        ativo: true,
        validade: null,
        permissoes: null,
        e_suporte: true,
      },
    ]);

    const { loginAction } = await import("./auth-actions");
    const resultado = await loginAction(
      null,
      formData({ login: "suporte-lideradv", senha: "senha-errada" })
    );

    expect(resultado).toEqual({ error: "Login ou senha incorretos." });
    expect(createSessionMock).not.toHaveBeenCalled();
  });

  it("login normal (e_suporte=false/ausente) com senha certa continua funcionando — o fix não bloqueia usuário real nenhum", async () => {
    const senha = "senha-correta-do-usuario-real";
    sqlMock
      .mockResolvedValueOnce([
        {
          id: "usuario-real-id",
          login: "advogado@escritorio.com",
          nome: "Advogado Real",
          categoria: "Advogado(a)",
          senha_hash: hashSenha(senha),
          ativo: true,
          validade: null,
          permissoes: null,
          e_suporte: false,
        },
      ])
      // updates (ultimo_acesso) depois do login bem-sucedido
      .mockResolvedValue([]);

    const { loginAction } = await import("./auth-actions");
    await loginAction(
      null,
      formData({ login: "advogado@escritorio.com", senha })
    );

    expect(createSessionMock).toHaveBeenCalledTimes(1);
    expect(createSessionMock).toHaveBeenCalledWith(
      expect.objectContaining({ login: "advogado@escritorio.com" })
    );
  });
});
