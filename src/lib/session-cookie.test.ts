import { describe, it, expect, beforeEach } from "vitest";
import { signSessionCookie, verifySessionCookie } from "./session-cookie";

describe("session-cookie", () => {
  beforeEach(() => {
    process.env.SESSION_SECRET = "test-secret";
  });

  it("verifica um token recém-assinado e devolve o payload com contaId", () => {
    const token = signSessionCookie(
      { id: "u1", login: "orlando", contaId: "c1" },
      3600
    );
    expect(verifySessionCookie(token)).toMatchObject({
      id: "u1",
      login: "orlando",
      contaId: "c1",
    });
  });

  it("rejeita token expirado", () => {
    const token = signSessionCookie(
      { id: "u1", login: "orlando", contaId: "c1" },
      -1
    );
    expect(verifySessionCookie(token)).toBeNull();
  });

  it("rejeita token com assinatura adulterada", () => {
    const token = signSessionCookie(
      { id: "u1", login: "orlando", contaId: "c1" },
      3600
    );
    const adulterado = token.slice(0, -2) + "zz";
    expect(verifySessionCookie(adulterado)).toBeNull();
  });
});
