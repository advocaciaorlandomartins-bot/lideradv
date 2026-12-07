import type { Processo } from "./processos-db";
import type { Controle } from "./controles-types";
import { getTipoConfig } from "./controles-types";
import type { HistoricoRegistro } from "./processo-full-db";
import type { Compromisso } from "./compromissos-db";

export type CategoriaTimelineInss =
  | "processo"
  | "exigencia"
  | "recurso"
  | "controle"
  | "despacho"
  | "nota"
  | "compromisso";

export interface ItemTimelineInss {
  id: string;
  /** "YYYY-MM-DD" para ordenação, ou "" quando não há data. */
  sortKey: string;
  dataLabel: string | null;
  titulo: string;
  descricao: string | null;
  categoria: CategoriaTimelineInss;
  href: string | null;
}

function isoParaBr(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function brParaIso(data: string | null | undefined): string {
  if (!data) return "";
  const [d, m, y] = data.split("/");
  if (!d || !m || !y) return "";
  return `${y}-${m}-${d}`;
}

/**
 * Monta a timeline única da aba "INSS" na ficha do cliente (PrazoPREV
 * comando 2) — só agrega dados já existentes (processos, controles,
 * histórico/"Linha do Tempo" e compromissos), não cria nenhuma fonte nova.
 */
export function montarTimelineInss(input: {
  processos: Processo[];
  controles: Controle[];
  historico: HistoricoRegistro[];
  compromissos: Compromisso[];
}): ItemTimelineInss[] {
  const itens: ItemTimelineInss[] = [];

  for (const p of input.processos) {
    itens.push({
      id: `processo-${p.id}`,
      sortKey: p.data_distribuicao_iso ?? "",
      dataLabel: p.data_distribuicao,
      titulo: `${p.tipo_acao}${p.numero ? ` — ${p.numero}` : ""}`,
      descricao: p.area,
      categoria: "processo",
      href: `/dashboard/processos/${p.id}`,
    });
  }

  for (const c of input.controles) {
    const categoria: CategoriaTimelineInss =
      c.tipo === "prazos_inss"
        ? c.dados?.tipo_requerimento === "recurso"
          ? "recurso"
          : "exigencia"
        : "controle";
    const numeroRequerimento = c.dados?.numero_requerimento;
    itens.push({
      id: `controle-${c.id}`,
      sortKey: c.data_evento ?? "",
      dataLabel: isoParaBr(c.data_evento),
      titulo: `${getTipoConfig(c.tipo).label}: ${c.descricao}`,
      descricao: numeroRequerimento
        ? `Requerimento ${numeroRequerimento}`
        : c.observacoes,
      categoria,
      href: `/dashboard/controles/${c.id}/editar`,
    });
  }

  for (const h of input.historico) {
    const categoria: CategoriaTimelineInss =
      h.tipo === "Despacho INSS" ? "despacho" : "nota";
    itens.push({
      id: `historico-${h.id}`,
      sortKey:
        brParaIso(h.data_referencia) || brParaIso(h.created_at_formatted),
      dataLabel: h.data_referencia ?? h.created_at_formatted,
      titulo: h.tipo,
      descricao: h.texto,
      categoria,
      href: h.processo_id ? `/dashboard/processos/${h.processo_id}` : null,
    });
  }

  for (const comp of input.compromissos) {
    itens.push({
      id: `compromisso-${comp.id}`,
      sortKey: comp.data_inicio ?? "",
      dataLabel: isoParaBr(comp.data_inicio),
      titulo: comp.titulo,
      descricao: comp.local_link,
      categoria: "compromisso",
      href: "/dashboard/agenda",
    });
  }

  return itens.sort((a, b) =>
    a.sortKey < b.sortKey ? 1 : a.sortKey > b.sortKey ? -1 : 0
  );
}
