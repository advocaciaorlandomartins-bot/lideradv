"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "./session";
import { hasPermission } from "./permissoes";
import { criarFeriadoLocal, removerFeriado } from "./feriados-db";

export type FeriadoActionState = { error?: string } | null;

// Mesmo padrão local do projeto (etiquetas-actions, crm-actions etc.).
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cadastro manual de feriado local (estadual/municipal) pela tela de
 * Configurações. Os nacionais vêm do seed (Task 2) e não são editáveis
 * por aqui.
 */
export async function criarFeriadoLocalAction(
  _prev: FeriadoActionState,
  formData: FormData
): Promise<FeriadoActionState> {
  const session = await getSession();
  if (!session || !hasPermission(session, "configuracoes", "editar"))
    return { error: "Sem permissão." };

  const data = ((formData.get("data") as string) ?? "").trim();
  const nome = ((formData.get("nome") as string) ?? "").trim();
  const abrangencia = ((formData.get("abrangencia") as string) ?? "").trim();
  const uf =
    ((formData.get("uf") as string) ?? "").trim().toUpperCase().slice(0, 2) ||
    null;
  const municipio =
    ((formData.get("municipio") as string) ?? "").trim() || null;
  const tribunal = ((formData.get("tribunal") as string) ?? "").trim() || null;

  if (!data) return { error: "Data é obrigatória." };
  if (!nome) return { error: "Nome é obrigatório." };
  // Só estadual/municipal são cadastráveis por aqui — nacional/federal são
  // território do seed (Task 2) e de um futuro perfil por tribunal.
  if (abrangencia !== "estadual" && abrangencia !== "municipal")
    return { error: "Abrangência inválida." };

  try {
    await criarFeriadoLocal({
      data,
      nome,
      abrangencia,
      uf,
      municipio,
      tribunal,
    });
  } catch (err) {
    // UNIQUE(data, nome) do banco — propagar o erro cru do Postgres pra
    // tela seria confuso; aqui devolvemos uma mensagem acionável.
    const code = (err as { code?: string } | null | undefined)?.code;
    if (code === "23505") {
      return {
        error: "Já existe um feriado cadastrado com essa data e nome.",
      };
    }
    console.error("criarFeriadoLocalAction:", err);
    return { error: "Erro ao criar feriado." };
  }

  revalidatePath("/dashboard/configuracoes");
  return null;
}

export async function removerFeriadoAction(
  id: string
): Promise<{ error?: string } | null> {
  const session = await getSession();
  if (!session || !hasPermission(session, "configuracoes", "editar"))
    return { error: "Sem permissão." };
  if (typeof id !== "string" || !UUID_RE.test(id))
    return { error: "ID inválido." };

  let removido: boolean;
  try {
    removido = await removerFeriado(id);
  } catch (err) {
    console.error("removerFeriadoAction:", err);
    return { error: "Erro ao remover feriado." };
  }
  if (!removido)
    return {
      error:
        "Feriado não encontrado ou não removível (só feriados cadastrados manualmente podem ser removidos).",
    };

  revalidatePath("/dashboard/configuracoes");
  return null;
}
