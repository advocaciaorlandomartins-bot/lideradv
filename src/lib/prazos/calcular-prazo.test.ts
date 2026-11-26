import { describe, it, expect } from "vitest";
import { calcularPrazo, calcularLembrete } from "./calcular-prazo";

describe("calcularPrazo", () => {
  // Convenção confirmada no design doc: o dia de início conta como dia 1 —
  // 2027-03-01 é segunda-feira (confirmado com Date nativo antes de escrever
  // este plano). Os dois testes abaixo usam a mesma dias=8 pra contrastar
  // uteis vs corridos a partir do mesmo início.
  it("uteis ignora fim de semana: 8 dias úteis a partir de uma segunda-feira pula o fim de semana do meio", () => {
    // dia1=01(seg) dia2=02(ter) dia3=03(qua) dia4=04(qui) dia5=05(sex)
    // [06(sab)/07(dom) não contam] dia6=08(seg) dia7=09(ter) dia8=10(qua)
    const r = calcularPrazo({
      inicio: "2027-03-01",
      dias: 8,
      modo: "uteis",
      suspenderRecesso: false,
      calendario: [],
    });
    expect(r.dataFatal).toBe("2027-03-10");
  });

  it("corridos conta todos os dias inclusive fim de semana", () => {
    // dia1=01 ... dia8=08 (01+7), sem pular nada
    const r = calcularPrazo({
      inicio: "2027-03-01",
      dias: 8,
      modo: "corridos",
      suspenderRecesso: false,
      calendario: [],
    });
    expect(r.dataFatal).toBe("2027-03-08");
  });

  it("empurra pro próximo dia útil quando o dia final cai num feriado e preenche motivoProrrogacao", () => {
    // dia1=01(seg) dia2=02(ter, feriado) -> dia final cai em feriado, empurra pra 03(qua)
    const r = calcularPrazo({
      inicio: "2027-03-01",
      dias: 2,
      modo: "corridos",
      suspenderRecesso: false,
      calendario: [{ data: "2027-03-02", nome: "Feriado teste" }],
    });
    expect(r.dataFatal).toBe("2027-03-03");
    expect(r.motivoProrrogacao).toMatch(/Feriado teste/);
  });

  it("empurra por múltiplos dias não-úteis encadeados (feriado de sexta + fim de semana)", () => {
    // dia1=01 ... dia5=05(sex, feriado) -> empurra por 06(sab)/07(dom) -> cai em 08(seg)
    const r = calcularPrazo({
      inicio: "2027-03-01",
      dias: 5,
      modo: "corridos",
      suspenderRecesso: false,
      calendario: [{ data: "2027-03-05", nome: "Feriado teste" }],
    });
    expect(r.dataFatal).toBe("2027-03-08");
  });

  it("suspende contagem durante o recesso 20/12-20/01 em dias corridos quando suspenderRecesso=true", () => {
    const r = calcularPrazo({
      inicio: "2027-12-15",
      dias: 10,
      modo: "corridos",
      suspenderRecesso: true,
      calendario: [],
    });
    // dia1=15(qua) dia2=16 dia3=17 dia4=18(sab, corridos conta) dia5=19(dom, conta)
    // -> recesso 20/12-20/01 pulado inteiro (não conta) -> retoma em 21/01 como dia6
    // dia6=21/01 dia7=22 dia8=23 dia9=24 dia10=25 -> dataFatal 2028-01-25
    expect(r.dataFatal).toBe("2028-01-25");
  });

  it("emite aviso fixo do INSS/CRPS quando modo=corridos e suspenderRecesso=true", () => {
    const r = calcularPrazo({
      inicio: "2027-03-01",
      dias: 5,
      modo: "corridos",
      suspenderRecesso: true,
      calendario: [],
    });
    expect(r.avisos.some((a) => a.includes("INSS e do CRPS"))).toBe(true);
  });

  it("dias=0 devolve o próprio início como dataFatal sem travar", () => {
    const r = calcularPrazo({
      inicio: "2027-03-01",
      dias: 0,
      modo: "uteis",
      calendario: [],
    });
    expect(r.dataFatal).toBe("2027-03-01");
  });

  it("ignora diasDesconsiderados fora da janela [inicio, dataFatal]", () => {
    const comFora = calcularPrazo({
      inicio: "2027-03-01",
      dias: 5,
      modo: "uteis",
      suspenderRecesso: false,
      diasDesconsiderados: ["2099-01-01"],
      calendario: [],
    });
    const sem = calcularPrazo({
      inicio: "2027-03-01",
      dias: 5,
      modo: "uteis",
      suspenderRecesso: false,
      calendario: [],
    });
    expect(comFora.dataFatal).toBe(sem.dataFatal);
  });

  it("fim de semana que também está em diasDesconsiderados não conta em modo corridos", () => {
    // dia1=01(seg) ... dia5=05(sex) -> 06(sab, desconsiderado) não conta
    // dia6=07(dom) dia7=08(seg) -> dataFatal 08, sem prorrogação
    const r = calcularPrazo({
      inicio: "2027-03-01",
      dias: 7,
      modo: "corridos",
      suspenderRecesso: false,
      diasDesconsiderados: ["2027-03-06"],
      calendario: [],
    });
    expect(r.dataFatal).toBe("2027-03-08");
    const sabado = r.dias.find((d) => d.data === "2027-03-06");
    expect(sabado?.tipo).toBe("desconsiderado");
    expect(sabado?.numero).toBeUndefined();
    expect(r.dias.find((d) => d.data === "2027-03-07")?.numero).toBe(6);
  });

  it("prorrogação continua empurrando quando o dia de chegada cai em dia desconsiderado e só para no próximo dia útil", () => {
    // dia1=01 ... dia5=05(sex, feriado) -> chegada cai no feriado -> empurra
    // 06(sab, desconsiderado) -> 07(dom, fim de semana) -> 08(seg, útil)
    const r = calcularPrazo({
      inicio: "2027-03-01",
      dias: 5,
      modo: "corridos",
      suspenderRecesso: false,
      diasDesconsiderados: ["2027-03-06"],
      calendario: [{ data: "2027-03-05", nome: "Feriado teste" }],
    });
    expect(r.dataFatal).toBe("2027-03-08");
    expect(r.motivoProrrogacao).toMatch(/Feriado teste/);
    expect(r.motivoProrrogacao).toMatch(/06\/03\/2027 \(dia desconsiderado\)/);
    expect(r.dias.find((d) => d.data === "2027-03-06")?.tipo).toBe(
      "desconsiderado"
    );
  });
});

describe("calcularLembrete", () => {
  it("devolve um dia útil antes da dataFatal", () => {
    const r = calcularLembrete("2027-03-08", 2, "2027-03-01", []);
    expect(r.dataLembrete).toBe("2027-03-04");
  });

  it("se o lembrete cair no passado em relação a hoje, devolve hoje com aviso", () => {
    const r = calcularLembrete("2027-03-02", 5, "2027-03-01", []);
    expect(r.dataLembrete).toBe("2027-03-01");
    expect(r.aviso).toBeTruthy();
  });
});
