/**
 * GET /api/db/migrate
 * Aplica migrações idempotentes no banco de dados de TODAS as contas
 * ativas (loop via paraCadaContaAtiva — Task 7). Restrito à conta
 * CONTROLADORA: um admin de uma conta locatária (locação firm) nunca pode
 * disparar uma migração global — só o admin do escritório que controla o
 * sistema como um todo.
 * Chamar uma vez após deploy.
 */

import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { buscarContaControladora } from "@/lib/contas-db";
import { paraCadaContaAtiva } from "@/lib/contas-loop";
import { rodarMigrations } from "@/lib/migrations-lideradv";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  if (session.categoria !== "Administrador(a)") {
    return NextResponse.json(
      { error: "Acesso restrito a administradores." },
      { status: 403 }
    );
  }

  // Não basta ser Administrador(a) — precisa ser admin da conta
  // CONTROLADORA especificamente. O admin de qualquer conta locatária
  // também é "Administrador(a)" dentro da própria conta, mas migração
  // global nunca pode ser disparada por ele.
  const contaControladora = await buscarContaControladora();
  if (!contaControladora || session.contaId !== contaControladora.id) {
    return NextResponse.json(
      { error: "Acesso restrito ao administrador da conta controladora." },
      { status: 403 }
    );
  }

  const resultadosPorConta = await paraCadaContaAtiva(() => rodarMigrations());

  const allOk = resultadosPorConta.every(
    (r) => !r.erro && (r.resultado ?? []).every((m) => m.ok)
  );

  return NextResponse.json({
    ok: allOk,
    contas: resultadosPorConta.map((r) => ({
      contaId: r.conta.id,
      slug: r.conta.slug,
      ok: !r.erro && (r.resultado ?? []).every((m) => m.ok),
      migrations: r.resultado,
      erro: r.erro,
    })),
    message: allOk
      ? "Todas as migrações aplicadas com sucesso em todas as contas."
      : "Algumas migrações falharam em alguma conta — veja 'contas' para detalhes.",
  });
}
