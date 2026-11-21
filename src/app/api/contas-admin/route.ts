/**
 * GET  /api/contas-admin — lista TODAS as contas (escritórios), ativas e
 *      inativas (achado I5 da revisão final: sem isso, uma conta que falhou
 *      o provisionamento fica invisível, sem jeito de inspecionar o que
 *      aconteceu — a listagem já devolve o campo `ativo` de cada uma).
 * POST /api/contas-admin — provisiona uma conta nova de ponta a ponta.
 *
 * Ambas exigem Authorization: Bearer <token do /api/contas-admin/login>.
 *
 * POST, em ordem:
 *   1. valida slug/nome e confirma que o slug ainda não existe.
 *   2. cria o branch Neon a partir do molde (criarBranchParaConta, Task 9).
 *   3. registra a linha em `contas` (criarConta, Task 3) JÁ com ativo=false
 *      explícito — nunca existe, nem por um instante, uma linha ativo=true
 *      sem migration nem usuário nenhum (o schema default dessa coluna é
 *      true; sem passar `ativo: false` no próprio INSERT, haveria uma
 *      janela até um atualizarConta(...) separado fechar ela depois).
 *   4. roda as migrations (rodarMigrations, Task 7) dentro de
 *      comContaEmProvisionamento(novaConta.id, ...) — variante de comConta
 *      que não exige ativo=true (achado C1 da revisão final; ver db.ts) —
 *      só nessa conta nova, não no loop global de /api/db/migrate.
 *   5. cria o usuário Administrador(a) da firma, o usuário sintético de
 *      suporte (e_suporte=true, ativo=true, design doc "entrar como") e a
 *      linha inicial de escritorio_config (achado I2).
 *   6. só então volta ativo=true.
 *
 * Qualquer falha entre os passos 3 e 6 deixa a conta com ativo=false (nunca
 * alcançável por login — nem cookie nem bearer, ver db.ts/resolverContaAtual)
 * e devolve o id da linha (se já existir) na resposta de erro, pra inspeção
 * manual — nunca um 500 silencioso sem rastro. Uma falha entre os passos 2 e
 * 3 (branch Neon real criado, criarConta seguinte falhando) devolve
 * branchId + slug na resposta de erro, pelo mesmo motivo: sem isso, esse
 * branch cobrado ficaria sem rastro nenhum no sistema.
 */

import crypto from "crypto";
import { NextResponse } from "next/server";
import { verifyContasAdminToken } from "@/lib/contas-admin-auth";
import {
  criarConta,
  listarTodasContas,
  atualizarConta,
  buscarContaPorSlug,
} from "@/lib/contas-db";
import { criarBranchParaConta } from "@/lib/neon-provisionamento";
import sql, { comConta, comContaEmProvisionamento } from "@/lib/db";
import { rodarMigrations } from "@/lib/migrations-lideradv";
import { hashApiKey } from "@/lib/contas-crypto";

export const dynamic = "force-dynamic";

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function tokenDoHeader(request: Request): string | null {
  const auth = request.headers.get("authorization") ?? "";
  return auth.startsWith("Bearer ") ? auth.slice(7) : null;
}

function naoAutorizado() {
  return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
}

