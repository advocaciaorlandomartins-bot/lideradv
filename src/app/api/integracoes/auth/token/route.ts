import { NextRequest, NextResponse } from "next/server";
import sql, { comConta } from "@/lib/db";
import { buscarContaPorApiKeyHash } from "@/lib/contas-db";
import { hashApiKey } from "@/lib/contas-crypto";
import { jwtSign } from "@/lib/integracoes-jwt";

export const dynamic = "force-dynamic";

const TRINTA_DIAS = 60 * 60 * 24 * 30;

export async function POST(req: NextRequest) {
  let body: { colaborador_id?: string; api_key?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const { colaborador_id, api_key } = body;

  // A chave do PrevBot agora identifica a conta (escritório), não um único
  // segredo global — mesma busca por hash que /api/integracoes/prevbot/usuario
  // usa. buscarContaPorApiKeyHash já filtra por `ativo` (ver Task 3).
  const conta = api_key
    ? await buscarContaPorApiKeyHash(hashApiKey(api_key))
    : null;
  if (!conta) {
    return NextResponse.json({ error: "api_key inválida" }, { status: 401 });
  }

  if (!colaborador_id) {
    return NextResponse.json(
      { error: "colaborador_id obrigatório" },
      { status: 400 }
    );
  }

  // Valida UUID
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(colaborador_id)) {
    return NextResponse.json(
      { error: "colaborador_id inválido" },
      { status: 400 }
    );
  }

  return comConta(conta.id, async () => {
    const rows = await sql`
      SELECT id::text, nome, status
      FROM colaboradores
      WHERE id = ${colaborador_id}::uuid
      LIMIT 1
    `;

    if (rows.length === 0) {
      return NextResponse.json(
        { error: "Colaborador não encontrado" },
        { status: 404 }
      );
    }

    const colab = rows[0];
    if (colab.status !== "ativo") {
      return NextResponse.json(
        { error: "Colaborador inativo" },
        { status: 403 }
      );
    }

    const now = Math.floor(Date.now() / 1000);
    const exp = now + TRINTA_DIAS;

    const token = jwtSign({
      sub: String(colab.id),
      nome: String(colab.nome),
      contaId: conta.id,
      iss: "lideradv",
      iat: now,
      exp,
    });

    return NextResponse.json({
      token,
      expires_at: new Date(exp * 1000).toISOString(),
      colaborador: {
        id: String(colab.id),
        nome: String(colab.nome),
      },
    });
  });
}
