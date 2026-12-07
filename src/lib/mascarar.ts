/**
 * Mascaramento de CPF/telefone/e-mail para exibição por padrão na ficha do
 * cliente (PrazoPREV comando 2) — mantém a formatação original (pontos,
 * traço, @) e só troca os dígitos/letras escondidos por "•", pra continuar
 * reconhecível sem expor o dado real até alguém clicar em "Revelar".
 */

function maskDigitsKeepLast(value: string, keepLast: number): string {
  const totalDigits = (value.match(/\d/g) ?? []).length;
  let seen = 0;
  return value.replace(/\d/g, (digit) => {
    seen++;
    return seen > totalDigits - keepLast ? digit : "•";
  });
}

export function mascararCpf(doc: string | null | undefined): string | null {
  if (!doc) return doc ?? null;
  return maskDigitsKeepLast(doc, 2);
}

export function mascararTelefone(
  telefone: string | null | undefined
): string | null {
  if (!telefone) return telefone ?? null;
  return maskDigitsKeepLast(telefone, 4);
}

export function mascararEmail(email: string | null | undefined): string | null {
  if (!email) return email ?? null;
  const at = email.indexOf("@");
  if (at <= 0) return maskDigitsKeepLast(email, 2);
  const usuario = email.slice(0, at);
  const dominio = email.slice(at);
  return `${usuario[0]}${"•".repeat(Math.max(usuario.length - 1, 1))}${dominio}`;
}
