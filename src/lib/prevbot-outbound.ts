import sql, { contaIdAtual } from "./db";
import { buscarContaControladora } from "./contas-db";

const PREVBOT_WEBHOOK_URL = process.env.PREVBOT_WEBHOOK_URL ?? "";

// Achado C3 da revisão final do branch inteiro: PREVBOT_WEBHOOK_URL/KEY
// acima são lidas do env GLOBAL do processo, sem resolução por conta
// nenhuma — o design original desta integração só escopou autenticação de
// ENTRADA (inbound, Task 6), nunca cobriu as chamadas de SAÍDA por conta.
// Assim que uma segunda conta locatária rodar seu próprio cron (lembretes,
// alertas-colaborador — Task 7), os dados REAIS dela (nome/telefone/
// processo de clientes de OUTRO escritório) sairiam pelo número de
// WhatsApp/tenant do PrevBot do próprio Orlando, porque é esse o único
// configurado nessas variáveis.
//
// Fix interino, fail-closed (uma config de saída de verdade por conta é
// trabalho de produto novo, fora de escopo deste plano): só a conta
// CONTROLADORA pode de fato disparar um envio externo daqui. Qualquer
// outra conta vira um no-op logado — nunca um envio real pro tenant
// errado. Em caso de falha ao resolver a conta atual (não deveria
// acontecer num cron/webhook que já entrou via comConta), também nega —
// sem conta confirmada como controladora, a postura segura é não enviar.
async function contaAutorizadaParaEnvioExterno(): Promise<boolean> {
  try {
    const [contaId, controladora] = await Promise.all([
      contaIdAtual(),
      buscarContaControladora(),
    ]);
    return !!controladora && contaId === controladora.id;
  } catch {
    return false;
  }
}

// Resolve o token {{saudacao}} na hora REAL do envio (não quando a
// mensagem foi gerada/agendada) — um lembrete de honorário gerado às 15h
// mas só disparado 10 dias depois, às 8h, precisa dizer "Bom dia", não
// "Boa tarde". Por isso o token fica literal no texto gravado em
// lembretes_agendados e só é substituído aqui, no único ponto por onde
// toda mensagem direta passa antes de sair pro WhatsApp.
function getSaudacao(): string {
  const hora = new Date(
    new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" })
  ).getHours();
  if (hora < 12) return "Bom dia";
  if (hora < 18) return "Boa tarde";
  return "Boa noite";
}

export type PrevBotEvento =
  | "honorario_pago"
  | "processo_deferido"
  | "processo_indeferido"
  | "processo_extinto"
  | "cliente_inativo"
  | "mensagem_direta";

// tenant_id extraído do final da URL do webhook (ex: /webhook/lideradv →
// "lideradv") — mesmo valor usado nos dois eventos que mandam tenant_id
// direto (mensagem_direta e ia_pausada/ia_retomada).
function getTenantId(): string {
  return (
    process.env.PREVBOT_TENANT_ID ??
    PREVBOT_WEBHOOK_URL.split("/").pop() ??
    "lideradv"
  );
}

interface ContatoPrevBot {
  leadId: string;
  prevbotLeadId: string | null;
  telefone: string | null;
  tipoAcao: string | null;
  numeroProcesso: string | null;
}

async function buscarContatoPrevBot(opts: {
  processoId?: string | null;
  clientId?: string | null;
}): Promise<ContatoPrevBot | null> {
  let rows: Array<Record<string, unknown>> = [];

  if (opts.processoId) {
    rows = await sql`
      SELECT
        cl.id::text          AS lead_id,
        cl.prevbot_lead_id,
        cl.telefone,
        p.tipo_acao,
        p.numero             AS numero_processo
      FROM processos p
      JOIN crm_leads cl ON cl.id = p.lead_id
      WHERE p.id = ${opts.processoId}::uuid
        AND cl.origem = 'prevbot'
        AND p.deleted_at IS NULL
      LIMIT 1
    `;
  } else if (opts.clientId) {
    rows = await sql`
      SELECT
        cl.id::text          AS lead_id,
        cl.prevbot_lead_id,
        cl.telefone,
        NULL::text           AS tipo_acao,
        NULL::text           AS numero_processo
      FROM crm_leads cl
      WHERE cl.client_id = ${opts.clientId}::uuid
        AND cl.origem = 'prevbot'
      ORDER BY cl.created_at DESC
      LIMIT 1
    `;
  }

  if (!rows.length) return null;
  const r = rows[0];
  return {
    leadId: String(r.lead_id),
    prevbotLeadId: r.prevbot_lead_id ? String(r.prevbot_lead_id) : null,
    telefone: r.telefone ? String(r.telefone) : null,
    tipoAcao: r.tipo_acao ? String(r.tipo_acao) : null,
    numeroProcesso: r.numero_processo ? String(r.numero_processo) : null,
  };
}

