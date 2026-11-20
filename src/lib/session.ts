import { cache } from "react";
import { cookies } from "next/headers";
import { after } from "next/server";
import sql, { comConta } from "./db";
import { resolvePermissoes, type Permissoes } from "./permissoes";
import { signSessionCookie, verifySessionCookie } from "./session-cookie";

// Antes, usuarios.ultimo_acesso só era atualizado no momento do login
// (auth-actions.ts) — então "última atividade" na prática só mostrava
// "última vez que entrou", não "ainda está usando o sistema agora".
// Atualizar aqui, em toda chamada de getSession() (que roda em toda
// página/rota autenticada), dá uma noção real de presença — jogado pra
// depois da resposta com after() (ver controles-actions.ts pro mesmo
// padrão) pra não adicionar latência, e throttled pra não escrever no
// banco a cada requisição.
const THROTTLE_ULTIMO_ACESSO_MS = 60_000;

const COOKIE = "adv_session";
const MAX_AGE = 60 * 60 * 8; // 8 h

export interface SessionUser {
  id: string;
  login: string;
  nome: string;
  categoria: string;
  permissoes: Permissoes;
  contaId: string;
}

export async function createSession(
  user: SessionUser & { contaId: string }
): Promise<void> {
  const token = signSessionCookie(
    { id: user.id, login: user.login, contaId: user.contaId },
    MAX_AGE
  );
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

// cache() do React: deduplica chamadas idênticas DENTRO da mesma
// requisição (layout.tsx + cada page.tsx chamam getSession() de forma
// independente — sem isso, toda navegação pagava 2+ idas-e-voltas ao
// banco só pra sessão). Isolado por requisição — nunca vaza entre
// requisições/usuários diferentes, então a garantia de permissões sempre
// frescas (ver comentário abaixo) continua intacta.
export const getSession = cache(
  async function getSession(): Promise<SessionUser | null> {
    const jar = await cookies();
    const token = jar.get(COOKIE)?.value;
    if (!token) return null;

    const data = verifySessionCookie(token);
    if (!data) return null;
    const id = data.id;

    // O cookie assinado só prova QUEM é o usuário (autenticação) — categoria
    // e permissões sempre vêm frescas do banco a cada chamada, nunca do que
    // foi gravado no cookie no momento do login. Sem isso, um admin
    // revogava/reduzia a permissão de alguém na tela de Usuários e isso só
    // valia depois da sessão atual daquela pessoa expirar sozinha (até 8h) —
    // achado de verdade: financeiro desmarcado pra uma colaboradora que
    // continuava vendo a aba Financeiro do cliente, porque o cookie dela já
    // tinha sido emitido antes da permissão ser corrigida. De quebra, também
    // derruba na hora quem for desativado (usuarios.ativo = false).
    // Antes, uma falha transitória de conexão com o banco (Neon serverless
    // tem cold-start/soluço ocasional — mesma classe de instabilidade vista
    // nos deploys da Vercel hoje) virava `rows = []` silenciosamente, sem
    // log nenhum, e o chamador via isso IDÊNTICO a "sessão inválida" — o
    // usuário levava "Não autorizado" num clique no meio de uma sessão
    // válida, sem rastro nenhum pra diagnosticar depois. Uma retentativa
    // cobre o caso comum (soluço de um request isolado); se a segunda
    // também falhar, loga o erro de verdade antes de cair em null (mantém
    // o mesmo contrato de retorno pros ~200 lugares que chamam getSession).
    async function buscarUsuario() {
      return sql`
      SELECT nome, categoria, permissoes, ativo, ultimo_acesso FROM usuarios WHERE id = ${id}::uuid
    `;
    }
    let rows: Awaited<ReturnType<typeof buscarUsuario>>;
    try {
      rows = await buscarUsuario();
    } catch {
      try {
        rows = await buscarUsuario();
      } catch (err) {
        console.error("[getSession] Falha ao buscar usuário no banco:", err);
        rows = [];
      }
    }
    const row = rows[0] as
      | {
          nome: string;
          categoria: string;
          permissoes: Permissoes;
          ativo: boolean;
          ultimo_acesso: string | null;
        }
      | undefined;
    if (!row || row.ativo === false) return null;

    const ultimoAcessoMs = row.ultimo_acesso
      ? new Date(row.ultimo_acesso).getTime()
      : 0;
    if (Date.now() - ultimoAcessoMs > THROTTLE_ULTIMO_ACESSO_MS) {
      // getSession() roda tanto em render (Server Component — page/layout)
      // quanto em Server Action/Route Handler. after() só pode usar
      // cookies()/headers() quando foi chamado a partir de uma Server
      // Action/Route Handler — durante render, o contexto da requisição já
      // não existe mais quando o callback de after() de fato roda. sql()
      // sem override cai pra cookies() em toda chamada (Task 4), então
      // resolve contaId AQUI, fora do after() (onde cookies() ainda é
      // seguro: é o cookie que a própria verifySessionCookie() acima já
      // validou), e entra via comConta dentro do after() — nunca deixa o
      // sql() de dentro do callback tentar ler cookies() de novo.
      const contaId = data.contaId;
      after(async () => {
        if (!contaId) return; // cookie antigo (pré-contaId) — não atualiza
        await comConta(contaId, async () => {
          await sql`UPDATE usuarios SET ultimo_acesso = NOW() WHERE id = ${id}::uuid`.catch(
            () => {}
          );
        });
      });
    }

    return {
      id: data.id,
      login: data.login ?? "",
      contaId: data.contaId ?? "",
      nome: row.nome ?? data.login ?? "",
      categoria: row.categoria,
      // resolvePermissoes garante TODOS os módulos presentes (customizado
      // salvo + default da categoria pro que faltar) — sem isso, contas com
      // permissões customizadas salvas antes de um módulo novo existir
      // (ex: dashboard_financeiro, gerenciador) ficavam sem acesso a ele pra
      // sempre, mesmo com hasPermission() tendo lógica de fallback própria
      // (bug real: faltava só "dashboard" no objeto customizado de uma conta
      // Administrador(a), e isso bastava pra bloquear a página inteira do
      // Gerenciador, que exige dashboard_financeiro:ver).
      permissoes: resolvePermissoes(row.categoria, row.permissoes ?? null),
    };
  }
);

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  jar.delete(COOKIE);
}
