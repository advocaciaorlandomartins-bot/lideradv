import { describe, it, expect } from "vitest";
import {
  categorizarUrgencia,
  urgenciaDoControle,
  getDaysRemaining,
} from "./controles-urgencia";

function isoEmNDias(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("sv-SE");
}

describe("categorizarUrgencia", () => {
  it("negativo é vencido", () => {
    expect(categorizarUrgencia(-1)).toBe("vencido");
    expect(categorizarUrgencia(-30)).toBe("vencido");
  });

  it("0 é hoje, 1 é amanhã", () => {
    expect(categorizarUrgencia(0)).toBe("hoje");
    expect(categorizarUrgencia(1)).toBe("amanha");
  });

  it("limites da faixa 3d/7d/30d são inclusivos", () => {
    expect(categorizarUrgencia(2)).toBe("3d");
    expect(categorizarUrgencia(3)).toBe("3d");
    expect(categorizarUrgencia(4)).toBe("7d");
    expect(categorizarUrgencia(7)).toBe("7d");
    expect(categorizarUrgencia(8)).toBe("30d");
    expect(categorizarUrgencia(30)).toBe("30d");
    expect(categorizarUrgencia(31)).toBe("longe");
  });
});

describe("urgenciaDoControle", () => {
  it("controle concluído ou cancelado nunca tem urgência, mesmo vencido", () => {
    expect(urgenciaDoControle(isoEmNDias(-5), "concluido")).toBeNull();
    expect(urgenciaDoControle(isoEmNDias(-5), "cancelado")).toBeNull();
  });

  it("controle sem data não tem urgência", () => {
    expect(urgenciaDoControle(null, "pendente")).toBeNull();
  });

  it("controle pendente vencido devolve faixa 'vencido' com dias negativos", () => {
    const r = urgenciaDoControle(isoEmNDias(-3), "pendente");
    expect(r?.faixa).toBe("vencido");
    expect(r?.dias).toBe(-3);
  });
});

describe("getDaysRemaining", () => {
  it("hoje é 0 dias", () => {
    expect(getDaysRemaining(isoEmNDias(0))).toBe(0);
  });

  it("null sem data", () => {
    expect(getDaysRemaining(null)).toBeNull();
  });
});
