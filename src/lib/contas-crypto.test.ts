import { describe, it, expect, beforeEach } from "vitest";
import { cifrar, decifrar, hashApiKey } from "./contas-crypto";

describe("contas-crypto", () => {
  beforeEach(() => {
    process.env.CONTAS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  });

  it("decifra exatamente o texto original", () => {
    const original = "postgresql://user:pass@host/db?sslmode=require";
    expect(decifrar(cifrar(original))).toBe(original);
  });

  it("duas cifragens do mesmo texto produzem saídas diferentes (IV aleatório)", () => {
    const original = "postgresql://a";
    expect(cifrar(original)).not.toBe(cifrar(original));
  });

  it("lança erro claro se CONTAS_ENCRYPTION_KEY não estiver definida", () => {
    delete process.env.CONTAS_ENCRYPTION_KEY;
    expect(() => cifrar("x")).toThrow();
  });

  it("hashApiKey é determinístico e diferencia chaves diferentes", () => {
    expect(hashApiKey("chave-a")).toBe(hashApiKey("chave-a"));
    expect(hashApiKey("chave-a")).not.toBe(hashApiKey("chave-b"));
  });
});
