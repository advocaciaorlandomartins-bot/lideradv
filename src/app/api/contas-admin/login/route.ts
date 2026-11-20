/**
 * POST /api/contas-admin/login
 * Auth do painel de contas (superadmin) — SEM relação com `usuarios`/sessão
 * de nenhum escritório: compara a chave recebida contra CONTAS_ADMIN_KEY
 * (segredo próprio, só pra quem administra contas) e, se conferir, emite um
 * token assinado (signContasAdminToken, Task 10) que as outras duas rotas
 * deste painel exigem via Authorization: Bearer.
 */

import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { signContasAdminToken } from "@/lib/contas-admin-auth";

export const dynamic = "force-dynamic";

// Mesmo padrão de comparação em tempo constante usado em todo o projeto pra
// qualquer segredo comparado contra input externo (CRON_SECRET em
// cerebro/scheduler/route.ts, assinatura de cookie em session-cookie.ts) —
// nunca "===" direto, e trata tamanhos diferentes sem lançar.
function chaveConfere(recebida: string, esperada: string): boolean {
  try {
    const a = Buffer.from(recebida);
    const b = Buffer.from(esperada);
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const chaveEsperada = process.env.CONTAS_ADMIN_KEY;
  if (!chaveEsperada) {
    // Sem a env var não há segredo contra o qual comparar — nega por
    // padrão em vez de aceitar qualquer chave recebida.
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const chave = typeof body?.key === "string" ? body.key : "";

  if (!chaveConfere(chave, chaveEsperada)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  return NextResponse.json({ token: signContasAdminToken() });
}
