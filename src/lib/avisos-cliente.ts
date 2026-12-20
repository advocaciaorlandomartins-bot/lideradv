import type { Compromisso } from "./compromissos-db";
import { TIPO_LABELS_COMP } from "./compromissos-db";
import type { Controle } from "./controles-types";
import { getTipoConfig } from "./controles-types";
import type { TarefaAbertaCliente } from "./processo-full-db";

export type TipoAvisoCliente = "compromisso" | "controle" | "tarefa";

export interface AvisoCliente {
  id: string;
  tipo: TipoAvisoCliente;
  /** id real da linha (sem o prefixo de `id`) — usado pra chamar a action de "dar baixa" certa. */
  entidadeId: string;
  categoria: string;
  titulo: string;
  dataIso: string | null;
  hora: string | null;
  atrasado: boolean;
  processoId: string | null;
}

function dataSaoPauloIso(): string {
  return new Date().toLocaleDateString("sv-SE", {
    timeZone: "America/Sao_Paulo",
  });
}

/**
 * Une compromissos (inclui perícias, que viram compromisso ao serem
 * agendadas), Controles (prazo fatal/audiência/etc.) e tarefas de processo
 * pendentes do cliente numa única lista — hoje nenhuma das três aparecia na
 * Visão Geral da ficha do cliente, só em abas separadas (INSS) ou em
 * nenhum lugar (tarefa), então um prazo real passava despercebido ao abrir
 * a ficha (achado do Orlando em 20/12/2026, caso de uma perícia marcada).
 */
export function montarAvisosCliente(
  compromissos: Compromisso[],
  controles: Controle[],
  tarefas: TarefaAbertaCliente[],
  hoje: string = dataSaoPauloIso()
): AvisoCliente[] {
  const avisos: AvisoCliente[] = [];

  for (const c of compromissos) {
    if (c.status !== "pendente") continue;
    avisos.push({
      id: `compromisso-${c.id}`,
      tipo: "compromisso",
      entidadeId: c.id,
      categoria: TIPO_LABELS_COMP[c.tipo] ?? c.tipo,
      titulo: c.titulo,
      dataIso: c.data_inicio || null,
      hora: c.hora_inicio,
      atrasado: !!c.data_inicio && c.data_inicio < hoje,
      processoId: null,
    });
  }

  for (const c of controles) {
    if (c.status !== "pendente") continue;
    const data = c.prazo_interno ?? c.data_evento ?? null;
    avisos.push({
      id: `controle-${c.id}`,
      tipo: "controle",
      entidadeId: c.id,
      categoria: getTipoConfig(c.tipo).label,
      titulo: c.descricao,
      dataIso: data,
      hora: null,
      atrasado: !!data && data < hoje,
      processoId: null,
    });
  }

  for (const t of tarefas) {
    if (t.status !== "Pendente" && t.status !== "Em andamento") continue;
    avisos.push({
      id: `tarefa-${t.id}`,
      tipo: "tarefa",
      entidadeId: t.id,
      categoria: t.processo_numero
        ? `Tarefa — processo ${t.processo_numero}`
        : "Tarefa",
      titulo: t.titulo,
      dataIso: t.prazoIso,
      hora: null,
      atrasado: !!t.prazoIso && t.prazoIso < hoje,
      processoId: t.processo_id,
    });
  }

  return avisos.sort((a, b) => {
    if (!a.dataIso && !b.dataIso) return 0;
    if (!a.dataIso) return 1;
    if (!b.dataIso) return -1;
    return a.dataIso.localeCompare(b.dataIso);
  });
}
