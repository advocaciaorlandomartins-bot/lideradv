import { describe, it, expect, vi, beforeEach } from "vitest";

// Mesma indireção de closure usada em feriados-db.test.ts: o factory do
// vi.mock roda durante a importação estática de "./iris-tools" abaixo, que
// o ESM hoisteia por cima de qualquer `const` declarada aqui — ler
// `mockSql`/`mockGetCalendario` direto ("default: mockSql") daria TDZ.
const mockSql = vi.fn();
vi.mock("./db", () => ({ default: (...args: unknown[]) => mockSql(...args) }));

const mockGetCalendario = vi.fn();
vi.mock("./feriados-db", () => ({
  getCalendario: (...args: unknown[]) => mockGetCalendario(...args),
}));

import { executarFerramentaIris } from "./iris-tools";
import { calcularPrazo } from "./prazos/calcular-prazo";
import type { SessionUser } from "./session";

function fakeSession(): SessionUser {
  return {
    id: "u1",
    login: "tester",
    nome: "Tester",
    categoria: "administrador",
    contaId: "c1",
    permissoes: {
      controles: ["criar"],
      clientes: ["ver"],
      clientes_ver_todos: ["ver"],
    },
  } as unknown as SessionUser;
}

describe("executarFerramentaIris — calcular_e_criar_prazo", () => {
  beforeEach(() => {
    mockSql.mockReset();
    mockGetCalendario.mockReset();
  });

  it("calcular_e_criar_prazo chama o motor e cria um controle tipo=prazos", async () => {
    mockGetCalendario.mockResolvedValueOnce([]);
    mockSql
      .mockResolvedValueOnce([{ id: "cli1", name: "Maria Silva" }]) // buscarClientesPorNome
      .mockResolvedValueOnce([{ x: 1 }]) // podeAcessarCliente: cliente existe
      .mockResolvedValueOnce([]) // duplicata: nenhuma
      .mockResolvedValueOnce([{ id: "ctrl1" }]); // insert

    const result = await executarFerramentaIris(
      fakeSession(),
      "calcular_e_criar_prazo",
      {
        cliente_busca: "Maria",
        inicio: "2027-03-01",
        dias: "5",
        modo: "uteis",
        suspender_recesso: "false",
        descricao: "Prazo para recurso",
      }
    );
    const parsed = JSON.parse(result);

    // A asserção central: a data-limite gravada tem que ser EXATAMENTE o
    // que calcularPrazo (o motor determinístico) calcula pro mesmo input —
    // nunca um valor inventado pelo modelo/handler.
    const esperado = calcularPrazo({
      inicio: "2027-03-01",
      dias: 5,
      modo: "uteis",
      suspenderRecesso: false,
      calendario: [],
    });

    expect(parsed.ok).toBe(true);
    expect(parsed.data_evento).toBe(esperado.dataFatal);
    expect(parsed.controle_id).toBe("ctrl1");
    expect(parsed.cliente_id).toBe("cli1");

    // E vai pra coluna CERTA: em tipo='prazos', data_evento é a data-limite
    // que o resto do sistema lê; prazo_interno (meta interna) fica NULL.
    const [insertStrings, ...insertValores] = mockSql.mock.calls[3] as [
      TemplateStringsArray,
      ...unknown[],
    ];
    const insertSql = insertStrings.join("?");
    expect(insertSql).toMatch(
      /INSERT INTO controles \(tipo, data_evento, prazo_interno,/
    );
    expect(insertSql).toMatch(/VALUES \('prazos', \?::date, NULL,/);
    expect(insertValores[0]).toBe(esperado.dataFatal);
    expect(insertValores).not.toContain("2027-03-01");
  });

  it("detecta duplicata pela data-limite calculada (data_evento), igual criar_controle", async () => {
    mockGetCalendario.mockResolvedValueOnce([]);
    mockSql
      .mockResolvedValueOnce([{ id: "cli1", name: "Maria Silva" }])
      .mockResolvedValueOnce([{ x: 1 }])
      .mockResolvedValueOnce([{ id: "existente" }]); // duplicata encontrada

    const result = await executarFerramentaIris(
      fakeSession(),
      "calcular_e_criar_prazo",
      {
        cliente_busca: "Maria",
        inicio: "2027-03-01",
        dias: "5",
        modo: "uteis",
        suspender_recesso: "false",
        descricao: "Prazo para recurso",
      }
    );
    const parsed = JSON.parse(result);
    const esperado = calcularPrazo({
      inicio: "2027-03-01",
      dias: 5,
      modo: "uteis",
      suspenderRecesso: false,
      calendario: [],
    });

    expect(parsed.ok).toBe(false);
    expect(parsed.duplicataDetectada).toBe(true);
    const [, ...dupValores] = mockSql.mock.calls[2] as [
      TemplateStringsArray,
      ...unknown[],
    ];
    expect(dupValores).toContain(esperado.dataFatal);
    expect(mockSql).toHaveBeenCalledTimes(3); // não chegou a inserir
  });

  it.each([
    ["inicio impossível (mês 13)", { inicio: "2027-13-45", dias: "5" }],
    ["inicio impossível (30/02)", { inicio: "2027-02-30", dias: "5" }],
    ["dias acima do teto de 3650", { inicio: "2027-03-01", dias: "3651" }],
  ])("rejeita %s sem tocar no banco", async (_nome, extra) => {
    const result = await executarFerramentaIris(
      fakeSession(),
      "calcular_e_criar_prazo",
      {
        cliente_busca: "Maria",
        modo: "uteis",
        descricao: "Prazo para recurso",
        ...extra,
      }
    );
    expect(JSON.parse(result).ok).toBe(false);
    expect(mockSql).not.toHaveBeenCalled();
  });

  it("calcular_e_criar_prazo com conta sem nenhum feriado cadastrado ainda calcula e avisa, nunca trava", async () => {
    // conta nova: migration da Task 2 ainda não rodou nela, getCalendario
    // devolve [] (comportamento já garantido por feriados-db.ts).
    mockGetCalendario.mockResolvedValueOnce([]);
    mockSql
      .mockResolvedValueOnce([{ id: "cli1", name: "Maria Silva" }])
      .mockResolvedValueOnce([{ x: 1 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "ctrl2" }]);

    const result = await executarFerramentaIris(
      fakeSession(),
      "calcular_e_criar_prazo",
      {
        cliente_busca: "Maria",
        inicio: "2027-03-01",
        dias: "5",
        modo: "corridos",
        descricao: "Prazo INSS",
      }
    );
    const parsed = JSON.parse(result);

    expect(parsed.ok).toBe(true);
    expect(Array.isArray(parsed.avisos)).toBe(true);
  });

  it("nunca aceita uma data literal de prazo_interno vinda do modelo — só inicio+dias+modo", async () => {
    // Mesmo que o "modelo" tente mandar um prazo_interno/data_evento
    // direto (campo que nem existe no input_schema desta ferramenta), o
    // handler ignora esse campo por completo: a data final só pode vir do
    // cálculo determinístico sobre inicio/dias/modo.
    mockGetCalendario.mockResolvedValueOnce([]);
    mockSql
      .mockResolvedValueOnce([{ id: "cli1", name: "Maria Silva" }])
      .mockResolvedValueOnce([{ x: 1 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "ctrl3" }]);

    const result = await executarFerramentaIris(
      fakeSession(),
      "calcular_e_criar_prazo",
      {
        cliente_busca: "Maria",
        inicio: "2027-03-01",
        dias: "5",
        modo: "uteis",
        suspender_recesso: "false",
        descricao: "Prazo para recurso",
        // campo extra, não documentado no input_schema — handler não deve
        // ler isto pra decidir a data final.
        prazo_interno: "1999-01-01",
      } as unknown as Record<string, string>
    );
    const parsed = JSON.parse(result);

    const esperado = calcularPrazo({
      inicio: "2027-03-01",
      dias: 5,
      modo: "uteis",
      suspenderRecesso: false,
      calendario: [],
    });

    expect(parsed.data_evento).toBe(esperado.dataFatal);
    expect(parsed.data_evento).not.toBe("1999-01-01");
    const [, ...insertValores] = mockSql.mock.calls[3] as [
      TemplateStringsArray,
      ...unknown[],
    ];
    expect(insertValores).not.toContain("1999-01-01");
  });
});
