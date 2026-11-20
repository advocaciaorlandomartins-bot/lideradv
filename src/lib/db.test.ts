import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));
vi.mock("./contas-db");
vi.mock("./session-cookie");

import { cookies, headers } from "next/headers";
import { buscarContaPorId } from "./contas-db";
import { verifySessionCookie } from "./session-cookie";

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

  it("duas chamadas comConta concorrentes nunca se misturam", async () => {
    const { comConta, contaIdAtual } = await import("./db");
    vi.mocked(buscarContaPorId).mockImplementation(
      async (id: string) => ({ id, ativo: true }) as any
    );
    const [a, b] = await Promise.all([
      comConta("conta-A", async () => {
        await new Promise((r) => setTimeout(r, 10));
        return contaIdAtual();
      }),
      comConta("conta-B", async () => contaIdAtual()),
    ]);
    expect(a).toBe("conta-A");
    expect(b).toBe("conta-B");
  });
});
