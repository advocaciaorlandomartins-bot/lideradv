import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
// after() só importa quem recebe o callback — não precisamos que ele
// de fato rode (o cenário de ultimo_acesso "recente" abaixo já evita isso
// na prática, mas mockamos mesmo assim por clareza/segurança).
vi.mock("next/server", () => ({ after: vi.fn() }));

const sqlMock = vi.fn();
vi.mock("./db", () => ({
  default: sqlMock,
  comConta: vi.fn((_id: string, fn: () => unknown) => fn()),
}));

const verifySessionCookieMock = vi.fn();
vi.mock("./session-cookie", () => ({
  verifySessionCookie: verifySessionCookieMock,
  signSessionCookie: vi.fn(),
}));

import { cookies } from "next/headers";

const COOKIE = "adv_session";
const SUPORTE_ID = "33333333-3333-3333-3333-333333333333";
const CONTA_ID = "11111111-1111-1111-1111-111111111111";

function mockCookieJar(token: string) {
  vi.mocked(cookies).mockResolvedValue({
    get: (nome: string) => (nome === COOKIE ? { value: token } : undefined),
  } as unknown as Awaited<ReturnType<typeof cookies>>);
}

// Achado C2 da revisão final do branch inteiro, independentemente
// re-verificado pelo controller lendo o código atual: route.ts
// (criarUsuariosIniciais) criava o usuário sintético de suporte com
// ativo=false, especificamente pra bloquear login normal — mas getSession()
// (este arquivo) rejeita incondicionalmente qualquer row.ativo === false,
// pra QUALQUER usuário, de propósito (é o que derruba na hora alguém
// desativado no meio de uma sessão válida). O resultado: a PRIMEIRA
// chamada a getSession() depois de "entrar como" (o próprio layout de
// /dashboard, logo na navegação que o botão dispara) via createSession já
// tratava a sessão recém-emitida como inexistente.
//
// Os dois testes abaixo chamam a função REAL getSession() (não mockada) —
// só cookies()/sql()/session-cookie são mockados, como dependências de
// I/O — exercitando a checagem de ativo de verdade, exatamente como o
// brief da Task 14 exige pra C1/C2. O primeiro prova o estado ANTES do fix
// de C2 (ativo=false, criado por route.ts antes da correção): sessão
// rejeitada — o bug. O segundo prova o estado DEPOIS do fix (ativo=true,
// route.ts corrigido): sessão aceita. getSession() em si NÃO muda neste
// fix (seu comportamento de rejeitar ativo=false é correto e intencional,
// usado por todo o resto do sistema) — o que muda é o valor que route.ts
// grava; ver a asserção equivalente em route.test.ts ("caminho de
// sucesso"), que checa o literal real do INSERT.
describe("getSession — usuário sintético de suporte ('entrar como', achado C2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    verifySessionCookieMock.mockReturnValue({
      id: SUPORTE_ID,
      login: "suporte-lideradv",
      contaId: CONTA_ID,
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    mockCookieJar("cookie-valido");
  });

  it("(prova do bug) sessão é REJEITADA (null) quando o usuário de suporte está ativo=false — exatamente o que route.ts criava antes do fix de C2", async () => {
    sqlMock.mockResolvedValueOnce([
      {
        nome: "Suporte LiderAdv",
        categoria: "Administrador(a)",
        permissoes: null,
        ativo: false,
        ultimo_acesso: new Date().toISOString(),
      },
    ]);

    const { getSession } = await import("./session");
    const session = await getSession();

    expect(session).toBeNull();
  });

  it("(prova do fix) sessão é ACEITA quando o usuário de suporte está ativo=true — o valor que route.ts grava depois do fix de C2", async () => {
    sqlMock.mockResolvedValueOnce([
      {
        nome: "Suporte LiderAdv",
        categoria: "Administrador(a)",
        permissoes: null,
        ativo: true,
        ultimo_acesso: new Date().toISOString(),
      },
    ]);

    const { getSession } = await import("./session");
    const session = await getSession();

    expect(session).not.toBeNull();
    expect(session?.id).toBe(SUPORTE_ID);
    expect(session?.login).toBe("suporte-lideradv");
    expect(session?.contaId).toBe(CONTA_ID);
    expect(session?.categoria).toBe("Administrador(a)");
  });

  // getSession() precisa continuar rejeitando ativo=false pra QUALQUER
  // usuário normal, não só pro sintético de suporte — este fix não pode
  // afrouxar essa garantia geral (ver auth-actions.test.ts pra defesa em
  // profundidade adicional contra login normal do usuário de suporte).
  it("continua rejeitando ativo=false pra um usuário normal qualquer (garantia preexistente, não afrouxada por este fix)", async () => {
    verifySessionCookieMock.mockReturnValue({
      id: "usuario-normal-qualquer",
      login: "colaborador@escritorio.com",
      contaId: CONTA_ID,
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    sqlMock.mockResolvedValueOnce([
      {
        nome: "Colaborador Desativado",
        categoria: "Advogado(a)",
        permissoes: null,
        ativo: false,
        ultimo_acesso: new Date().toISOString(),
      },
    ]);

    const { getSession } = await import("./session");
    const session = await getSession();

    expect(session).toBeNull();
  });
});
