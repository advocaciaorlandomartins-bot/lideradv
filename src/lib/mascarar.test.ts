import { describe, it, expect } from "vitest";
import { mascararCpf, mascararTelefone, mascararEmail } from "./mascarar";

describe("mascararCpf", () => {
  it("mantém só os 2 últimos dígitos visíveis e preserva pontuação", () => {
    expect(mascararCpf("123.456.789-01")).toBe("•••.•••.•••-01");
  });

  it("funciona com CPF só em dígitos", () => {
    expect(mascararCpf("12345678901")).toBe("•••••••••01");
  });

  it("null/vazio passam direto", () => {
    expect(mascararCpf(null)).toBeNull();
    expect(mascararCpf("")).toBe("");
  });
});

describe("mascararTelefone", () => {
  it("mantém os 4 últimos dígitos visíveis e preserva formatação", () => {
    expect(mascararTelefone("(82) 99999-1234")).toBe("(••) •••••-1234");
  });

  it("null passa direto", () => {
    expect(mascararTelefone(null)).toBeNull();
  });
});

describe("mascararEmail", () => {
  it("mantém a primeira letra do usuário e o domínio inteiro", () => {
    expect(mascararEmail("orlando@exemplo.com")).toBe("o••••••@exemplo.com");
  });

  it("usuário de 1 letra mascara com pelo menos 1 marcador", () => {
    expect(mascararEmail("a@exemplo.com")).toBe("a•@exemplo.com");
  });

  it("null passa direto", () => {
    expect(mascararEmail(null)).toBeNull();
  });
});
