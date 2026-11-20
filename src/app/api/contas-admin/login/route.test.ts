import { describe, it, expect, vi, beforeEach } from "vitest";

const signContasAdminTokenMock = vi.fn(() => "token-assinado");
vi.mock("@/lib/contas-admin-auth", () => ({
  signContasAdminToken: signContasAdminTokenMock,
}));

function req(key: unknown) {
  return new Request("http://localhost/api/contas-admin/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key }),
  });
}

describe("POST /api/contas-admin/login", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
});
