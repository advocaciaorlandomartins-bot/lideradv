import { neon } from "@neondatabase/serverless";
import { cifrar } from "./contas-crypto";

// Banco de controle (lideradv_controle) — tabela `contas`, uma linha por
// escritório. Separado das bases de cada escritório (cada uma tem seu
// próprio DATABASE_URL, armazenado aqui cifrado em database_url_enc).
// Esta é a ÚNICA conexão global intencional do sistema: só toca a tabela
// `contas`, nunca dados de um escritório. Nenhum outro módulo deve
// consultar essa tabela diretamente — tudo passa por aqui.
const sql = neon(process.env.CONTROLE_DATABASE_URL!);

export interface Conta {
  id: string;
  slug: string;
  nome: string;
  databaseUrlEnc: string;
  ativo: boolean;
  eContaControladora: boolean;
  prevbotApiKeyHash: string | null;
  createdAt: string;
}

// Alias das colunas snake_case da tabela para o formato camelCase da
// interface Conta — decisão deliberada (ver brief da Task 3): decifrar()
// nunca é chamado aqui, só em db.ts (Task 4).
const SELECT_COLUMNS = `
  id::text,
  slug,
  nome,
  database_url_enc AS "databaseUrlEnc",
  ativo,
  e_conta_controladora AS "eContaControladora",
  prevbot_api_key_hash AS "prevbotApiKeyHash",
  created_at::text AS "createdAt"
`;

function mapRow(row: Record<string, unknown>): Conta {
  return {
    id: row.id as string,
    slug: row.slug as string,
    nome: row.nome as string,
    databaseUrlEnc: row.databaseUrlEnc as string,
    ativo: row.ativo as boolean,
    eContaControladora: row.eContaControladora as boolean,
    prevbotApiKeyHash: (row.prevbotApiKeyHash as string | null) ?? null,
    createdAt: row.createdAt as string,
  };
}

export async function buscarContaPorId(id: string): Promise<Conta | null> {
  const rows = await sql`
    SELECT ${sql.unsafe(SELECT_COLUMNS)}
    FROM contas
    WHERE id = ${id}
  `;
  if (rows.length === 0) return null;
  return mapRow(rows[0]);
}

export async function buscarContaPorSlug(slug: string): Promise<Conta | null> {
  const rows = await sql`
    SELECT ${sql.unsafe(SELECT_COLUMNS)}
    FROM contas
    WHERE slug = ${slug}
  `;
  if (rows.length === 0) return null;
  return mapRow(rows[0]);
}

export async function buscarContaControladora(): Promise<Conta | null> {
  const rows = await sql`
    SELECT ${sql.unsafe(SELECT_COLUMNS)}
    FROM contas
    WHERE e_conta_controladora
  `;
  if (rows.length === 0) return null;
  return mapRow(rows[0]);
}

export async function buscarContaPorApiKeyHash(
  hash: string
): Promise<Conta | null> {
  const rows = await sql`
    SELECT ${sql.unsafe(SELECT_COLUMNS)}
    FROM contas
    WHERE prevbot_api_key_hash = ${hash} AND ativo
  `;
  if (rows.length === 0) return null;
  return mapRow(rows[0]);
}

export async function listarContasAtivas(): Promise<Conta[]> {
  const rows = await sql`
    SELECT ${sql.unsafe(SELECT_COLUMNS)}
    FROM contas
    WHERE ativo
    ORDER BY nome
  `;
  return rows.map(mapRow);
}

// I5 (achado da revisão final, parcial): listarContasAtivas sozinha deixa
// uma conta que falhou o provisionamento (ativo=false, ver route.ts)
// invisível no painel admin, sem jeito nenhum de inspecionar o que
// aconteceu. Mesmo SELECT_COLUMNS/ORDER BY de listarContasAtivas, só sem
// o filtro `WHERE ativo` — o painel (GET /api/contas-admin) decide o que
// fazer com `ativo=false` na própria listagem, não aqui.
export async function listarTodasContas(): Promise<Conta[]> {
  const rows = await sql`
    SELECT ${sql.unsafe(SELECT_COLUMNS)}
    FROM contas
    ORDER BY nome
  `;
  return rows.map(mapRow);
}

export async function criarConta(dados: {
  slug: string;
  nome: string;
  databaseUrl: string;
  prevbotApiKeyHash?: string;
  // Omitido (ou undefined) = true, pra não quebrar quem já chama criarConta
  // sem esse campo (script avulso da Task 5). Task 11 passa `false`
  // explicitamente, pra nunca existir — nem por um instante — uma linha
  // `ativo=true` sem migration nem usuário nenhum (o INSERT puro, sem esse
  // parâmetro, nasceria ativo=true por padrão do schema).
  ativo?: boolean;
}): Promise<Conta> {
  const databaseUrlEnc = cifrar(dados.databaseUrl);
  const rows = await sql`
    INSERT INTO contas (slug, nome, database_url_enc, prevbot_api_key_hash, ativo)
    VALUES (${dados.slug}, ${dados.nome}, ${databaseUrlEnc}, ${dados.prevbotApiKeyHash ?? null}, ${dados.ativo ?? true})
    RETURNING ${sql.unsafe(SELECT_COLUMNS)}
  `;
  return mapRow(rows[0]);
}

export async function atualizarConta(
  id: string,
  campos: Partial<Pick<Conta, "nome" | "ativo" | "prevbotApiKeyHash">>
): Promise<Conta> {
  const rows = await sql`
    UPDATE contas
    SET
      nome = COALESCE(${campos.nome ?? null}, nome),
      ativo = COALESCE(${campos.ativo ?? null}, ativo),
      prevbot_api_key_hash = CASE
        WHEN ${"prevbotApiKeyHash" in campos} THEN ${campos.prevbotApiKeyHash ?? null}
        ELSE prevbot_api_key_hash
      END
    WHERE id = ${id}
    RETURNING ${sql.unsafe(SELECT_COLUMNS)}
  `;
  if (rows.length === 0) {
    throw new Error(`Conta ${id} não encontrada.`);
  }
  return mapRow(rows[0]);
}