export async function _enviarWebhook(
  key: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; error?: string }> {
  if (!PREVBOT_WEBHOOK_URL)
    return { ok: false, error: "PREVBOT_WEBHOOK_URL não configurada" };
  try {
    const res = await fetch(PREVBOT_WEBHOOK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return { ok: true };
    const text = await res.text().catch(() => "");
    return { ok: false, error: `HTTP ${res.status}: ${text.slice(0, 200)}` };
  } catch (err) {
    return { ok: false, error: String(err).slice(0, 500) };
  }
}

/**
 * Envia uma mensagem de texto diretamente para um número de WhatsApp.
 * Não requer que o contato seja um lead do PrevBot.
 */
export async function enviarMensagemDireta(opts: {
  telefone: string;
  mensagem: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!(await contaAutorizadaParaEnvioExterno())) {
    console.log(
      "[prevbot] enviarMensagemDireta: integração não configurada pra esta conta."
    );
    return { ok: false, error: "integração não configurada pra esta conta" };
  }

  const key = process.env.PREVBOT_WEBHOOK_KEY ?? process.env.PREVBOT_API_KEY;
  if (!key) return { ok: false, error: "PREVBOT_API_KEY não configurada" };

  const telefone = opts.telefone.replace(/\D/g, "");
  if (!telefone) return { ok: false, error: "Telefone inválido" };

  const mensagem = opts.mensagem.replace(/\{\{saudacao\}\}/g, getSaudacao());

  return _enviarWebhook(key, {
    tenant_id: getTenantId(),
    evento: "mensagem_direta",
    telefone,
    dados: { texto: mensagem },
  });
}

/**
 * Avisa o PrevBot quando o toggle "Mensagens automáticas por WhatsApp" do
 * cliente é ligado/desligado no LiderAdv (toggleBloquearMensagensAction em
 * client-actions.ts). Sem isso, o bloqueio só valia pro lado do LiderAdv
 * (lembretes de cobrança/INSS) — a IA conversacional do PrevBot (sistema
 * separado) continuava respondendo normalmente pro mesmo número, porque
 * não tinha como saber do toggle. Bug real reportado pelo Orlando: cliente
 * já convertida (Célia Vieira Rodrigues) continuou recebendo mensagem
 * automática mesmo com o toggle desligado no cadastro dela.
 *
 * Diferente de notificarPrevBot, NÃO é idempotente-pra-sempre — o toggle
 * pode ser ligado e desligado várias vezes pro mesmo cliente, e cada
 * mudança precisa avisar o PrevBot de novo.
 */
export async function notificarPausaAutomaticaPrevBot(opts: {
  telefone: string;
  pausada: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  if (!(await contaAutorizadaParaEnvioExterno())) {
    console.log(
      "[prevbot] notificarPausaAutomaticaPrevBot: integração não configurada pra esta conta."
    );
    return { ok: false, error: "integração não configurada pra esta conta" };
  }

  const key = process.env.PREVBOT_WEBHOOK_KEY ?? process.env.PREVBOT_API_KEY;
  if (!key) return { ok: false, error: "PREVBOT_API_KEY não configurada" };

  const telefone = opts.telefone.replace(/\D/g, "");
  if (!telefone) return { ok: false, error: "Telefone inválido" };

  const resultado = await _enviarWebhook(key, {
    tenant_id: getTenantId(),
    evento: opts.pausada ? "ia_pausada" : "ia_retomada",
    telefone,
  });

  // Sem log em tabela (diferente de notificarPrevBot) — esse evento não
  // precisa de retry automático, mas precisa de ALGUM rastro: sem isso, uma
  // falha (chave errada, PrevBot fora do ar) fica completamente invisível,
  // já que o toggle em si segue dando "sucesso" mesmo se o aviso falhar.
  if (resultado.ok) {
    console.log(
      `[prevbot] ${opts.pausada ? "ia_pausada" : "ia_retomada"} enviado (telefone terminando em ${telefone.slice(-4)})`
    );
  } else {
    console.warn(
      `[prevbot] ${opts.pausada ? "ia_pausada" : "ia_retomada"} falhou (telefone terminando em ${telefone.slice(-4)}):`,
      resultado.error
    );
  }

  return resultado;
}

/**
 * Envia um evento de saída para o PrevBot.
 * - Idempotente: não reenvia o mesmo evento para o mesmo lead.
 * - Registra todas as tentativas em prevbot_webhook_log.
 * - Em caso de falha, o cron /api/cron/prevbot-retries tenta mais 2 vezes.
 */
export async function notificarPrevBot(opts: {
  evento: PrevBotEvento;
  processoId?: string | null;
  clientId?: string | null;
  dados?: Record<string, unknown>;
}): Promise<void> {
  if (!(await contaAutorizadaParaEnvioExterno())) {
    console.log(
      `[prevbot] notificarPrevBot('${opts.evento}'): integração não configurada pra esta conta.`
    );
    return;
  }

  const webhookKey =
    process.env.PREVBOT_WEBHOOK_KEY ?? process.env.PREVBOT_API_KEY;
  if (!webhookKey) return;

  try {
    const contato = await buscarContatoPrevBot({
      processoId: opts.processoId,
      clientId: opts.clientId,
    });
    if (!contato) return; // não é um lead do PrevBot

    // Idempotência: ignora se já foi enviado com sucesso
    const jaEnviado = await sql`
      SELECT id FROM prevbot_webhook_log
      WHERE evento     = ${opts.evento}
        AND crm_lead_id = ${contato.leadId}::uuid
        AND status      = 'enviado'
      LIMIT 1
    `;
    if (jaEnviado.length > 0) return;

    const payload = {
      evento: opts.evento,
      prevbot_lead_id: contato.prevbotLeadId ?? undefined,
      telefone: contato.telefone ?? undefined,
      dados: {
        beneficio: contato.tipoAcao ?? undefined,
        processo_numero: contato.numeroProcesso ?? undefined,
        ...opts.dados,
      },
    };

    // Insere registro no log (UNIQUE evento+lead previne entradas duplicadas)
    const logRows = await sql`
      INSERT INTO prevbot_webhook_log
        (evento, crm_lead_id, prevbot_lead_id, telefone, payload, status)
      VALUES
        (${opts.evento}, ${contato.leadId}::uuid,
         ${contato.prevbotLeadId}, ${contato.telefone},
         ${JSON.stringify(payload)}, 'pendente')
      ON CONFLICT (evento, crm_lead_id) DO NOTHING
      RETURNING id::text
    `;

    // Se ON CONFLICT bloqueou (já existe pendente/falhou aguardando retry), sai
    if (!logRows.length) return;
    const logId = (logRows[0] as { id: string }).id;

    const resultado = await _enviarWebhook(webhookKey, payload);

    if (resultado.ok) {
      await sql`
        UPDATE prevbot_webhook_log
        SET status = 'enviado', tentativas = 1, enviado_em = NOW()
        WHERE id = ${logId}::uuid
      `;
    } else {
      await sql`
        UPDATE prevbot_webhook_log
        SET tentativas = 1, ultimo_erro = ${resultado.error ?? null}
        WHERE id = ${logId}::uuid
      `;
      console.warn(
        `[prevbot] Evento '${opts.evento}' falhou (1/3):`,
        resultado.error
      );
    }
  } catch (err) {
    console.error("[prevbot] notificarPrevBot erro:", err);
  }
}
