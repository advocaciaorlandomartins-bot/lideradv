import { describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import crypto from "crypto";
import { jwtSign, jwtVerify, getIntegracoesAuth } from "./integracoes-jwt";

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

// Achado I1 da revisão final: um token assinado ANTES deste branch
// (multi-conta) não tem `contaId` nenhum no payload — mas a assinatura em
// si é válida (mesma SESSION_SECRET), então jwtVerify() sozinho devolveria
// esse payload incompleto como "válido". getIntegracoesAuth precisa negar
// esse caso explicitamente, pra cair no 401 limpo que toda rota de
// /api/integracoes/* já sabe devolver, em vez de deixar o caller rodar até
// um `sql` ambiente sem conta nenhuma pra resolver.
function assinarTokenLegado(payload: Record<string, unknown>): string {
  const secret = crypto
    .createHmac("sha256", "test-secret")
    .update("integracoes:prevbot")
    .digest("hex");
  const header = Buffer.from(
    JSON.stringify({ alg: "HS256", typ: "JWT" })
  ).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${header}.${body}`)
    .digest("base64url");
  return `${header}.${body}.${sig}`;
}

function requestComBearer(token: string): NextRequest {
  return new NextRequest("http://localhost/api/integracoes/agenda", {
    headers: { authorization: `Bearer ${token}` },
  });
}

describe("getIntegracoesAuth — token legado sem contaId", () => {
  beforeEach(() => {
    process.env.SESSION_SECRET = "test-secret";
  });

  it("devolve null (não o payload incompleto) pra um token assinado antes do campo contaId existir", () => {
    const now = Math.floor(Date.now() / 1000);
    const tokenLegado = assinarTokenLegado({
      sub: "colab-1",
      nome: "X",
      iss: "lideradv",
      iat: now,
      exp: now + 60,
      // sem contaId — exatamente o formato de um token emitido antes
      // deste branch.
    });
    expect(getIntegracoesAuth(requestComBearer(tokenLegado))).toBeNull();
  });

  it("devolve o payload normalmente pra um token atual, com contaId", () => {
    const now = Math.floor(Date.now() / 1000);
    const token = jwtSign({
      sub: "colab-1",
      nome: "X",
      contaId: "conta-1",
      iss: "lideradv",
      iat: now,
      exp: now + 60,
    });
    expect(getIntegracoesAuth(requestComBearer(token))).toMatchObject({
      contaId: "conta-1",
    });
  });
});
