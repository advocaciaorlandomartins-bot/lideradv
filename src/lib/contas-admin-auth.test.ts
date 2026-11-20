import { describe, it, expect, beforeEach } from "vitest";
import {
  signContasAdminToken,
  verifyContasAdminToken,
} from "./contas-admin-auth";

describe("contas-admin-auth", () => {
  beforeEach(() => {
    process.env.SESSION_SECRET = "test-secret";
  });

  it("aceita um token recém-emitido", () => {
    expect(verifyContasAdminToken(signContasAdminToken())).toBe(true);
  });

  it("rejeita string arbitrária", () => {
    expect(verifyContasAdminToken("qualquer-coisa")).toBe(false);
  });
});
