import { describe, it, expect } from "vitest";
import { mascararTextoLivre } from "./mascarar-texto-livre";

describe("mascararTextoLivre", () => {
  it("mascara CPF formatado dentro de uma frase", () => {
    const out = mascararTextoLivre(
      "O CPF do cliente no documento é 123.456.789-01."
    );
    expect(out).not.toContain("123.456.789-01");
    expect(out).toContain("-01");
    expect(out).toContain("•");
  });

  it("mascara e-mail formatado dentro de uma frase", () => {
    const out = mascararTextoLivre(
      "O e-mail cadastrado é joao.silva@gmail.com"
    );
    expect(out).not.toContain("joao.silva@gmail.com");
    expect(out).toContain("@gmail.com");
  });

  it("mascara telefone com DDD e parênteses", () => {
    const out = mascararTextoLivre(
      "Pode ligar no (82) 99123-4567 pra confirmar"
    );
    expect(out).not.toContain("(82) 99123-4567");
    expect(out).toContain("4567");
  });

  it("mascara telefone sem parênteses", () => {
    const out = mascararTextoLivre("telefone 82 99123-4567 do responsável");
    expect(out).not.toContain("82 99123-4567");
  });

  it("não altera texto sem dado sensível", () => {
    const texto = "O processo 0001234-56.2026.8.02.0001 está em andamento.";
    expect(mascararTextoLivre(texto)).toBe(texto);
  });

  it("não altera valores monetários nem datas", () => {
    const texto = "O valor do benefício é R$ 1.414,00, pago desde 10/03/2026.";
    expect(mascararTextoLivre(texto)).toBe(texto);
  });

  it("mascara múltiplas ocorrências na mesma resposta", () => {
    const out = mascararTextoLivre(
      "CPF 111.222.333-44 e e-mail teste@exemplo.com do cliente."
    );
    expect(out).not.toContain("111.222.333-44");
    expect(out).not.toContain("teste@exemplo.com");
  });

  it("string vazia retorna vazia", () => {
    expect(mascararTextoLivre("")).toBe("");
  });
});
