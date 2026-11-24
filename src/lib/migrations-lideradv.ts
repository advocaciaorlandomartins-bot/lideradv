/**
 * Migrações idempotentes aplicadas no banco da conta ATUAL no contexto
 * (lê `sql` ambiente, igual a qualquer outro arquivo do projeto) — só pode
 * ser chamada de dentro de um escopo comConta(...) (ou de uma
 * requisição com cookie/token já resolvido pra uma conta).
 *
 * Lista movida verbatim de src/app/api/db/migrate/route.ts (Task 7):
 * route.ts agora só resolve auth/escopo e chama paraCadaContaAtiva(() =>
 * rodarMigrations()); a Task 11 (Phase 5) importa esta mesma função
 * diretamente, dentro de comConta(novaContaId, rodarMigrations), pro caso
 * de uma única conta nova, em vez de duplicar esta lista.
 */

import sql from "./db";

export async function rodarMigrations(): Promise<
  { name: string; ok: boolean; error?: string }[]
> {
  const migrations: { name: string; ok: boolean; error?: string }[] = [];

  async function run(name: string, query: () => Promise<unknown>) {
    try {
      await query();
      migrations.push({ name, ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Mask internal details in production
      const safeMsg =
        process.env.NODE_ENV === "production"
          ? msg.replace(
              /\b(?:password|secret|key|token)\b[^\s]*/gi,
              "[redacted]"
            )
          : msg;
      migrations.push({ name, ok: false, error: safeMsg });
    }
  }

  await run(
    "crm_leads.contrato_id",
    () => sql`ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS contrato_id TEXT`
  );

  await run(
    "crm_leads.contrato_status",
    () =>
      sql`ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS contrato_status TEXT`
  );

  // Adiciona CHECK constraint apenas se a coluna ainda não a tem
  await run(
    "crm_leads.contrato_status CHECK",
    () =>
      sql`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'crm_leads_contrato_status_check'
        ) THEN
          ALTER TABLE crm_leads
            ADD CONSTRAINT crm_leads_contrato_status_check
            CHECK (contrato_status IN ('aguardando_assinatura', 'assinado'));
        END IF;
      END $$
    `
  );

  await run(
    "crm_leads.contrato_url",
    () => sql`ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS contrato_url TEXT`
  );

  await run(
    "crm_leads.contrato_assinado_em",
    () =>
      sql`ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS contrato_assinado_em TIMESTAMPTZ`
  );

  await run(
    "processos.deleted_at",
    () =>
      sql`ALTER TABLE processos ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`
  );

  await run(
    "clients.deleted_at",
    () =>
      sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`
  );

  await run(
    "password_reset_tokens",
    () => sql`
      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        token      TEXT PRIMARY KEY,
        usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL,
        used       BOOLEAN NOT NULL DEFAULT FALSE
      )
    `
  );

  await run(
    "crm_leads.prevbot_lead_id",
    () =>
      sql`ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS prevbot_lead_id TEXT`
  );

  await run(
    "prevbot_webhook_log",
    () => sql`
      CREATE TABLE IF NOT EXISTS prevbot_webhook_log (
        id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        evento          TEXT NOT NULL,
        crm_lead_id     UUID NOT NULL REFERENCES crm_leads(id) ON DELETE CASCADE,
        prevbot_lead_id TEXT,
        telefone        TEXT,
        payload         JSONB,
        status          TEXT NOT NULL DEFAULT 'pendente',
        tentativas      INT  NOT NULL DEFAULT 0,
        ultimo_erro     TEXT,
        enviado_em      TIMESTAMPTZ,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(evento, crm_lead_id)
      )
    `
  );

  await run(
    "lgpd_solicitacoes",
    () => sql`
      CREATE TABLE IF NOT EXISTS lgpd_solicitacoes (
        id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        tipo         TEXT        NOT NULL,
        entidade     TEXT        NOT NULL,
        entidade_id  TEXT,
        motivo       TEXT,
        executado_por TEXT       NOT NULL DEFAULT 'sistema',
        executado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `
  );

  await run(
    "ia_peticoes",
    () => sql`
      CREATE TABLE IF NOT EXISTS ia_peticoes (
        id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        area         TEXT        NOT NULL,
        tipo_peticao TEXT        NOT NULL,
        titulo       TEXT        NOT NULL,
        texto        TEXT        NOT NULL,
        resumo       TEXT,
        tags         TEXT[]      NOT NULL DEFAULT '{}',
        aprovada     BOOLEAN     NOT NULL DEFAULT FALSE,
        vezes_usada  INTEGER     NOT NULL DEFAULT 0,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `
  );

  await run(
    "ia_peticoes.idx_area",
    () => sql`
      CREATE INDEX IF NOT EXISTS ia_peticoes_area_idx ON ia_peticoes (area, aprovada)
    `
  );

  await run(
    "ia_peticoes.processo_id",
    () =>
      sql`ALTER TABLE ia_peticoes ADD COLUMN IF NOT EXISTS processo_id UUID REFERENCES processos(id) ON DELETE SET NULL`
  );

  await run(
    "ia_peticoes.cliente_id",
    () =>
      sql`ALTER TABLE ia_peticoes ADD COLUMN IF NOT EXISTS cliente_id UUID REFERENCES clients(id) ON DELETE SET NULL`
  );

  await run(
    "ia_peticoes.idx_processo",
    () =>
      sql`CREATE INDEX IF NOT EXISTS ia_peticoes_processo_idx ON ia_peticoes (processo_id) WHERE processo_id IS NOT NULL`
  );

  await run(
    "ia_peticoes.created_by",
    () =>
      sql`ALTER TABLE ia_peticoes ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES usuarios(id) ON DELETE SET NULL`
  );

  await run(
    "testes_comportamentais",
    () => sql`
      CREATE TABLE IF NOT EXISTS testes_comportamentais (
        id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        nome_candidato  TEXT        NOT NULL,
        cargo_vaga      TEXT,
        pontuacao_a     INT         NOT NULL DEFAULT 0,
        pontuacao_b     INT         NOT NULL DEFAULT 0,
        pontuacao_c     INT         NOT NULL DEFAULT 0,
        pontuacao_d     INT         NOT NULL DEFAULT 0,
        perfil_dominante TEXT       NOT NULL DEFAULT '',
        funcao_sugerida TEXT        NOT NULL DEFAULT '',
        pontos_fortes   TEXT,
        pontos_atencao  TEXT,
        recomendacao    TEXT        NOT NULL DEFAULT '',
        pergunta_entrevista TEXT,
        respostas       JSONB       NOT NULL DEFAULT '[]',
        created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_by      UUID        REFERENCES usuarios(id) ON DELETE SET NULL
      )
    `
  );

  await run(
    "testes_comportamentais.idx_created_at",
    () =>
      sql`CREATE INDEX IF NOT EXISTS testes_comportamentais_created_at_idx ON testes_comportamentais (created_at DESC)`
  );

  await run(
    "atualizacoes_legais",
    () => sql`
      CREATE TABLE IF NOT EXISTS atualizacoes_legais (
        id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        titulo                TEXT        NOT NULL,
        resumo                TEXT,
        url                   TEXT,
        data_publicacao       DATE        NOT NULL,
        secao_dou             TEXT,
        orgao                 TEXT,
        tipo                  TEXT        NOT NULL DEFAULT 'diario_oficial',
        impacto               TEXT        NOT NULL DEFAULT 'baixo',
        analise_ia            TEXT,
        o_que_muda            TEXT,
        acao_recomendada      TEXT,
        tipos_afetados        TEXT[]      NOT NULL DEFAULT '{}',
        lida                  BOOLEAN     NOT NULL DEFAULT FALSE,
        fonte                 TEXT        NOT NULL DEFAULT 'dou',
        created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `
  );

  await run(
    "atualizacoes_legais.idx_data",
    () =>
      sql`CREATE INDEX IF NOT EXISTS atualizacoes_legais_data_idx ON atualizacoes_legais (data_publicacao DESC, impacto)`
  );

  await run(
    "atualizacoes_legais.idx_lida",
    () =>
      sql`CREATE INDEX IF NOT EXISTS atualizacoes_legais_lida_idx ON atualizacoes_legais (lida) WHERE lida = FALSE`
  );

  await run(
    "compromissos.cliente_id",
    () =>
      sql`ALTER TABLE compromissos ADD COLUMN IF NOT EXISTS cliente_id UUID REFERENCES clients(id) ON DELETE SET NULL`
  );

  // Marca quando o cliente confirmou presença respondendo "SIM" ao convite de
  // WhatsApp — antes disso o convite pedia confirmação mas nada processava a
  // resposta, então o escritório nunca sabia quem realmente tinha confirmado.
  await run(
    "compromissos.confirmado_em",
    () =>
      sql`ALTER TABLE compromissos ADD COLUMN IF NOT EXISTS confirmado_em TIMESTAMPTZ`
  );

  await run(
    "mensagens_config",
    () => sql`
      CREATE TABLE IF NOT EXISTS mensagens_config (
        id         INT  PRIMARY KEY DEFAULT 1,
        config     JSONB NOT NULL DEFAULT '{}',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT mensagens_config_single CHECK (id = 1)
      )
    `
  );

  await run(
    "mensagens_config.seed",
    () =>
      sql`INSERT INTO mensagens_config (id, config) VALUES (1, '{}') ON CONFLICT (id) DO NOTHING`
  );

  await run(
    "cron_execucoes",
    () => sql`
      CREATE TABLE IF NOT EXISTS cron_execucoes (
        id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        rota         TEXT        NOT NULL,
        executado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        processados  INT         NOT NULL DEFAULT 0,
        enviados     INT         NOT NULL DEFAULT 0,
        erros        INT         NOT NULL DEFAULT 0,
        detalhe      TEXT
      )
    `
  );

  await run(
    "cron_execucoes.idx_rota",
    () =>
      sql`CREATE INDEX IF NOT EXISTS cron_execucoes_rota_idx ON cron_execucoes (rota, executado_em DESC)`
  );

  // Liga perícia ao compromisso da agenda que representa o mesmo evento —
  // sem isso, editar a data de uma perícia (Controles → Perícias) não tinha
  // como refletir no compromisso correspondente na Agenda, nem avisar o
  // cliente da remarcação (cada um vivia em tabela própria, sem vínculo).
  await run(
    "pericias.compromisso_id",
    () =>
      sql`ALTER TABLE pericias ADD COLUMN IF NOT EXISTS compromisso_id UUID REFERENCES compromissos(id) ON DELETE SET NULL`
  );

  // Sem isso, quando um cliente é menor/incapaz não havia como o sistema
  // saber sozinho qual dos modelos (com/sem responsável legal) usar na
  // tela de Assinaturas — a escolha era 100% manual mesmo quando o
  // conteúdo dos dois modelos já é sempre o mesmo, só muda a presença do
  // responsável.
  await run(
    "modelos_documento.requer_responsavel_legal",
    () =>
      sql`ALTER TABLE modelos_documento ADD COLUMN IF NOT EXISTS requer_responsavel_legal BOOLEAN NOT NULL DEFAULT FALSE`
  );

  // OAB sozinho (só o número) não identifica o advogado de verdade — cada UF
  // tem sua própria numeração, então "9244" existe repetido em vários
  // estados. Necessário pra montar corretamente "Nome, OAB/UF nº" nos
  // modelos de documento (contrato, procuração etc.).
  await run(
    "colaboradores.oab_uf",
    () =>
      sql`ALTER TABLE colaboradores ADD COLUMN IF NOT EXISTS oab_uf VARCHAR(2)`
  );

  // Endereço do colaborador — pra ele mesmo poder manter atualizado na tela
  // "Meus Dados" (autoatendimento), sem depender de avisar o admin toda vez
  // que mudar de endereço.
  await run("colaboradores.endereco", async () => {
    await sql`ALTER TABLE colaboradores ADD COLUMN IF NOT EXISTS cep TEXT`;
    await sql`ALTER TABLE colaboradores ADD COLUMN IF NOT EXISTS street TEXT`;
    await sql`ALTER TABLE colaboradores ADD COLUMN IF NOT EXISTS addr_number TEXT`;
    await sql`ALTER TABLE colaboradores ADD COLUMN IF NOT EXISTS complement TEXT`;
    await sql`ALTER TABLE colaboradores ADD COLUMN IF NOT EXISTS neighborhood TEXT`;
    await sql`ALTER TABLE colaboradores ADD COLUMN IF NOT EXISTS city TEXT`;
    await sql`ALTER TABLE colaboradores ADD COLUMN IF NOT EXISTS state TEXT`;
  });

  // "Arquivos" do colaborador (ex: contrato de parceria assinado) reaproveita
  // a mesma tabela `documentos` já usada por processo/cliente/perícia — só
  // precisa entrar na lista de entity_type permitidos.
  await run("documentos.entity_type_colaborador", async () => {
    await sql`ALTER TABLE documentos DROP CONSTRAINT IF EXISTS documentos_entity_type_check`;
    await sql`ALTER TABLE documentos ADD CONSTRAINT documentos_entity_type_check CHECK (entity_type IN ('processo','cliente','pericia','colaborador'))`;
  });

  // Guarda o detalhamento (percentual, retroativo, salários) usado para
  // calcular o valor de um lançamento "aguardando resultado" — antes só o
  // total final era salvo, então "Registrar resultado" não sabia o que
  // tinha sido combinado originalmente.
  await run("lancamentos.combinado_meta", async () => {
    await sql`ALTER TABLE lancamentos ADD COLUMN IF NOT EXISTS combinado_meta JSONB`;
  });

  // Estado da OAB do escritório — pra aparecer nos documentos junto com o
  // número da OAB (ex: OAB/SP nº 14381).
  await run(
    "escritorio_config.oab_uf",
    () =>
      sql`ALTER TABLE escritorio_config ADD COLUMN IF NOT EXISTS oab_uf VARCHAR(2)`
  );

  // Amarra um modelo a um ou mais tipos de benefício (slugs do PrevBot:
  // bpc_loas, salario_maternidade etc.) — pedido do Orlando (2026-10-31):
  // quando o PrevBot manda o benefício no payload do contrato automático,
  // o LiderAdv precisa saber SOZINHO quais outros documentos (Termo
  // BPC-LOAS, Declaração de Renúncia Bolsa Família, Termo de
  // Representação, Formulário LOAS) entram no mesmo envelope, sem depender
  // de um admin selecionar manualmente. Null/vazio = modelo não entra em
  // nenhum bundle automático (continua só manual, como hoje).
  await run(
    "modelos_documento.beneficios_aplicaveis",
    () =>
      sql`ALTER TABLE modelos_documento ADD COLUMN IF NOT EXISTS beneficios_aplicaveis TEXT[]`
  );

  // Usuário sintético de suporte (Task 11, provisionamento multi-conta):
  // "entrar como" (Task 12) emite sessão pra esse usuário, nunca pra um
  // membro real da equipe da firma — precisa de uma coluna própria pra
  // nunca ser confundido com um usuário normal em nenhuma lista/filtro.
  await run(
    "usuarios.e_suporte",
    () =>
      sql`ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS e_suporte BOOLEAN NOT NULL DEFAULT FALSE`
  );

  // Calendário de feriados (Task 2, calculadora de prazo fatal) — sem coluna
  // de conta: o banco inteiro já é de um único escritório (ver design doc),
  // "nacional" vs "local" é só uma questão de quem inseriu a linha (seed vs
  // tela de Configurações). UNIQUE(data, nome) é o que torna o seed abaixo
  // idempotente via ON CONFLICT.
  await run(
    "feriados",
    () => sql`
      CREATE TABLE IF NOT EXISTS feriados (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        data DATE NOT NULL,
        nome TEXT NOT NULL,
        abrangencia TEXT NOT NULL CHECK (abrangencia IN ('nacional','federal','estadual','municipal')),
        uf TEXT,
        municipio TEXT,
        tribunal TEXT,
        origem TEXT NOT NULL DEFAULT 'manual',
        ativo BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(data, nome)
      )
    `
  );

  await run(
    "feriados.idx_data",
    () =>
      sql`CREATE INDEX IF NOT EXISTS feriados_data_idx ON feriados (data) WHERE ativo`
  );

  // Seed dos 8 feriados nacionais fixos já em produção hoje em
  // publicacoes-datas.ts (FERIADOS_FIXOS) — só esses, nada móvel/regional
  // (Carnaval, Semana Santa, Corpus Christi ficam de fora de propósito, ver
  // seção "Justiça Federal" do design doc). ON CONFLICT (data, nome) DO
  // NOTHING torna esta migration segura de rodar de novo em toda conta.
  await run(
    "feriados.seed_nacional",
    () => sql`
      INSERT INTO feriados (data, nome, abrangencia, origem) VALUES
        ('2026-01-01', 'Confraternização Universal', 'nacional', 'seed'),
        ('2026-04-21', 'Tiradentes', 'nacional', 'seed'),
        ('2026-05-01', 'Dia do Trabalho', 'nacional', 'seed'),
        ('2026-09-07', 'Independência do Brasil', 'nacional', 'seed'),
        ('2026-10-12', 'Nossa Senhora Aparecida', 'nacional', 'seed'),
        ('2026-11-02', 'Finados', 'nacional', 'seed'),
        ('2026-11-15', 'Proclamação da República', 'nacional', 'seed'),
        ('2026-12-25', 'Natal', 'nacional', 'seed'),
        ('2027-01-01', 'Confraternização Universal', 'nacional', 'seed'),
        ('2027-04-21', 'Tiradentes', 'nacional', 'seed'),
        ('2027-05-01', 'Dia do Trabalho', 'nacional', 'seed'),
        ('2027-09-07', 'Independência do Brasil', 'nacional', 'seed'),
        ('2027-10-12', 'Nossa Senhora Aparecida', 'nacional', 'seed'),
        ('2027-11-02', 'Finados', 'nacional', 'seed'),
        ('2027-11-15', 'Proclamação da República', 'nacional', 'seed'),
        ('2027-12-25', 'Natal', 'nacional', 'seed'),
        ('2028-01-01', 'Confraternização Universal', 'nacional', 'seed'),
        ('2028-04-21', 'Tiradentes', 'nacional', 'seed'),
        ('2028-05-01', 'Dia do Trabalho', 'nacional', 'seed'),
        ('2028-09-07', 'Independência do Brasil', 'nacional', 'seed'),
        ('2028-10-12', 'Nossa Senhora Aparecida', 'nacional', 'seed'),
        ('2028-11-02', 'Finados', 'nacional', 'seed'),
        ('2028-11-15', 'Proclamação da República', 'nacional', 'seed'),
        ('2028-12-25', 'Natal', 'nacional', 'seed'),
        ('2029-01-01', 'Confraternização Universal', 'nacional', 'seed'),
        ('2029-04-21', 'Tiradentes', 'nacional', 'seed'),
        ('2029-05-01', 'Dia do Trabalho', 'nacional', 'seed'),
        ('2029-09-07', 'Independência do Brasil', 'nacional', 'seed'),
        ('2029-10-12', 'Nossa Senhora Aparecida', 'nacional', 'seed'),
        ('2029-11-02', 'Finados', 'nacional', 'seed'),
        ('2029-11-15', 'Proclamação da República', 'nacional', 'seed'),
        ('2029-12-25', 'Natal', 'nacional', 'seed'),
        ('2030-01-01', 'Confraternização Universal', 'nacional', 'seed'),
        ('2030-04-21', 'Tiradentes', 'nacional', 'seed'),
        ('2030-05-01', 'Dia do Trabalho', 'nacional', 'seed'),
        ('2030-09-07', 'Independência do Brasil', 'nacional', 'seed'),
        ('2030-10-12', 'Nossa Senhora Aparecida', 'nacional', 'seed'),
        ('2030-11-02', 'Finados', 'nacional', 'seed'),
        ('2030-11-15', 'Proclamação da República', 'nacional', 'seed'),
        ('2030-12-25', 'Natal', 'nacional', 'seed')
      ON CONFLICT (data, nome) DO NOTHING
    `
  );

  return migrations;
}
