/**
 * POST /api/contas-admin/:id/entrar-como
 *
 * Emite uma sessão (mesmo cookie `adv_session` de sempre, via
 * createSession) pro usuário SINTÉTICO de suporte daquela conta
 * (usuarios.e_suporte = true, criado no provisionamento da Task 11) —
 * nunca pra nenhum usuário real da equipe do escritório. Exige
 * Authorization: Bearer <token do /api/contas-admin/login>, igual às
 * outras rotas deste painel.
 *
 * Por quê sempre o usuário sintético, nunca um usuário real: o `id` no
 * cookie de sessão só é válido se existir na tabela `usuarios` DAQUELA
 * conta (ver db.ts/resolverContaAtual) — o id de Orlando (conta
 * controladora) não existe dentro do banco de um escritório locado. E
 * mais importante: toda ação de suporte feita durante essa sessão fica no
 * audit_logs daquela conta atribuída a "Suporte LiderAdv"
 * (login=suporte-lideradv), nunca confundida com ação de alguém da
 * equipe real do cliente (logAction, via getSession, lê login/categoria
 * de onde createSession gravou — ver session.ts).
 */

import { NextResponse } from "next/server";
import { verifyContasAdminToken } from "@/lib/contas-admin-auth";
import { buscarContaPorId } from "@/lib/contas-db";
import sql, { comConta } from "@/lib/db";
import { createSession } from "@/lib/session";
import { resolvePermissoes, type Permissoes } from "@/lib/permissoes";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function tokenDoHeader(request: Request): string | null {
  const auth = request.headers.get("authorization") ?? "";
  return auth.startsWith("Bearer ") ? auth.slice(7) : null;
}

export async function POST(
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

  // Não exige conta.ativo aqui de propósito: "entrar como" numa conta
  // inativa (ex: provisionamento parcialmente falho) é justamente o jeito
  // de investigar o que travou. Se a conta não existir de verdade, 404.
  const conta = await buscarContaPorId(id);
  if (!conta) {
    return NextResponse.json(
      { error: "Conta não encontrada." },
      { status: 404 }
    );
  }

  // Dentro de comConta(conta.id, ...): o SELECT abaixo roda contra o banco
  // DAQUELA conta, nunca o banco de controle.
  const suporteUser = await comConta(conta.id, async () => {
    const rows = await sql`
      SELECT id::text, login, nome, categoria, permissoes
      FROM usuarios
      WHERE e_suporte = true
      LIMIT 1
    `;
    return rows[0] ?? null;
  });

  if (!suporteUser) {
    // Não deveria acontecer (toda conta provisionada pela Task 11 ganha um
    // usuário de suporte) — mas uma conta criada antes dessa mudança, ou
    // corrompida por uma falha parcial, não pode virar um 500 silencioso
    // nem, muito menos, cair pra emitir sessão pra outro usuário qualquer.
    return NextResponse.json(
      { error: "Usuário de suporte não encontrado nesta conta." },
      { status: 500 }
    );
  }

  await createSession({
    id: String(suporteUser.id),
    login: String(suporteUser.login),
    nome: String(suporteUser.nome ?? suporteUser.login),
    categoria: String(suporteUser.categoria),
    permissoes: resolvePermissoes(
      String(suporteUser.categoria),
      (suporteUser.permissoes as Permissoes | null) ?? null
    ),
    contaId: conta.id,
  });

  return NextResponse.json({
    ok: true,
    contaId: conta.id,
    slug: conta.slug,
  });
}
