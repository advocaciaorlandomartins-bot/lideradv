import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));
vi.mock("./contas-db");
vi.mock("./session-cookie");
vi.mock("./integracoes-jwt");
// decifrar/neon mockados (achado de revisão): os 6 testes originais nunca
// chamavam sql()/sql.query() de verdade, então a garantia central deste
// arquivo — conta A nunca alcança o client Neon de conta B — ficava sem
// teste. decifrar aqui é uma transformação determinística e inspecionável
// (não a cifra real), só pra poder rastrear, no teste, de qual
// databaseUrlEnc/contaId um client Neon mockado se originou.
vi.mock("./contas-crypto", () => ({
  decifrar: vi.fn((enc: string) => enc.replace(/^enc-/, "conn-")),
}));
vi.mock("@neondatabase/serverless", () => ({
  neon: vi.fn((connectionString: string) => {
    const cliente = vi.fn(async () => [{ origem: connectionString }]);
    (cliente as unknown as { query: unknown }).query = vi.fn(async () => [
      { origem: connectionString },
    ]);
    return cliente;
  }),
}));

import { cookies, headers } from "next/headers";
import { buscarContaPorId } from "./contas-db";
import { verifySessionCookie } from "./session-cookie";
import { jwtVerify } from "./integracoes-jwt";
import { neon } from "@neondatabase/serverless";

describe("db — resolução de conta", () => {
  beforeEach(() => vi.resetAllMocks());

  it("usa o override de comConta quando presente, ignorando cookie", async () => {
    const { comConta, contaIdAtual } = await import("./db");
    vi.mocked(buscarContaPorId).mockResolvedValue({
      id: "conta-override",
      ativo: true,
    } as any);
    await comConta("conta-override", async () => {
      expect(await contaIdAtual()).toBe("conta-override");
    });
  });

  it("resolve pelo cookie de sessão quando não há override", async () => {
    const { contaIdAtual } = await import("./db");
    vi.mocked(cookies).mockResolvedValue({
      get: () => ({ value: "token-valido" }),
    } as any);
    vi.mocked(headers).mockResolvedValue({ get: () => null } as any);
    vi.mocked(verifySessionCookie).mockReturnValue({
      id: "u1",
      login: "x",
      contaId: "conta-cookie",
      exp: 9e9,
    });
    vi.mocked(buscarContaPorId).mockResolvedValue({
      id: "conta-cookie",
      ativo: true,
    } as any);
    expect(await contaIdAtual()).toBe("conta-cookie");
  });

  it("lança erro claro sem override, sem cookie válido e sem bearer token", async () => {
    const { contaIdAtual } = await import("./db");
    vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as any);
    vi.mocked(headers).mockResolvedValue({ get: () => null } as any);
    await expect(contaIdAtual()).rejects.toThrow();
  });

  it("recusa conta com ativo=false mesmo com cookie válido", async () => {
    const { contaIdAtual } = await import("./db");
    vi.mocked(cookies).mockResolvedValue({
      get: () => ({ value: "token-valido" }),
    } as any);
    vi.mocked(headers).mockResolvedValue({ get: () => null } as any);
    vi.mocked(verifySessionCookie).mockReturnValue({
      id: "u1",
      login: "x",
      contaId: "conta-inativa",
      exp: 9e9,
    });
    vi.mocked(buscarContaPorId).mockResolvedValue({
      id: "conta-inativa",
      ativo: false,
    } as any);
    await expect(contaIdAtual()).rejects.toThrow();
  });

  it("comConta recusa conta inativa mesmo quando o chamador não checou antes", async () => {
    const { comConta } = await import("./db");
    vi.mocked(buscarContaPorId).mockResolvedValue({
      id: "conta-x",
      ativo: false,
    } as any);
    await expect(
      comConta("conta-x", async () => "nunca deveria rodar")
    ).rejects.toThrow();
  });

  // Achado C1 da revisão final: comContaEmProvisionamento é a variante
  // estreita de comConta pra provisionamento (route.ts) — testada aqui
  // direto contra a função REAL (não mockada), confirmando o contrato
  // exato que o fix exige: roda fn() pra uma conta que EXISTE, mesmo
  // ativo=false (diferente de comConta, testado acima), e lança se a
  // conta nem existir.
  it("comContaEmProvisionamento RODA fn() pra uma conta ativo=false, desde que ela exista", async () => {
    const { comContaEmProvisionamento, contaIdAtual } = await import("./db");
    vi.mocked(buscarContaPorId).mockResolvedValue({
      id: "conta-em-provisionamento",
      ativo: false,
    } as any);
    const resultado = await comContaEmProvisionamento(
      "conta-em-provisionamento",
      async () => contaIdAtual()
    );
    expect(resultado).toBe("conta-em-provisionamento");
  });

  it("comContaEmProvisionamento lança se a conta não existir — nunca roda fn()", async () => {
    const { comContaEmProvisionamento } = await import("./db");
    vi.mocked(buscarContaPorId).mockResolvedValue(null);
    const fnMock = vi.fn(async () => "nunca deveria rodar");
    await expect(
      comContaEmProvisionamento("conta-inexistente", fnMock)
    ).rejects.toThrow();
    expect(fnMock).not.toHaveBeenCalled();
  });

  it("resolve pelo bearer token quando não há cookie nem override", async () => {
    const { contaIdAtual } = await import("./db");
    vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as any);
    vi.mocked(headers).mockResolvedValue({
      get: (nome: string) =>
        nome === "authorization" ? "Bearer token-valido" : null,
    } as any);
    vi.mocked(jwtVerify).mockReturnValue({ contaId: "conta-bearer" } as any);
    vi.mocked(buscarContaPorId).mockResolvedValue({
      id: "conta-bearer",
      ativo: true,
    } as any);
    expect(await contaIdAtual()).toBe("conta-bearer");
  });

  // Fortalecido (achado de revisão): a versão original só suspendia o lado
  // "conta-A" (setTimeout de 10ms) enquanto "conta-B" resolvia na hora, sem
  // nunca existir um momento em que as duas chamadas estivessem REALMENTE
  // suspensas ao mesmo tempo — uma implementação ingênua (uma variável de
  // módulo comum, "salva o valor anterior / restaura no finally", em vez de
  // AsyncLocalStorage) passa nessa versão por coincidência, porque nunca há
  // dois overrides concorrentes de verdade se atropelando. Esta versão usa
  // duas promises controladas manualmente pra garantir que as duas chamadas
  // fiquem genuinamente suspensas ao mesmo tempo, e libera a que entrou
  // DEPOIS primeiro (ordem não-LIFO) — a ordem exata que faz o
  // "restaura o valor anterior" de uma variável global ingênua pisar no
  // valor de quem ainda está suspenso. Contra a implementação real (ALS),
  // cada chamada mantém seu próprio contaId independente da ordem de
  // liberação.
  it("duas chamadas comConta concorrentes nunca se misturam", async () => {
    const { comConta, contaIdAtual } = await import("./db");
    vi.mocked(buscarContaPorId).mockImplementation(
      async (id: string) => ({ id, ativo: true }) as any
    );

    let liberarA!: () => void;
    let liberarB!: () => void;
    const esperaA = new Promise<void>((r) => (liberarA = r));
    const esperaB = new Promise<void>((r) => (liberarB = r));

    const promessaA = comConta("conta-A", async () => {
      await esperaA;
      return contaIdAtual();
    });
    const promessaB = comConta("conta-B", async () => {
      await esperaB;
      return contaIdAtual();
    });

    // Drena a fila de microtasks — as duas chamadas já entraram no
    // override e estão igualmente suspensas aguardando sua própria
    // liberação (nenhuma "na frente" da outra).
    await new Promise((r) => setTimeout(r, 0));
    // Libera A primeiro (a que entrou primeiro) — ver nota acima.
    liberarA();
    await new Promise((r) => setTimeout(r, 0));
    liberarB();

    const [a, b] = await Promise.all([promessaA, promessaB]);
    expect(a).toBe("conta-A");
    expect(b).toBe("conta-B");
  });
});

