import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/session", () => ({
  getSession: vi.fn().mockResolvedValue({ id: "u1" }),
}));
vi.mock("@/lib/feriados-db", () => ({
  getCalendario: vi.fn().mockResolvedValue([]),
}));

import { POST } from "./route";

describe("POST /api/prazos/calcular", () => {
  // O valor esperado aqui é "2027-03-05", não o "2027-03-08" literal do
  // brief da Task 4 — 2027-03-01 é segunda-feira e, pela convenção JÁ
  // implementada e testada em calcularPrazo (Task 1, dia de início conta
  // como dia 1: seg=dia1, ter=dia2, qua=dia3, qui=dia4, sex=dia5), 5 dias
  // úteis fecham em 05/03 (sexta), não em 08/03. Esta rota é um pass-through
  // literal pro motor (Step 3 do brief: "calcularPrazo({...body, calendario})"),
  // então qualquer divergência tem que ser resolvida no motor via Checkpoint A
  // (já aberto, ver progress.md — "dia 1 = início" ainda pendente de
  // confirmação jurídica do Orlando), nunca com um ajuste de +1 dia
  // inventado só nesta rota, o que decidiria essa questão jurídica sem
  // autorização. Ver nota no relatório da Task 4 sobre essa divergência.
  it("calcula e devolve dataFatal", async () => {
    const req = new Request("http://x/api/prazos/calcular", {
      method: "POST",
      body: JSON.stringify({
        inicio: "2027-03-01",
        dias: 5,
        modo: "uteis",
        suspenderRecesso: false,
      }),
    });
    const res = await POST(req);
    const json = await res.json();
    expect(json.dataFatal).toBe("2027-03-05");
  });

  it("recusa sem sessão", async () => {
    const { getSession } = await import("@/lib/session");
    vi.mocked(getSession).mockResolvedValueOnce(null as any);
    const req = new Request("http://x/api/prazos/calcular", {
      method: "POST",
      body: JSON.stringify({ inicio: "2027-03-01", dias: 5, modo: "uteis" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("recusa inicio em formato inválido", async () => {
    const req = new Request("http://x/api/prazos/calcular", {
      method: "POST",
      body: JSON.stringify({ inicio: "01/03/2027", dias: 5, modo: "uteis" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("recusa dias negativo", async () => {
    const req = new Request("http://x/api/prazos/calcular", {
      method: "POST",
      body: JSON.stringify({ inicio: "2027-03-01", dias: -1, modo: "uteis" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it.each([
    ["inicio com mês 13", { inicio: "2027-13-45", dias: 5 }],
    ["inicio 30/02", { inicio: "2027-02-30", dias: 5 }],
    ["dias acima de 3650", { inicio: "2027-03-01", dias: 3651 }],
  ])("recusa %s", async (_nome, extra) => {
    const req = new Request("http://x/api/prazos/calcular", {
      method: "POST",
      body: JSON.stringify({ modo: "uteis", ...extra }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("aceita dias exatamente no teto (3650)", async () => {
    const req = new Request("http://x/api/prazos/calcular", {
      method: "POST",
      body: JSON.stringify({
        inicio: "2027-03-01",
        dias: 3650,
        modo: "corridos",
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
  });
});
