/**
 * Mascaramento de CPF/telefone/e-mail em texto livre (PrazoPREV comando 5) —
 * usado na resposta final da Íris antes de persistir/devolver pro usuário,
 * pra garantir que ela nunca ecoe um desses dados completo de volta, mesmo
 * que tenha lido o valor num documento anexado. Só reconhece os formatos
 * usuais (com pontuação) — não tenta adivinhar sequência de dígitos crus,
 * que teria alto risco de mascarar número de processo/protocolo por engano.
 */

import { mascararCpf, mascararTelefone, mascararEmail } from "./mascarar";

const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const CPF_FORMATADO_RE = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;
const TELEFONE_FORMATADO_RE =
  /(?:\+55\s?)?\(\d{2}\)\s?9?\d{4}-\d{4}|\b\d{2}\s?9\d{4}-\d{4}\b/g;

export function mascararTextoLivre(texto: string): string {
  if (!texto) return texto;
  return texto
    .replace(EMAIL_RE, (m) => mascararEmail(m) ?? m)
    .replace(CPF_FORMATADO_RE, (m) => mascararCpf(m) ?? m)
    .replace(TELEFONE_FORMATADO_RE, (m) => mascararTelefone(m) ?? m);
}