// Achado de revisão: nenhum dos testes acima chama sql()/sql.query() de
// verdade — a garantia central deste arquivo (o client Neon resolvido pra
// uma conta nunca é usado a serviço de outra) ficava sem cobertura. Os 3
// testes abaixo exercitam a cadeia completa comConta -> resolverContaAtual
// -> obterCliente -> clienteParaConta -> neon(decifrar(...)), com neon()
// mockado de um jeito que permite rastrear de qual contaId cada client
// mockado se originou.
describe("db — client Neon por conta (sql / sql.query)", () => {
  beforeEach(() => vi.resetAllMocks());

  it("comConta('conta-A') e comConta('conta-B') alcançam clients Neon diferentes — nunca cruzam", async () => {
    const { comConta } = await import("./db");
    const sqlDb = (await import("./db")).default;
    vi.mocked(buscarContaPorId).mockImplementation(
      async (id: string) =>
        ({ id, ativo: true, databaseUrlEnc: `enc-${id}` }) as any
    );

    const resultadoA = await comConta("conta-cross-a", () => sqlDb`SELECT 1`);
    const resultadoB = await comConta("conta-cross-b", () => sqlDb`SELECT 1`);

    expect((resultadoA as any)[0].origem).toBe("conn-conta-cross-a");
    expect((resultadoB as any)[0].origem).toBe("conn-conta-cross-b");
  });

  it("decifrar + neon só rodam uma vez por conta — o client cacheado é reaproveitado", async () => {
    const { comConta } = await import("./db");
    const sqlDb = (await import("./db")).default;
    vi.mocked(buscarContaPorId).mockImplementation(
      async (id: string) =>
        ({ id, ativo: true, databaseUrlEnc: `enc-${id}` }) as any
    );

    await comConta("conta-cache-unica", async () => {
      await sqlDb`SELECT 1`;
      await sqlDb`SELECT 2`;
    });

    expect(vi.mocked(neon)).toHaveBeenCalledTimes(1);
  });
});
