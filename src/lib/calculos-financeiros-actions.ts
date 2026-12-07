"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "./session";
import { hasPermission } from "./permissoes";
import { podeAcessarCliente } from "./acesso";
import { logAction } from "./audit";
import {
  salvarCalculoFinanceiro,
  type TipoCalculoFinanceiro,
} from "./calculos-financeiros-db";

export async function salvarCalculoFinanceiroAction(data: {
  clienteId: string | null;
  tipo: TipoCalculoFinanceiro;
  entrada: Record<string, unknown>;
  resultado: Record<string, unknown>;
}): Promise<{ error?: string; id?: string }> {
  const session = await getSession();
  if (!session) return { error: "Sem permissão." };
  if (data.clienteId) {
    if (!hasPermission(session, "clientes", "ver"))
      return { error: "Sem permissão." };
    if (!(await podeAcessarCliente(session, data.clienteId)))
      return { error: "Sem permissão." };
  }

  try {
    const id = await salvarCalculoFinanceiro({
      clienteId: data.clienteId,
      tipo: data.tipo,
      entrada: data.entrada,
      resultado: data.resultado,
      criadoPor: session.login,
    });
    await logAction({
      acao: "criar",
      entidade: "calculo_financeiro",
      entidadeId: id,
      descricao: `Salvou cálculo (${data.tipo})${data.clienteId ? " na ficha do cliente" : ""}`,
    });
    if (data.clienteId) {
      revalidatePath(`/dashboard/clientes/${data.clienteId}`);
    }
    return { id };
  } catch (err) {
    console.error("salvarCalculoFinanceiroAction DB error:", err);
    return { error: "Erro ao salvar o cálculo." };
  }
}
