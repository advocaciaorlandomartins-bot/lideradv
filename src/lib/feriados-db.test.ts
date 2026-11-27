import { describe, it, expect, vi, beforeEach } from "vitest";

const mockSql = vi.fn();
// Indireção proposital: o factory do vi.mock roda durante a importação
// estática de "./feriados-db" abaixo, que o ESM hoisteia por cima desta
// `const` (import sempre executa antes de qualquer outro statement do
// módulo, mock ou não) — ler `mockSql` diretamente aqui ("default:
// mockSql") daria TDZ ("Cannot access 'mockSql' before initialization").
// Encapsular numa função fecha sobre `mockSql` sem lê-la agora, só quando
// o código de produção efetivamente chamar `sql(...)`, depois que a
// const já inicializou.
vi.mock("./db", () => ({ default: (...args: unknown[]) => mockSql(...args) }));

import {
  getCalendario,
  criarFeriadoLocal,
  removerFeriado,
  listarFeriados,
} from "./feriados-db";

describe("feriados-db", () => {
  beforeEach(() => mockSql.mockReset());

  it("getCalendario devolve data/nome de todo feriado ativo", async () => {
    mockSql.mockResolvedValueOnce([
      { data: "2027-01-01", nome: "Confraternização Universal" },
    ]);
    const r = await getCalendario();
    expect(r).toEqual([
      { data: "2027-01-01", nome: "Confraternização Universal" },
    ]);
  });

  it("getCalendario reflete um feriado local recém-criado já na próxima chamada (sem cache)", async () => {
    mockSql.mockResolvedValueOnce([]);
    const antes = await getCalendario();
    mockSql.mockResolvedValueOnce([
      { data: "2027-06-24", nome: "Aniversário da cidade" },
    ]);
    const depois = await getCalendario();
    expect(antes).toEqual([]);
    expect(depois).toEqual([
      { data: "2027-06-24", nome: "Aniversário da cidade" },
    ]);
  });

  it("criarFeriadoLocal grava origem='manual'", async () => {
    mockSql.mockResolvedValueOnce([
      {
        id: "x",
        data: "2027-06-24",
        nome: "Aniversário da cidade",
        abrangencia: "municipal",
        uf: null,
        municipio: "Maceió",
        tribunal: null,
        origem: "manual",
        ativo: true,
      },
    ]);
    const r = await criarFeriadoLocal({
      data: "2027-06-24",
      nome: "Aniversário da cidade",
      abrangencia: "municipal",
      municipio: "Maceió",
    });
    expect(r.origem).toBe("manual");
  });

  it("removerFeriado só apaga origem='manual' (regra no WHERE, não só na tela)", async () => {
    mockSql.mockResolvedValueOnce([{ id: "abc" }]);
    expect(await removerFeriado("abc")).toBe(true);
    const [strings, ...valores] = mockSql.mock.calls.at(-1) as [
      TemplateStringsArray,
      ...unknown[],
    ];
    expect(strings.join("?")).toMatch(
      /WHERE id = \?::uuid AND origem = 'manual'/
    );
    expect(valores).toEqual(["abc"]);
  });

  it("removerFeriado devolve false quando nada foi apagado (ex: feriado do seed)", async () => {
    mockSql.mockResolvedValueOnce([]);
    expect(await removerFeriado("abc")).toBe(false);
  });

  it("listarFeriados devolve array mesmo vazio (conta nova, sem migration ainda rodada é um erro de infra, não testado aqui)", async () => {
    mockSql.mockResolvedValueOnce([]);
    const r = await listarFeriados();
    expect(r).toEqual([]);
  });
});
