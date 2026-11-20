import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const KEY_BYTES = 32;

function getKey(): Buffer {
  const encoded = process.env.CONTAS_ENCRYPTION_KEY;
  if (!encoded) throw new Error("CONTAS_ENCRYPTION_KEY não definida.");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== KEY_BYTES) {
    throw new Error(
      `CONTAS_ENCRYPTION_KEY deve ter ${KEY_BYTES} bytes (base64), recebeu ${key.length}.`
    );
  }
  return key;
}

export function cifrar(textoPlano: string): string {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(textoPlano, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return [iv, authTag, ciphertext]
    .map((part) => part.toString("base64"))
    .join(":");
}

export function decifrar(textoCifrado: string): string {
  const [ivB64, authTagB64, ciphertextB64] = textoCifrado.split(":");
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    getKey(),
    Buffer.from(ivB64, "base64")
  );
  decipher.setAuthTag(Buffer.from(authTagB64, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextB64, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

export function hashApiKey(chave: string): string {
  return crypto.createHash("sha256").update(chave).digest("hex");
}
