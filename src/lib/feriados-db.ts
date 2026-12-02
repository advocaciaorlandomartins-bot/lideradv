import sql from "./db";

export interface Feriado {
  id: string;
  data: string; // yyyy-mm-dd
  nome: string;
  abrangencia: "nacional" | "federal" | "estadual" | "municipal";
  uf: string | null;
  municipio: string | null;
  tribunal: string | null;
  origem: "seed" | "manual";
  ativo: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapFeriado(r: any): Feriado {
  return {
    id: String(r.id),
    data: String(r.data),
    nome: String(r.nome),
    abrangencia: r.abrangencia as Feriado["abrangencia"],
    uf: r.uf ?? null,
    municipio: r.municipio ?? null,
    tribunal: r.tribunal ?? null,
    origem: r.origem as Feriado["origem"],
    ativo: Boolean(r.ativo),
  };
}

/**
 * Calendário de feriados ativos, no formato que o motor de cálculo
 * (`src/lib/prazos/calcular-prazo.ts`) consome diretamente. Sem cache —
 * lê o banco em toda chamada, porque um feriado local recém-criado pela
 * tela de Configurações precisa valer já na próxima chamada, não só
 * depois de um reload de processo/deploy.
 *
 * Sem `tribunal` informado: devolve todo feriado ativo (nacional + local),
 * já que nenhum perfil por tribunal (ex: "Justiça Federal") está ativo
 * ainda — ver Checkpoint B no design doc.
 */
export async function getCalendario(
  tribunal?: string
): Promise<{ data: string; nome: string }[]> {
  const rows = await sql`
    SELECT data::text, nome
    FROM feriados
    WHERE ativo AND (tribunal IS NULL OR tribunal = ${tribunal ?? null}::text OR ${tribunal ?? null}::text IS NULL)
  `;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return rows.map((r: any) => ({
    data: String(r.data),
    nome: String(r.nome),
  }));
}

export async function listarFeriados(): Promise<Feriado[]> {
  const rows = await sql`
    SELECT id::text, data::text, nome, abrangencia, uf, municipio, tribunal, origem, ativo
    FROM feriados
    ORDER BY data ASC
  `;
  return rows.map(mapFeriado);
}

/**
 * Cadastro manual de feriado local (tela de Configurações). `origem`
 * nunca é aceita do chamador — é sempre 'manual' aqui, porque 'seed' é
 * reservado pra migration nacional (Task 2, Step 2).
 */
export async function criarFeriadoLocal(input: {
  data: string;
  nome: string;
  abrangencia: Feriado["abrangencia"];
  uf?: string | null;
  municipio?: string | null;
  tribunal?: string | null;
}): Promise<Feriado> {
  const rows = await sql`
    INSERT INTO feriados (data, nome, abrangencia, uf, municipio, tribunal, origem)
    VALUES (
      ${input.data}::date,
      ${input.nome},
      ${input.abrangencia},
      ${input.uf ?? null},
      ${input.municipio ?? null},
      ${input.tribunal ?? null},
      'manual'
    )
    RETURNING id::text, data::text, nome, abrangencia, uf, municipio, tribunal, origem, ativo
  `;
  return mapFeriado(rows[0]);
}

/**
 * Remove um feriado cadastrado manualmente. A regra "seed não se remove"
 * fica no próprio WHERE (não só no botão escondido da tela): tentar apagar
 * um feriado nacional do seed vira no-op. Devolve true se apagou algo.
 */
export async function removerFeriado(id: string): Promise<boolean> {
  const rows = await sql`
    DELETE FROM feriados
    WHERE id = ${id}::uuid AND origem = 'manual'
    RETURNING id
  `;
  return rows.length > 0;
}
