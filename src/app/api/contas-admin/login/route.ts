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

// Rate limit por IP — esta rota fica exposta na internet e não tem como
// reaproveitar nada de rate-limit.ts (todo limitador ali é por-conta,
// usando o `sql` ambiente de db.ts via comConta; este login não tem
// nenhuma conta resolvida ainda, é o que a PRÓPRIA chamada de login
// resolve). Em memória por processo, mesmo padrão simples que o admin.ts
// do PrevBot já usa pro login dele (janela deslizante por IP). Limitação
// aceita: num deploy serverless com múltiplas instâncias, cada instância
// tem seu próprio contador — não é um limite global exato, é defesa em
// profundidade contra força bruta, não a única camada (a própria chave é
// um segredo de alta entropia).
const JANELA_MS = 15 * 60 * 1000;
const MAX_TENTATIVAS = 5;
const tentativasPorIp = new Map<string, { count: number; resetAt: number }>();

function rateLimitExcedido(ip: string): boolean {
  const agora = Date.now();
  const entrada = tentativasPorIp.get(ip);
  if (!entrada || agora > entrada.resetAt) {
    tentativasPorIp.set(ip, { count: 1, resetAt: agora + JANELA_MS });
    return false;
  }
  entrada.count += 1;
  return entrada.count > MAX_TENTATIVAS;
}

export async function POST(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";

  if (rateLimitExcedido(ip)) {
    return NextResponse.json(
      { error: "Muitas tentativas. Tente novamente em alguns minutos." },
      { status: 429 }
    );
  }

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
