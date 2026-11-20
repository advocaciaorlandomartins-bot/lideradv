import { describe, it, expect, beforeEach } from "vitest";
import { jwtSign, jwtVerify } from "./integracoes-jwt";

describe("integracoes-jwt com contaId", () => {
  beforeEach(() => {
    process.env.SESSION_SECRET = "test-secret";
  });

  it("round-trips contaId", () => {
    const now = Math.floor(Date.now() / 1000);
    const token = jwtSign({
      sub: "colab-1",
      nome: "X",
      contaId: "conta-1",
      iss: "lideradv",
      iat: now,
      exp: now + 60,
    });
    expect(jwtVerify(token)).toMatchObject({ contaId: "conta-1" });
  });
});
