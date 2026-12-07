import type { StatusControle } from "./controles-types";

export type FaixaUrgencia =
  | "vencido"
  | "hoje"
  | "amanha"
  | "3d"
  | "7d"
  | "30d"
  | "longe";

/** Dias entre hoje (horário local) e `dataEvento` — negativo se já venceu. */
export function getDaysRemaining(dataEvento: string | null): number | null {
  if (!dataEvento) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(dataEvento + "T00:00:00");
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

/** Classifica dias restantes numa faixa de urgência — mesma régua usada na lista, no quadro Kanban e no calendário. */
export function categorizarUrgencia(dias: number): FaixaUrgencia {
  if (dias < 0) return "vencido";
  if (dias === 0) return "hoje";
  if (dias === 1) return "amanha";
  if (dias <= 3) return "3d";
  if (dias <= 7) return "7d";
  if (dias <= 30) return "30d";
  return "longe";
}

/** Só controles pendentes têm urgência visual — concluído/cancelado nunca "vence". */
export function urgenciaDoControle(
  dataEvento: string | null,
  status: StatusControle
): { dias: number; faixa: FaixaUrgencia } | null {
  if (status !== "pendente") return null;
  const dias = getDaysRemaining(dataEvento);
  if (dias === null) return null;
  return { dias, faixa: categorizarUrgencia(dias) };
}

export const FAIXA_BADGE_CLASS: Record<FaixaUrgencia, string> = {
  vencido: "bg-red-100 text-red-700 border-red-300",
  hoje: "bg-red-100 text-red-700 border-red-300",
  amanha: "bg-orange-100 text-orange-700 border-orange-300",
  "3d": "bg-amber-100 text-amber-700 border-amber-300",
  "7d": "bg-blue-100 text-blue-700 border-blue-300",
  "30d": "bg-slate-100 text-slate-600 border-slate-300",
  longe: "bg-slate-100 text-slate-600 border-slate-300",
};

export const FAIXA_BORDA_CLASS: Record<FaixaUrgencia, string> = {
  vencido: "border-l-4 border-l-red-500",
  hoje: "border-l-4 border-l-red-500",
  amanha: "border-l-4 border-l-red-400",
  "3d": "border-l-4 border-l-amber-400",
  "7d": "border-l-4 border-l-blue-400",
  "30d": "border-l-2 border-l-transparent",
  longe: "border-l-2 border-l-transparent",
};

export function faixaLabel(dias: number, faixa: FaixaUrgencia): string {
  if (faixa === "vencido") return `Vencido ${Math.abs(dias)}d`;
  if (faixa === "hoje") return "Hoje!";
  if (faixa === "amanha") return "Amanhã";
  return `${dias}d`;
}
