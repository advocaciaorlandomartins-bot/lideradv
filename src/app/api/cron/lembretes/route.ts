import { NextResponse } from "next/server";
import sql from "@/lib/db";
import { enviarMensagemDireta } from "@/lib/prevbot-outbound";
import { montarResumoDiario } from "@/lib/resumo-diario";
import { sincronizarEnvelopesPendentes } from "@/lib/assinaturas-sync";
import { paraCadaContaAtiva } from "@/lib/contas-loop";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BATCH = 30; // máximo por execução

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const resultadosPorConta = await paraCadaContaAtiva(async () => {
    try {
      // Reivindica o lote numa única instrução atômica (CTE + FOR UPDATE SKIP
      // LOCKED + UPDATE já incrementando tentativas) — antes era um SELECT
      // solto seguido de UPDATE só depois de enviar, então duas execuções do
      // cron rodando ao mesmo tempo (ex: um trigger manual em cima do
      // agendado, ou uma reexecução por timeout) liam os MESMOS lembretes
      // pendentes e mandavam a mesma cobrança duas vezes pro cliente.
      const pendentes = await sql`
        WITH claimed AS (
          SELECT l.id
          FROM lembretes_agendados l
          LEFT JOIN clients c ON c.id = l.cliente_id
          WHERE NOT l.enviado
            AND l.enviar_em <= NOW()
            AND l.tentativas < 3
            -- deleted_at: clientes excluídos (soft delete) continuavam
            -- recebendo cobrança e lembretes automáticos, porque a exclusão
            -- não baixava os lembretes já agendados.
            AND (
              c.id IS NULL
              OR (c.bloquear_mensagens IS NOT TRUE AND c.deleted_at IS NULL)
            )
          ORDER BY l.enviar_em ASC
          LIMIT ${BATCH}
          FOR UPDATE OF l SKIP LOCKED
        )
        UPDATE lembretes_agendados l2
        SET tentativas = tentativas + 1
        FROM claimed
        WHERE l2.id = claimed.id
        RETURNING l2.id::text, l2.destinatario_telefone, l2.destinatario_nome, l2.mensagem, l2.tipo
      `;

      let enviados = 0;
      let erros = 0;

      for (const lembrete of pendentes) {
        const id = String(lembrete.id);
        const telefone = String(lembrete.destinatario_telefone ?? "");
        const mensagem = String(lembrete.mensagem ?? "");

        if (!telefone || !mensagem) {
          await sql`
            UPDATE lembretes_agendados
            SET enviado = TRUE, enviado_em = NOW(), erro = 'telefone ou mensagem vazio'
            WHERE id = ${id}::uuid
          `;
          continue;
        }

        const resultado = await enviarMensagemDireta({ telefone, mensagem });

        if (resultado.ok) {
          await sql`
            UPDATE lembretes_agendados
            SET enviado = TRUE, enviado_em = NOW()
            WHERE id = ${id}::uuid
          `;
          enviados++;
        } else {
          await sql`
            UPDATE lembretes_agendados
            SET erro = ${resultado.error ?? "erro desconhecido"}
            WHERE id = ${id}::uuid
          `;
          erros++;
          console.warn(
            `[cron/lembretes] Falha ao enviar ${id}:`,
            resultado.error
          );
        }
      }

      await sql`
        INSERT INTO cron_execucoes (rota, processados, enviados, erros)
        VALUES ('/api/cron/lembretes', ${pendentes.length}, ${enviados}, ${erros})
      `.catch(() => null);

      // Resumo diário pro escritório — roda no mesmo horário (08h) já
      // agendado; não pede um 3º slot de cron (o plano da Vercel só libera 2).
      // Falha aqui não deve derrubar o envio de lembretes que já rodou acima.
      //
      // IMPORTANTE: essa rota é invocada a cada ~15 min em produção — bem mais
      // frequente que o "0 8 * * *" do vercel.json — de propósito: o PrevBot
      // (sistema externo, outro repositório) roda um pinger próprio
      // (iniciarLideradvCronPinger, em src/services/lideradvCron.ts do PrevBot)
      // porque o plano Hobby da Vercel só executa cron 1x/dia, insuficiente pra
      // entregar lembretes de compromisso/cobrança perto do horário certo.
      // Antes disso era inofensivo porque só processava lembretes pendentes
      // (0 na maioria das vezes). O resumo diário, sem essa trava, mandaria a
      // mesma mensagem a cada 15 min — por isso só dispara uma vez por dia,
      // controlado por um marcador dedicado em cron_execucoes.
      const ROTA_RESUMO = "/api/cron/lembretes:resumo-diario";
      let resumoEnviado = false;
      try {
        // O gate de "já rodou hoje" só olhava a DATA, não a hora — como essa
        // rota é chamada a cada ~15 min o dia inteiro (pelo pinger do PrevBot),
        // assim que virava a meia-noite em Brasília a primeira chamada do dia
        // já disparava o resumo na hora, em vez de às 8h como o texto dizia.
        const horaBR = new Date(
          new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" })
        ).getHours();
        const [jaEnviadoHoje] = await sql`
          SELECT id FROM cron_execucoes
          WHERE rota = ${ROTA_RESUMO} AND executado_em::date = (NOW() AT TIME ZONE 'America/Sao_Paulo')::date
          LIMIT 1
        `;
        if (horaBR === 8 && !jaEnviadoHoje) {
          const [cfg] =
            await sql`SELECT telefone FROM escritorio_config LIMIT 1`;
          const telefone = String(cfg?.telefone ?? "").trim();
          if (telefone) {
            const resumo = await montarResumoDiario();
            if (resumo) {
              const envio = await enviarMensagemDireta({
                telefone,
                mensagem: resumo,
              });
              resumoEnviado = envio.ok;
              if (envio.ok) {
                await sql`
                  INSERT INTO cron_execucoes (rota, enviados)
                  VALUES (${ROTA_RESUMO}, 1)
                `.catch(() => null);
              }
            }
          }
        }
      } catch (err) {
        console.error(
          "[cron/lembretes] Falha ao montar/enviar resumo diário:",
          err
        );
      }

      // Verifica envelopes de assinatura "aguardando" — mesmo motivo do
      // resumo diário acima: encadeado aqui em vez de pedir outro cron.
      // Isolado em try/catch próprio, não deve derrubar o que já rodou.
      let envelopesVerificados = 0;
      let envelopesConcluidos = 0;
      try {
        const resultado = await sincronizarEnvelopesPendentes();
        envelopesVerificados = resultado.verificados;
        envelopesConcluidos = resultado.concluidos;
      } catch (err) {
        console.error(
          "[cron/lembretes] Falha ao sincronizar envelopes pendentes:",
          err
        );
      }

      return {
        ok: true,
        processados: pendentes.length,
        enviados,
        erros,
        resumoEnviado,
        envelopesVerificados,
        envelopesConcluidos,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[cron/lembretes]", msg);
      await sql`
        INSERT INTO cron_execucoes (rota, erros, detalhe)
        VALUES ('/api/cron/lembretes', 1, ${msg.slice(0, 500)})
      `.catch(() => null);
      return { error: "Erro interno." };
    }
  });

  // Antes desta task, uma falha total (catch geral) virava HTTP 500 — sinal
  // que o orquestrador usa (lê o status da resposta, não o corpo) pra
  // decidir ok/erros no heartbeat de cron_execucoes. Mover o catch pra
  // dentro do callback por-conta fazia o handler externo sempre devolver
  // 200 mesmo com TODA conta falhando, e o orquestrador gravaria "ok:true"
  // silenciosamente. `error` só aparece no objeto de resultado do catch
  // acima — nenhum caminho de sucesso usa essa chave.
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
