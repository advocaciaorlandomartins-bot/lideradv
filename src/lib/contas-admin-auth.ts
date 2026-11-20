import crypto from "crypto";

// Auth isolada pro painel de contas (superadmin) — nunca compartilha segredo
// com integracoes-jwt.ts nem com sessão de usuário de nenhuma conta.

const TOKEN_TTL_SECONDS = 8 * 60 * 60; // 8h

interface ContasAdminTokenPayload {
  sub: "contas-admin";
  iat: number;
  exp: number;
}

function contasAdminSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET não definida.");
  // Derivação própria e distinta da usada em integracoes-jwt.ts, pra que
  // um token deste tipo nunca possa ser confundido com cookie de sessão
  // nem com token de integração.
  return crypto
    .createHmac("sha256", s)
    .update("contas-admin:superadmin")
    .digest("hex");
}

export function signContasAdminToken(): string {
  const secret = contasAdminSecret();
  const now = Math.floor(Date.now() / 1000);
  const payload: ContasAdminTokenPayload = {
    sub: "contas-admin",
    iat: now,
    exp: now + TOKEN_TTL_SECONDS,
  };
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

export function verifyContasAdminToken(token: string): boolean {
  try {
    const secret = contasAdminSecret();
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const [header, body, sig] = parts;
    const expected = crypto
      .createHmac("sha256", secret)
      .update(`${header}.${body}`)
      .digest("base64url");
    const a = Buffer.from(sig, "base64url");
    const b = Buffer.from(expected, "base64url");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    const data = JSON.parse(
      Buffer.from(body, "base64url").toString()
    ) as ContasAdminTokenPayload;
    if (data.sub !== "contas-admin") return false;
    if (typeof data.exp !== "number" || data.exp < Date.now() / 1000)
      return false;
    return true;
  } catch {
    return false;
  }
}
