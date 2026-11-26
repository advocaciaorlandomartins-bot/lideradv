import { calcularPrazo } from "./prazos/calcular-prazo";

// Portado de publicacoes-datas.ts (Task 5) — não dependem da lógica de
// calendário antiga, só convertem a borda dd/mm/yyyy <-> yyyy-mm-dd que os
// dois call sites (page.tsx / publicacoes-content.tsx) já usam.
export function parseDataBR(s: string): Date | null {
  const parts = s.split("/");
  if (parts.length !== 3) return null;
  const [dd, mm, yyyy] = parts.map(Number);
  if (!dd || !mm || !yyyy) return null;
  const d = new Date(yyyy, mm - 1, dd);
  return isNaN(d.getTime()) ? null : d;
}

export function formatDataBR(d: Date): string {
  return [
    String(d.getDate()).padStart(2, "0"),
    String(d.getMonth() + 1).padStart(2, "0"),
    d.getFullYear(),
  ].join("/");
}

function dataParaIso(d: Date): string {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}

function isoParaBr(iso: string): string {
  const [yyyy, mm, dd] = iso.split("-");
  return `${dd}/${mm}/${yyyy}`;
}

export interface PrazosLei {
  disponibilizacao: string;
  publicacao: string;
  inicio_prazo: string;
  prazo_final: string | null;
}

/**
 * Substitui o antigo `calcularPrazos` de publicacoes-datas.ts: mesma regra
 * disponibilização -> publicação -> início do prazo (cada passo +1 dia útil,
 * Lei 11.419/2006), mas delegando todo o cálculo de data pro motor real
 * (`calcularPrazo`, Task 1) em vez de reimplementar "dia útil" localmente —
 * assim ganha recesso forense e feriados locais por conta (Task 2) sem
 * precisar duplicar nenhuma regra aqui.
 */
export function calcularPrazosPublicacao(
  disponibilizacaoStr: string,
  prazoDias: number | null,
  calendario: { data: string; nome: string }[]
): PrazosLei | null {
  const disp = parseDataBR(disponibilizacaoStr);
  if (!disp) return null;

  const dispIso = dataParaIso(disp);

  const publicacao = calcularPrazo({
    inicio: dispIso,
    dias: 1,
    modo: "uteis",
    suspenderRecesso: true,
    calendario,
  }).dataFatal;

  const inicioPrazo = calcularPrazo({
    inicio: publicacao,
    dias: 1,
    modo: "uteis",
    suspenderRecesso: true,
    calendario,
  }).dataFatal;

  const prazoFinal =
    prazoDias != null
      ? calcularPrazo({
          inicio: inicioPrazo,
          dias: prazoDias,
          modo: "uteis",
          suspenderRecesso: true,
          calendario,
        }).dataFatal
      : null;

  return {
    disponibilizacao: isoParaBr(dispIso),
    publicacao: isoParaBr(publicacao),
    inicio_prazo: isoParaBr(inicioPrazo),
    prazo_final: prazoFinal ? isoParaBr(prazoFinal) : null,
  };
}
