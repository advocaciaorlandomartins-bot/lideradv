"use server";

import { getSession } from "./session";
import { podeAcessarCliente } from "./acesso";
import { logAction } from "./audit";
import sql from "./db";

export type CampoSensivelCliente = "doc" | "phone" | "email";

const CAMPO_LABEL: Record<CampoSensivelCliente, string> = {
  doc: "CPF/CNPJ",
  phone: "telefone",
  email: "e-mail",
};

const CAMPO_SQL: Record<CampoSensivelCliente, "doc" | "phone" | "email"> = {
  doc: "doc",
  phone: "phone",
  email: "email",
};

/**
 * Revela o valor real de um campo sensível do cliente na ficha — chamado
 * só quando o usuário clica em "Revelar", pra registrar no audit log quem
 * viu e quando (PrazoPREV comando 2: "botão de revelar que registra quem
 * viu e quando").
 */
export async function revelarDadoClienteAction(
  clienteId: string,
  campo: CampoSensivelCliente
): Promise<{ valor?: string | null; error?: string }> {
  const session = await getSession();
  if (!session) return { error: "Sem permissão." };
  if (!(await podeAcessarCliente(session, clienteId)))
    return { error: "Sem permissão." };

  const coluna = CAMPO_SQL[campo];
  const rows =
    coluna === "doc"
      ? await sql`SELECT doc AS valor FROM clients WHERE id = ${clienteId}::uuid AND deleted_at IS NULL`
      : coluna === "phone"
        ? await sql`SELECT phone AS valor FROM clients WHERE id = ${clienteId}::uuid AND deleted_at IS NULL`
        : await sql`SELECT email AS valor FROM clients WHERE id = ${clienteId}::uuid AND deleted_at IS NULL`;
  if (rows.length === 0) return { error: "Cliente não encontrado." };

  await logAction({
    acao: "revelar_dado_sensivel",
    entidade: "cliente",
    entidadeId: clienteId,
    descricao: `Revelou ${CAMPO_LABEL[campo]} do cliente`,
  });

  return { valor: (rows[0].valor as string | null) ?? null };
}
