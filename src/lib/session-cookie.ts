import crypto from "crypto";

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET não definida.");
  return s;
}

function sign(payload: string): string {
  return crypto.createHmac("sha256", secret()).update(payload).digest("hex");
}

export interface SessionCookiePayload {
  id: string;
  login: string;
  contaId: string;
  exp: number;
}

export function signSessionCookie(
  payload: Omit<SessionCookiePayload, "exp">,
  maxAgeSec: number
): string {
  const exp = Math.floor(Date.now() / 1000) + maxAgeSec;
  const encoded = Buffer.from(JSON.stringify({ ...payload, exp })).toString(
    "base64url"
  );
  return `${encoded}.${sign(encoded)}`;
}

export function verifySessionCookie(
  token: string
): SessionCookiePayload | null {
  const dot = token.lastIndexOf(".");
  if (dot === -1) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);

  const expected = sign(payload);
  const sigBuf = Buffer.from(sig, "hex");
  const expectedBuf = Buffer.from(expected, "hex");
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return null;
  }

  let data: { id?: string; login?: string; contaId?: string; exp?: number };
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString());
  } catch {
    return null;
  }
  if (typeof data.exp !== "number" || data.exp < Date.now() / 1000 || !data.id)
    return null;

  return {
    id: data.id,
    login: data.login ?? "",
    contaId: data.contaId ?? "",
    exp: data.exp,
  };
}
