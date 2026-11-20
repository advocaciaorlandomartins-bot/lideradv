import { NextRequest, NextResponse } from "next/server";
import sql, { comConta } from "@/lib/db";
import { buscarContaPorApiKeyHash, type Conta } from "@/lib/contas-db";
import { hashApiKey } from "@/lib/contas-crypto";

export const dynamic = "force-dynamic";

// A chave do PrevBot agora identifica a conta (escritório), não um único
// segredo global em PREVBOT_API_KEY — mesma busca por hash usada em todas as
// outras rotas prevbot/*. buscarContaPorApiKeyHash já filtra por `ativo`.
async function resolverConta(req: NextRequest): Promise<Conta | null> {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  return buscarContaPorApiKeyHash(hashApiKey(token));
}

// Remove tudo que não é dígito e normaliza para 11 ou 13 dígitos
function normalizarTelefone(tel: string): string {
  const digits = tel.replace(/\D/g, "");
  // Remove o 55 do início se tiver 13 dígitos (55 + DDD + número)
  if (digits.length === 13 && digits.startsWith("55")) return digits.slice(2);
  return digits;
}

/**
 * GET /api/integracoes/prevbot/colaboradores
 *
 * Retorna todos os colaboradores ativos que têm telefone cadastrado
 * e um usuário do sistema vinculado. Usado pelo PrevBot para saber
 * quais números devem ser tratados como "usuário do escritório"
 * (modo financeiro/agenda), em vez de cliente.
 */
export async function GET(req: NextRequest) {
  const conta = await resolverConta(req);
  if (!conta) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  return comConta(conta.id, async () => {
    const rows = await sql`
      SELECT
        col.id::text          AS colaborador_id,
        col.nome,
        col.telefone,
        col.cargo,
        u.id::text            AS usuario_id,
        u.login               AS usuario_login,
        u.categoria           AS usuario_categoria
      FROM colaboradores col
      INNER JOIN usuarios u ON u.colaborador_id = col.id AND u.ativo = true
      WHERE col.status   = 'ativo'
        AND col.telefone IS NOT NULL
        AND col.telefone <> ''
      ORDER BY col.nome
    `;

    const colaboradores = rows.map((r) => ({
      colaboradorId: String(r.colaborador_id),
      nome: String(r.nome),
      telefone: normalizarTelefone(String(r.telefone)),
      cargo: String(r.cargo),
      usuarioId: String(r.usuario_id),
      usuarioLogin: String(r.usuario_login),
      usuarioCategoria: String(r.usuario_categoria),
    }));

    return NextResponse.json({ colaboradores });
  });
}
