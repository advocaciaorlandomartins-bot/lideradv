/**
 * PATCH /api/contas-admin/:id — atualiza nome e/ou ativo (desativa) de uma
 * conta existente. Exige Authorization: Bearer <token do
 * /api/contas-admin/login>.
 */

import { NextResponse } from "next/server";
import { verifyContasAdminToken } from "@/lib/contas-admin-auth";
import { buscarContaPorId, atualizarConta } from "@/lib/contas-db";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function tokenDoHeader(request: Request): string | null {
  const auth = request.headers.get("authorization") ?? "";
  return auth.startsWith("Bearer ") ? auth.slice(7) : null;
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const token = tokenDoHeader(request);
  if (!token || !verifyContasAdminToken(token)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "id inválido." }, { status: 400 });
  }

  const conta = await buscarContaPorId(id);
  if (!conta) {
    return NextResponse.json(
      { error: "Conta não encontrada." },
      { status: 404 }
    );
  }

  const body = await request.json().catch(() => null);
  const campos: { nome?: string; ativo?: boolean } = {};

  if (typeof body?.nome === "string" && body.nome.trim()) {
    campos.nome = body.nome.trim();
  }

  if (typeof body?.ativo === "boolean") {
    // A conta controladora é o escritório do próprio Orlando — desativá-la
    // por aqui derrubaria o login principal do sistema pra todo mundo,
    // inclusive pra quem administra este painel. Nunca permitido por PATCH.
    if (conta.eContaControladora && body.ativo === false) {
      return NextResponse.json(
        { error: "A conta controladora não pode ser desativada." },
        { status: 400 }
      );
    }
    campos.ativo = body.ativo;
  }

  if (Object.keys(campos).length === 0) {
    return NextResponse.json(
      { error: "Nada para atualizar — envie nome e/ou ativo." },
      { status: 400 }
    );
  }

  const atualizada = await atualizarConta(id, campos);
  return NextResponse.json({
    conta: {
      id: atualizada.id,
      slug: atualizada.slug,
      nome: atualizada.nome,
      ativo: atualizada.ativo,
      eContaControladora: atualizada.eContaControladora,
      createdAt: atualizada.createdAt,
    },
  });
}
