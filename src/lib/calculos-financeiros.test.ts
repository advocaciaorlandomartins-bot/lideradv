import { describe, it, expect } from "vitest";
import {
  calcularJurosSimples,
  calcularJurosCompostos,
  calcularHonorarioPercentual,
  calcularHonorarioFixo,
  calcularHonorarioExito,
  distribuirParcelas,
} from "./calculos-financeiros";

describe("calcularJurosSimples", () => {
  it("R$ 1.000, 2% ao período, 5 períodos — conferido à mão: juros 100, montante 1100", () => {
    const r = calcularJurosSimples({
      capital: 1000,
      taxaPercentual: 2,
      periodos: 5,
    });
    expect(r.juros).toBe(100);
    expect(r.montante).toBe(1100);
    expect(r.resultado).toBe(1100);
  });
});

describe("calcularJurosCompostos", () => {
  it("R$ 1.000, 2% ao período, 5 períodos — conferido à mão: 1000×1.02^5 = 1104,08", () => {
    const r = calcularJurosCompostos({
      capital: 1000,
      taxaPercentual: 2,
      periodos: 5,
    });
    expect(r.montante).toBe(1104.08);
    expect(r.juros).toBe(104.08);
  });

  it("0 períodos devolve o próprio capital", () => {
    const r = calcularJurosCompostos({
      capital: 500,
      taxaPercentual: 10,
      periodos: 0,
    });
    expect(r.montante).toBe(500);
    expect(r.juros).toBe(0);
  });
});

describe("distribuirParcelas", () => {
  it("divisão exata: 6000 em 3 parcelas de 2000", () => {
    expect(distribuirParcelas(6000, 3)).toEqual([
      { numero: 1, valor: 2000 },
      { numero: 2, valor: 2000 },
      { numero: 3, valor: 2000 },
    ]);
  });

  it("divisão com resto: 100 em 3 parcelas — última absorve o centavo que falta", () => {
    const parcelas = distribuirParcelas(100, 3);
    expect(parcelas).toEqual([
      { numero: 1, valor: 33.33 },
      { numero: 2, valor: 33.33 },
      { numero: 3, valor: 33.34 },
    ]);
    const soma = parcelas.reduce((s, p) => s + p.valor, 0);
    expect(Math.round(soma * 100) / 100).toBe(100);
  });
});

describe("calcularHonorarioPercentual", () => {
  it("30% sobre R$ 50.000 = R$ 15.000", () => {
    const r = calcularHonorarioPercentual({ valorBase: 50000, percentual: 30 });
    expect(r.resultado).toBe(15000);
    expect(r.parcelas).toEqual([{ numero: 1, valor: 15000 }]);
  });

  it("parcelado em 3x fecha em R$ 5.000 cada", () => {
    const r = calcularHonorarioPercentual({
      valorBase: 50000,
      percentual: 30,
      numParcelas: 3,
    });
    expect(r.parcelas).toEqual([
      { numero: 1, valor: 5000 },
      { numero: 2, valor: 5000 },
      { numero: 3, valor: 5000 },
    ]);
  });
});

describe("calcularHonorarioFixo", () => {
  it("valor fixo de R$ 6.000 em 1 parcela", () => {
    const r = calcularHonorarioFixo({ valorFixo: 6000 });
    expect(r.resultado).toBe(6000);
    expect(r.parcelas).toEqual([{ numero: 1, valor: 6000 }]);
  });
});

describe("calcularHonorarioExito", () => {
  it("20% sobre êxito de R$ 80.000 = R$ 16.000, em 4x de R$ 4.000", () => {
    const r = calcularHonorarioExito({
      valorExito: 80000,
      percentual: 20,
      numParcelas: 4,
    });
    expect(r.resultado).toBe(16000);
    expect(r.parcelas).toEqual([
      { numero: 1, valor: 4000 },
      { numero: 2, valor: 4000 },
      { numero: 3, valor: 4000 },
      { numero: 4, valor: 4000 },
    ]);
  });
});
