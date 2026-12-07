import sql from "./db";

export type TipoCalculoFinanceiro =
  | "juros_simples"
  | "juros_compostos"
  | "honorario_percentual"
  | "honorario_fixo"
  | "honorario_exito";

export interface CalculoFinanceiroSalvo {
  id: string;
  cliente_id: string | null;
  tipo: TipoCalculoFinanceiro;
  entrada: Record<string, unknown>;
  resultado: Record<string, unknown>;
  criado_por: string;
  created_at_formatted: string;
}

export async function salvarCalculoFinanceiro(data: {
  clienteId: string | null;
  tipo: TipoCalculoFinanceiro;
  entrada: Record<string, unknown>;
  resultado: Record<string, unknown>;
  criadoPor: string;
}): Promise<string> {
  const [row] = await sql`
    INSERT INTO calculos_financeiros
      (cliente_id, tipo, entrada, resultado, criado_por)
    VALUES (
      ${data.clienteId}::uuid,
      ${data.tipo},
      ${JSON.stringify(data.entrada)}::jsonb,
      ${JSON.stringify(data.resultado)}::jsonb,
      ${data.criadoPor}
    )
    RETURNING id::text
  `;
  return String(row.id);
}

export async function getCalculosByCliente(
  clienteId: string
): Promise<CalculoFinanceiroSalvo[]> {
  const rows = await sql`
    SELECT id::text, cliente_id::text, tipo, entrada, resultado, criado_por, created_at
    FROM calculos_financeiros
    WHERE cliente_id = ${clienteId}::uuid
    ORDER BY created_at DESC
    LIMIT 100
  `;
  return rows.map((r) => ({
    id: String(r.id),
    cliente_id: r.cliente_id ? String(r.cliente_id) : null,
    tipo: r.tipo as TipoCalculoFinanceiro,
    entrada: r.entrada as Record<string, unknown>,
    resultado: r.resultado as Record<string, unknown>,
    criado_por: String(r.criado_por),
    created_at_formatted: new Date(r.created_at).toLocaleDateString("pt-BR"),
  }));
}
