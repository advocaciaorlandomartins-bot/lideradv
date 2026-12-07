import sql from "./db";

export type TipoRequerimentoInss = "exigencia" | "recurso";

export interface ConfigPrazoInss {
  tipo_requerimento: TipoRequerimentoInss;
  dias: number | null;
  modo: "uteis" | "corridos" | null;
}

const TIPOS: TipoRequerimentoInss[] = ["exigencia", "recurso"];

/**
 * Sempre devolve as duas linhas (exigência e recurso), mesmo sem nenhuma
 * config salva ainda — dias/modo `null` nesse caso, e quem usa (calculadora
 * de prazo no formulário) trata isso como "sem padrão, digite manualmente",
 * nunca como um prazo de 0 dias.
 */
export async function getConfigPrazosInss(): Promise<ConfigPrazoInss[]> {
  const rows = await sql`
    SELECT tipo_requerimento, dias, modo FROM config_prazos_inss
  `;
  const porTipo = new Map(rows.map((r) => [String(r.tipo_requerimento), r]));
  return TIPOS.map((tipo) => {
    const r = porTipo.get(tipo);
    return {
      tipo_requerimento: tipo,
      dias: r?.dias != null ? Number(r.dias) : null,
      modo: (r?.modo as "uteis" | "corridos" | null) ?? null,
    };
  });
}

export async function salvarConfigPrazoInss(
  tipo: TipoRequerimentoInss,
  dias: number,
  modo: "uteis" | "corridos"
): Promise<void> {
  await sql`
    INSERT INTO config_prazos_inss (tipo_requerimento, dias, modo, updated_at)
    VALUES (${tipo}, ${dias}, ${modo}, NOW())
    ON CONFLICT (tipo_requerimento)
    DO UPDATE SET dias = EXCLUDED.dias, modo = EXCLUDED.modo, updated_at = NOW()
  `;
}

export async function removerConfigPrazoInss(
  tipo: TipoRequerimentoInss
): Promise<void> {
  await sql`DELETE FROM config_prazos_inss WHERE tipo_requerimento = ${tipo}`;
}
