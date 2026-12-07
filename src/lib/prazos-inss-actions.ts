"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "./session";
import { hasPermission } from "./permissoes";
import { logAction } from "./audit";
import {
  salvarConfigPrazoInss,
  removerConfigPrazoInss,
} from "./prazos-inss-db";

export type ConfigPrazoInssActionState = {
  error?: string;
  success?: boolean;
} | null;

/**
 * Salva (ou limpa) o prazo padrão de um tipo de requerimento do INSS.
 * Dias e modo são exigidos juntos — ou os dois preenchidos, ou os dois
 * vazios (limpa o padrão, volta a exigir digitar manualmente na
 * calculadora) — nunca um sem o outro, pra não existir um "dias" sem forma
 * de contagem associada.
 */
export async function salvarConfigPrazoInssAction(
  _prev: ConfigPrazoInssActionState,
  formData: FormData
): Promise<ConfigPrazoInssActionState> {
  const session = await getSession();
  if (!session || !hasPermission(session, "configuracoes", "editar"))
    return { error: "Sem permissão." };

  const tipo = (formData.get("tipo_requerimento") as string) ?? "";
  if (tipo !== "exigencia" && tipo !== "recurso")
    return { error: "Tipo de requerimento inválido." };

  const diasRaw = ((formData.get("dias") as string) ?? "").trim();
  const modoRaw = ((formData.get("modo") as string) ?? "").trim();

  if (!diasRaw && !modoRaw) {
    await removerConfigPrazoInss(tipo);
    await logAction({
      acao: "editar",
      entidade: "config_prazos_inss",
      descricao: `Prazo padrão de ${tipo} removido (volta a exigir digitar manualmente)`,
    });
    revalidatePath("/dashboard/configuracoes");
    return { success: true };
  }

  if (!diasRaw || !/^\d+$/.test(diasRaw) || Number(diasRaw) <= 0)
    return { error: "Informe um número de dias inteiro maior que zero." };
  if (modoRaw !== "uteis" && modoRaw !== "corridos")
    return { error: "Informe a forma de contagem (dias úteis ou corridos)." };

  await salvarConfigPrazoInss(tipo, Number(diasRaw), modoRaw);
  await logAction({
    acao: "editar",
    entidade: "config_prazos_inss",
    descricao: `Prazo padrão de ${tipo}: ${diasRaw} dias ${modoRaw}`,
  });
  revalidatePath("/dashboard/configuracoes");
  return { success: true };
}
