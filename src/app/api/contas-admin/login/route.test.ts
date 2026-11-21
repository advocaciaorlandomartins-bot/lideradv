import { describe, it, expect, vi, beforeEach } from "vitest";

const signContasAdminTokenMock = vi.fn(() => "token-assinado");
vi.mock("@/lib/contas-admin-auth", () => ({
  signContasAdminToken: signContasAdminTokenMock,
}));

function req(key: unknown, ip = "203.0.113.1") {
  return new Request("http://localhost/api/contas-admin/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": ip,
    },
    body: JSON.stringify({ key }),
  });
}

describe("POST /api/contas-admin/login", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Módulo reimportado do zero em cada teste — o contador de rate limit
    // é um Map em memória no nível do módulo; sem isso, tentativas de um
    // teste vazariam pro próximo (mesmo "unknown" IP, mesma janela de 15min).
    vi.resetModules();
    process.env.CONTAS_ADMIN_KEY = "chave-super-secreta";
  });

  it("emite token quando a chave confere", async () => {
    const { POST } = await import("./route");
    const res = await POST(req("chave-super-secreta"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.token).toBe("token-assinado");
  });

  it("rejeita chave errada", async () => {
    const { POST } = await import("./route");
    const res = await POST(req("chave-errada"));
    expect(res.status).toBe(401);
    expect(signContasAdminTokenMock).not.toHaveBeenCalled();
  });

  it("rejeita chave de tamanho diferente sem lançar", async () => {
    const { POST } = await import("./route");
    const res = await POST(req("x"));
    expect(res.status).toBe(401);
  });

  it("nega por padrão se CONTAS_ADMIN_KEY não estiver definida", async () => {
    delete process.env.CONTAS_ADMIN_KEY;
    const { POST } = await import("./route");
    const res = await POST(req("qualquer-coisa"));
    expect(res.status).toBe(401);
  });

  it("rate limit: bloqueia o IP depois de 5 tentativas (qualquer resultado) na mesma janela", async () => {
    const { POST } = await import("./route");
    for (let i = 0; i < 5; i++) {
      const res = await POST(req("chave-errada", "198.51.100.9"));
      expect(res.status).toBe(401);
    }
    // 6ª tentativa — mesmo com a chave CERTA, é bloqueada antes de checar a
    // chave: o limite conta a tentativa, não o resultado.
    const bloqueada = await POST(req("chave-super-secreta", "198.51.100.9"));
    expect(bloqueada.status).toBe(429);
    expect(signContasAdminTokenMock).not.toHaveBeenCalled();
  });

  it("rate limit: IPs diferentes têm contadores independentes", async () => {
    const { POST } = await import("./route");
    for (let i = 0; i < 5; i++) {
      await POST(req("chave-errada", "198.51.100.1"));
    }
    // outro IP, mesma janela — não deveria estar bloqueado
    const res = await POST(req("chave-super-secreta", "198.51.100.2"));
    expect(res.status).toBe(200);
  });
});
