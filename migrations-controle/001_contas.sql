-- Migração manual do banco de controle (CONTROLE_DATABASE_URL).
-- Este banco é separado das bases de cada escritório e NUNCA é tocado por
-- /api/db/migrate (que só migra o DATABASE_URL de um escritório individual).
-- Aplicar uma única vez, manualmente, via psql ou Neon SQL editor.

CREATE TABLE contas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  nome TEXT NOT NULL,
  database_url_enc TEXT NOT NULL,
  ativo BOOLEAN NOT NULL DEFAULT true,
  e_conta_controladora BOOLEAN NOT NULL DEFAULT false,
  prevbot_api_key_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX contas_controladora_unica ON contas (e_conta_controladora) WHERE e_conta_controladora;
