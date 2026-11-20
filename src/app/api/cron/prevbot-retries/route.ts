import { NextResponse } from "next/server";
import sql from "@/lib/db";
import { _enviarWebhook } from "@/lib/prevbot-outbound";
import { paraCadaContaAtiva } from "@/lib/contas-loop";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization") ?? "";
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const webhookKey =
    process.env.PREVBOT_WEBHOOK_KEY ?? process.env.PREVBOT_API_KEY;
  if (!webhookKey) {
    return NextResponse.json({
      ok: true,
      skipped: "PREVBOT_WEBHOOK_KEY não configurada",
    });
  }

  const resultadosPorConta = await paraCadaContaAtiva(async () => {
    let enviados = 0;
    let falhos = 0;
    let processados = 0;

    try {
      // Reivindica o lote atomicamente (mesmo padrão de cron/lembretes) —
      // duas execuções concorrentes não pegam mais a mesma linha "pendente".
      const pendentes = await sql`
        WITH claimed AS (
          SELECT id FROM prevbot_webhook_log
          WHERE status = 'pendente' AND tentativas < 3
          ORDER BY created_at ASC
          LIMIT 20
          FOR UPDATE SKIP LOCKED
        )
        UPDATE prevbot_webhook_log w
        SET tentativas = tentativas + 1
        FROM claimed
        WHERE w.id = claimed.id
        RETURNING w.id::text, w.payload, w.tentativas
      `;

      processados = pendentes.length;

      for (const row of pendentes) {
        const logId = String((row as { id: string }).id);
        const novasTentativas = Number(
          (row as { tentativas: number }).tentativas
        );
        const payload = (row as { payload: Record<string, unknown> }).payload;

        const resultado = await _enviarWebhook(webhookKey, payload);

        if (resultado.ok) {
          await sql`
            UPDATE prevbot_webhook_log
            SET status = 'enviado', enviado_em = NOW()
            WHERE id = ${logId}::uuid
          `;
          enviados++;
        } else {
          const novoStatus = novasTentativas >= 3 ? "falhou" : "pendente";
          await sql`
            UPDATE prevbot_webhook_log
            SET tentativas  = ${novasTentativas},
                status      = ${novoStatus},
                ultimo_erro = ${resultado.error ?? null}
            WHERE id = ${logId}::uuid
          `;
          falhos++;
          console.warn(
            `[prevbot-retries] Tentativa ${novasTentativas}/3 falhou (${logId}):`,
            resultado.error
          );
        }
      }
    } catch (err) {
      console.error("[prevbot-retries] Erro:", err);
      return { ok: false, error: String(err) };
    }

    return {
      ok: true,
      processados,
      enviados,
      falhos,
    };
  });

  // Antes desta task, uma falha total (catch geral) virava HTTP 500 — sinal
  // que o orquestrador usa (lê o status da resposta, não o corpo) pra
  // decidir ok/erros no heartbeat de cron_execucoes. Mover o catch pra
  // dentro do callback por-conta fazia o handler externo sempre devolver
  // 200 mesmo com TODA conta falhando. `error` só aparece no objeto de
  // resultado do catch geral acima — o caminho de sucesso não usa essa
  // chave.
  const algumaContaFalhouTotalmente = resultadosPorConta.some(
    (r) => !!r.erro || !!(r.resultado as { error?: string } | undefined)?.error
  );

  return NextResponse.json(
    {
      ok: !algumaContaFalhouTotalmente,
      contas: resultadosPorConta.map((r) => ({
        contaId: r.conta.id,
        slug: r.conta.slug,
        resultado: r.resultado,
        erro: r.erro,
      })),
    },
    algumaContaFalhouTotalmente ? { status: 500 } : undefined
  );
}