// Saúde básica de uma conta (design doc: "ver saúde básica — login ok,
// contagem de colaboradores/clientes"), usada pelo painel admin
// (src/app/contas-admin/page.tsx). comConta(contaId, ...) por si só já
// prova "login ok" — se a conta estiver inacessível (banco fora do ar,
// credencial inválida etc.), a query abaixo lança e cai no catch, que
// devolve ok:false em vez de derrubar a listagem inteira.
async function saudeDaConta(contaId: string): Promise<{
  ok: boolean;
  colaboradores: number;
  clientes: number;
  erro?: string;
}> {
  try {
    const [colaboradoresRows, clientesRows] = await comConta(contaId, () =>
      Promise.all([
        sql`SELECT COUNT(*)::int AS n FROM colaboradores WHERE status = 'ativo'`,
        sql`SELECT COUNT(*)::int AS n FROM clients WHERE deleted_at IS NULL`,
      ])
    );
    return {
      ok: true,
      colaboradores: Number(colaboradoresRows[0]?.n ?? 0),
      clientes: Number(clientesRows[0]?.n ?? 0),
    };
  } catch (err) {
    return {
      ok: false,
      colaboradores: 0,
      clientes: 0,
      erro: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function GET(request: Request) {
  const token = tokenDoHeader(request);
  if (!token || !verifyContasAdminToken(token)) return naoAutorizado();

  // I5 (achado da revisão final, parcial): lista TODAS as contas, não só
  // as ativas — senão uma conta que falhou o provisionamento (ativo=false)
  // fica invisível no painel admin, sem jeito nenhum de inspecionar o que
  // aconteceu (a outra metade do achado — recusar PATCH {ativo:true} numa
  // conta incompletamente provisionada — está fora de escopo aqui, ver
  // task-14-brief.md).
  const contas = await listarTodasContas();

  // Sequencial, não Promise.all — mesmo motivo de paraCadaContaAtiva
  // (contas-loop.ts): mantém a carga em cada banco previsível e a
  // atribuição de erro inequívoca. Número de contas esperado aqui é
  // pequeno (painel superadmin interno, não um loop de produção em cron),
  // então latência total não é uma preocupação real.
  const contasComSaude = [];
  for (const c of contas) {
    contasComSaude.push({
      id: c.id,
      slug: c.slug,
      nome: c.nome,
      ativo: c.ativo,
      eContaControladora: c.eContaControladora,
      createdAt: c.createdAt,
      saude: await saudeDaConta(c.id),
    });
  }

  return NextResponse.json({ contas: contasComSaude });
}

// scrypt:salt:hash — mesmo esquema de auth-actions.ts/usuarios-actions.ts,
// duplicado aqui de propósito (como o próprio projeto já faz entre esses
// dois arquivos) em vez de exportar um hashPassword só pra isso.
function hashSenha(senha: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(senha, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

// Hash de um segredo aleatório que nunca é devolvido nem guardado em lugar
// nenhum — usado só pro usuário sintético de suporte, que nunca deve logar
// pela tela normal. Esse usuário nasce ativo=true (achado C2 da revisão
// final — ver criarUsuariosIniciais), então login normal por senha fica
// bloqueado por DUAS camadas independentes: loginAction rejeita
// explicitamente qualquer usuário com e_suporte=true, e mesmo sem essa
// checagem a senha em si seria inadivinhável.
function hashSenhaAleatoria(): string {
  return hashSenha(crypto.randomBytes(32).toString("hex"));
}

/**
 * Cria o usuário Administrador(a) da firma (login = slug, senha temporária
 * devolvida em texto puro só na resposta deste POST), o usuário sintético
 * de suporte (e_suporte=true — só alcançável via "entrar como", Task 12,
 * que emite sessão direto com createSession, nunca pela tela de login
 * normal) e a linha inicial de escritorio_config (achado I2 da revisão
 * final: sem isso, getEscritorioConfig() cai no fallback hardcoded "Advocacia
 * Orlando Martins" pro nome de uma firma nova, e a ferramenta
 * atualizar_escritorio da Íris faz um UPDATE que não acerta linha nenhuma —
 * reporta sucesso sem mudar nada). Chamada de dentro de
 * comContaEmProvisionamento(novaConta.id, ...) — usa o `sql` ambiente,
 * igual a rodarMigrations e ao restante do projeto.
 *
 * O usuário de suporte nasce ativo=true (achado C2 da revisão final): a
 * sessão emitida por "entrar como" (createSession) precisa passar pela
 * checagem real de getSession() (session.ts), que rejeita ativo=false
 * incondicionalmente — com ativo=false, a PRIMEIRA chamada a getSession()
 * depois de "entrar como" (o próprio layout de /dashboard) já devolvia
 * sessão nula, tratando o suporte como deslogado. A senha continua um
 * segredo aleatório de 32 bytes, nunca devolvido nem guardado em texto
 * puro — login normal por senha fica bloqueado por uma checagem
 * INDEPENDENTE e explícita em loginAction (e_suporte=true), não por
 * ativo=false nem só pela senha ser inadivinhável (defesa em profundidade).
 */
async function criarUsuariosIniciais(
  nomeFirma: string,
  adminLogin: string
): Promise<{ senhaTemporaria: string }> {
  const senhaTemporaria = crypto.randomBytes(9).toString("base64url");

  await sql`
    INSERT INTO usuarios (login, nome, senha_hash, categoria, ativo)
    VALUES (${adminLogin}, ${nomeFirma}, ${hashSenha(senhaTemporaria)}, 'Administrador(a)', true)
  `;

  await sql`
    INSERT INTO usuarios (login, nome, senha_hash, categoria, ativo, e_suporte)
    VALUES ('suporte-lideradv', 'Suporte LiderAdv', ${hashSenhaAleatoria()}, 'Administrador(a)', true, true)
  `;

  // I2: a tabela já existe (vem do branch molde, "schema migrado, zero
  // dados"), mas sem linha nenhuma — getEscritorioConfig() só preenche o
  // fallback hardcoded quando a tabela está vazia. nome é a única coluna
  // NOT NULL sem valor específico pra esta firma; o resto fica nos
  // defaults de coluna (ver scripts/migrate-config.ts e as migrations que
  // adicionaram colunas depois), ajustáveis depois em Configurações.
  await sql`
    INSERT INTO escritorio_config (nome) VALUES (${nomeFirma})
  `;

  return { senhaTemporaria };
}

export async function POST(request: Request) {
  const token = tokenDoHeader(request);
  if (!token || !verifyContasAdminToken(token)) return naoAutorizado();

  const body = await request.json().catch(() => null);
  const slug =
    typeof body?.slug === "string" ? body.slug.trim().toLowerCase() : "";
  const nome = typeof body?.nome === "string" ? body.nome.trim() : "";

  if (!SLUG_RE.test(slug)) {
    return NextResponse.json(
      {
        error:
          "slug deve conter apenas letras minúsculas, números e hífen (ex: silva-advogados).",
      },
      { status: 400 }
    );
  }
  if (!nome) {
    return NextResponse.json({ error: "nome é obrigatório." }, { status: 400 });
  }

  // Checa ANTES de chamar a API do Neon — evita criar um branch que vai
  // sobrar órfão só porque o slug já estava em uso (unique constraint do
  // schema pegaria isso de todo jeito, mas só depois do branch já criado).
  const existente = await buscarContaPorSlug(slug);
  if (existente) {
    return NextResponse.json(
      {
        error: existente.ativo
          ? "Já existe uma conta ativa com este slug."
          : `Já existe uma conta com este slug, mas INATIVA (id ${existente.id}) — provavelmente um provisionamento anterior falhou parcialmente. Verifique essa conta antes de tentar de novo.`,
        contaId: existente.id,
        ativo: existente.ativo,
      },
      { status: 409 }
    );
  }

  let branch: { branchId: string; databaseUrl: string };
  try {
    branch = await criarBranchParaConta(slug);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `Falha ao criar o branch Neon: ${msg}` },
      { status: 500 }
    );
  }

  const prevbotApiKeyPlaintext = crypto.randomBytes(32).toString("hex");

  let novaConta: Awaited<ReturnType<typeof criarConta>>;
  try {
    // ativo:false explícito — a linha nunca existe, nem por um instante,
    // com ativo=true sem migration nem usuário nenhum (o schema default
    // dessa coluna é true; sem passar isso aqui, haveria uma janela entre
    // o INSERT e um atualizarConta(..., {ativo:false}) separado).
    novaConta = await criarConta({
      slug,
      nome,
      databaseUrl: branch.databaseUrl,
      prevbotApiKeyHash: hashApiKey(prevbotApiKeyPlaintext),
      ativo: false,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // branchId + slug aqui — diferente dos outros catches desta rota (que
    // já têm contaId/slug), esta é a ÚNICA falha onde um branch Neon REAL
    // (cobrado) já existe mas nenhuma linha em `contas` chegou a ser
    // criada pra registrar isso — sem o branchId aqui, esse branch ficava
    // sem rastro nenhum no sistema (corrida de slug, soluço do banco de
    // controle etc.).
    return NextResponse.json(
      {
        error: `Falha ao registrar a conta: ${msg}`,
        branchId: branch.branchId,
        slug,
      },
      { status: 500 }
    );
  }

  // A linha em `contas` já existe aqui, já ativo=false (passado direto pro
  // criarConta acima — nunca houve janela com ativo=true). Tudo a partir
  // daqui está no mesmo try/catch: qualquer falha cai no catch abaixo, que
  // nunca deixa a conta alcançável por login (ver comentário no topo do
  // arquivo).
  try {
    // comContaEmProvisionamento, NUNCA comConta, pras duas chamadas abaixo
    // (achado C1 da revisão final): a conta nasceu ativo=false acima, de
    // propósito (ver comentário no topo do arquivo) — comConta lançaria
    // ContaInvalidaOuInativaError incondicionalmente pra qualquer conta
    // ativo=false, derrubando TODO provisionamento, sempre, nesse ponto.
    // comContaEmProvisionamento (db.ts) checa só que a conta existe, não
    // `ativo` — único caller autorizado a usá-la neste projeto.
    const resultadosMigracao = await comContaEmProvisionamento(
      novaConta.id,
      rodarMigrations
    );
    const falhas = resultadosMigracao.filter((m) => !m.ok);
    if (falhas.length > 0) {
      throw new Error(
        `Migração falhou: ${falhas.map((f) => `${f.name} (${f.error})`).join("; ")}`
      );
    }

    const { senhaTemporaria } = await comContaEmProvisionamento(
      novaConta.id,
      () => criarUsuariosIniciais(nome, slug)
    );

    await atualizarConta(novaConta.id, { ativo: true });

    return NextResponse.json(
      {
        conta: {
          id: novaConta.id,
          slug: novaConta.slug,
          nome: novaConta.nome,
          ativo: true,
        },
        adminLogin: slug,
        // Devolvidos em texto puro só nesta resposta, uma única vez — nunca
        // recuperáveis depois (só o hash de cada um fica guardado).
        senhaTemporaria,
        prevbotApiKey: prevbotApiKeyPlaintext,
      },
      { status: 201 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[contas-admin] falha ao provisionar conta:", msg);
    return NextResponse.json(
      {
        error: "Falha ao provisionar a conta — a conta NÃO está ativa.",
        detalhe: msg,
        contaId: novaConta.id,
        slug,
      },
      { status: 500 }
    );
  }
}
