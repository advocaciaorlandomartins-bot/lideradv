import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";
import {
  neon,
  UnsafeRawSql,
  type NeonQueryFunction,
} from "@neondatabase/serverless";
import { cookies, headers } from "next/headers";
import { buscarContaPorId, type Conta } from "./contas-db";
import { decifrar } from "./contas-crypto";
import { verifySessionCookie } from "./session-cookie";
import { jwtVerify } from "./integracoes-jwt";

// Mesmo nome de cookie de src/lib/session.ts e src/proxy.ts — duplicado de
// propósito, assim como esses dois já fazem entre si (ver comentário em
// proxy.ts). db.ts não pode importar o COOKIE de session.ts porque
// session.ts importa `sql` deste arquivo — criaria um ciclo de módulos.
const COOKIE_NAME = "adv_session";

const ERRO_SEM_CONTA = "[db] Nenhuma conta resolvida para esta requisição.";

// Distingue "um contaId FOI encontrado (override/cookie/bearer), mas a
// conta correspondente não existe ou está inativa" do caso em que não
// havia nada pra tentar resolver (nem override, nem cookie, nem bearer —
// ver o último throw de resolverContaAtual, que continua usando Error
// genérico). getEscritorioConfig() (escritorio-db.ts) depende dessa
// distinção pra só cair pra conta controladora no segundo caso — nunca
// quando uma sessão de verdade resolveu pra uma conta desativada.
export class ContaInvalidaOuInativaError extends Error {}

type Cliente = NeonQueryFunction<false, false>;

// Cache por processo, chaveado por contaId — nunca por "requisição atual".
// O cliente do Neon é um wrapper HTTP sem estado (não é uma conexão
// persistente), então compartilhar esta Map entre requisições concorrentes,
// de contas iguais ou diferentes, é seguro: cada entrada é escrita uma
// única vez e nunca é sobrescrita com base em "qual é a conta desta
// requisição agora".
const clientesPorConta = new Map<string, Cliente>();

function clienteParaConta(conta: Conta): Cliente {
  let cliente = clientesPorConta.get(conta.id);
  if (!cliente) {
    cliente = neon(decifrar(conta.databaseUrlEnc));
    clientesPorConta.set(conta.id, cliente);
  }
  return cliente;
}

// Uso estreito e seguro de AsyncLocalStorage: só existe pra cobrir os casos
// SEM cookie/token (login, emissão de token, loop de cron, webhook — ver
// comConta abaixo). `fn` é chamado diretamente, de forma síncrona, aqui
// dentro do próprio `.run()` — toda a cadeia async de `fn` fica aninhada
// dentro desta única chamada por construção, exatamente a condição em que
// AsyncLocalStorage do Node se propaga de forma confiável.
//
// Deliberadamente NÃO é usado pro caminho de cookie/bearer: o Next.js não
// garante que um `.run()` nosso sobreviva à própria árvore de renderização
// (Server Components, Route Handlers e o que mais o Next agenda por conta
// própria rodam fora da cadeia que controlamos). Por isso esses dois
// caminhos leem `cookies()`/`headers()` do zero em TODA chamada, em vez de
// guardar algo "já resolvido" em algum lugar — essas duas funções são as
// primitivas request-scoped do próprio Next.js, não as nossas, e são
// confiáveis durante toda a requisição.
const contaOverride = new AsyncLocalStorage<{ contaId: string }>();

// cache() do React (mesmo mecanismo de getSession(), em session.ts):
// deduplica chamadas idênticas DENTRO da mesma requisição — diferente de
// clientesPorConta acima (cache por PROCESSO, intencional e documentado),
// esta memoização é isolada por requisição, então nunca serve o resultado
// de uma requisição pra outra. Sem isso, toda chamada a sql()/sql.query()
// nos caminhos de cookie/bearer pagava sua PRÓPRIA ida-e-volta ao banco de
// controle (buscarContaPorId) — uma página com 5 queries pagava 5 vezes a
// mesma busca pela mesma conta. Aplicado só aqui, nos dois pontos que
// resolverContaAtual já buscava fresh a cada chamada — não no restante do
// arquivo (comConta/comContaEmProvisionamento continuam chamando
// buscarContaPorId direto, de propósito: são usados fora de uma árvore de
// requisição do Next, onde cache() não teria como dedupe nenhum).
const buscarContaPorIdCacheada = cache(buscarContaPorId);

export async function comConta<T>(
  contaId: string,
  fn: () => Promise<T>
): Promise<T> {
  // Checado ANTES de entrar no override — nunca confia que quem chamou
  // comConta já verificou isso por conta própria (mesmo quando o chamador
  // também checa, por motivos próprios de mensagem de erro). Note que NÃO
  // construímos/cacheamos o cliente Neon aqui: essa conta pode nunca
  // chegar a chamar sql() de fato (ex: um fn() que só lê contaIdAtual()),
  // e decifrar/neon() só devem rodar quando uma query de verdade precisar
  // do cliente.
  const conta = await buscarContaPorId(contaId);
  if (!conta || !conta.ativo) {
    throw new ContaInvalidaOuInativaError(ERRO_SEM_CONTA);
  }
  return contaOverride.run({ contaId: conta.id }, fn);
}

// Variante ESTREITA de comConta pra EXATAMENTE UM caller: POST
// /api/contas-admin (route.ts), no provisionamento de uma conta nova.
// Checa só que a conta EXISTE (buscarContaPorId não-null) — nunca checa
// `ativo`, porque a conta sendo provisionada é legitimamente ativo=false
// durante toda essa janela (ver comentário no topo de route.ts: a linha só
// vira ativo=true depois que migrations + usuários iniciais já rodaram
// com sucesso). Acerta a mesma AsyncLocalStorage (contaOverride) que
// comConta usa, então sql()/sql.query() dentro de fn() funcionam
// idênticos.
//
// NUNCA importar isto em nenhum outro lugar do projeto além de
// src/app/api/contas-admin/route.ts — comConta acima é o invariante de
// segurança usado por TODO o resto do sistema (toda sessão, todo cron,
// todo webhook) e esta função não pode servir de atalho pra nenhum deles.
// Se outro caller algum dia "precisar" disto, é sinal de que esse caller
// está contornando a checagem de ativo por engano, não um caso de uso
// legítimo novo.
export async function comContaEmProvisionamento<T>(
  contaId: string,
  fn: () => Promise<T>
): Promise<T> {
  const conta = await buscarContaPorId(contaId);
  if (!conta) {
    throw new Error(
      `[db] comContaEmProvisionamento: conta ${contaId} não encontrada.`
    );
  }
  return contaOverride.run({ contaId: conta.id }, fn);
}

interface Resolucao {
  contaId: string;
  // Presente nos caminhos de cookie/bearer, que já precisam buscar a Conta
  // completa pra checar `ativo` mesmo. Ausente no caminho de override, que
  // guarda só o contaId no AsyncLocalStorage (ver comConta) — quem precisar
  // da Conta completa (só sql()/sql.query(), pra montar o cliente) busca na
  // hora, em obterCliente.
  conta?: Conta;
}

async function resolverContaAtual(): Promise<Resolucao> {
  const override = contaOverride.getStore();
  if (override) {
    return { contaId: override.contaId };
  }

  // Sem override: cookies()/headers() são lidas do zero AQUI, a cada
  // chamada — nunca cacheadas em variável de módulo nem no
  // AsyncLocalStorage. São as primitivas request-scoped do próprio
  // Next.js; "economizar" essa leitura reintroduziria o risco de
  // contaminação entre requisições que este desenho inteiro existe pra
  // evitar.
  const jar = await cookies();
  const tokenCookie = jar.get(COOKIE_NAME)?.value;
  if (tokenCookie) {
    const payload = verifySessionCookie(tokenCookie);
    if (payload) {
      // Assinatura de cookie válida identifica uma conta — dali em diante
      // o resultado é essa conta (se ativa) ou um erro; nunca cai, por
      // baixo do pano, pro caminho de bearer token.
      const conta = await buscarContaPorIdCacheada(payload.contaId);
      if (!conta || !conta.ativo)
        throw new ContaInvalidaOuInativaError(ERRO_SEM_CONTA);
      return { contaId: conta.id, conta };
    }
  }

  const hdrs = await headers();
  const auth = hdrs.get("authorization") ?? "";
  if (auth.startsWith("Bearer ")) {
    // `contaId` chega ao tipo real de IntegracoesTokenPayload só na Task 6
    // (que ainda não existe quando esta Task 4 foi escrita) — tratado como
    // opcional aqui de propósito, pra já funcionar quando esse campo
    // existir, sem precisar tocar neste arquivo de novo.
    const payload = jwtVerify(auth.slice(7)) as { contaId?: string } | null;
    if (payload?.contaId) {
      const conta = await buscarContaPorIdCacheada(payload.contaId);
      if (!conta || !conta.ativo)
        throw new ContaInvalidaOuInativaError(ERRO_SEM_CONTA);
      return { contaId: conta.id, conta };
    }
  }

  // Único ponto que mantém o Error genérico: aqui não havia override, nem
  // cookie válido, nem bearer válido — não é "a conta resolvida é inválida",
  // é "não havia nada pra resolver".
  throw new Error(ERRO_SEM_CONTA);
}

export async function contaIdAtual(): Promise<string> {
  const { contaId } = await resolverContaAtual();
  return contaId;
}

// Só chamada por sql()/sql.query() — é o único lugar que de fato precisa
// do cliente Neon (decifrar + neon() construído e cacheado por contaId,
// uma vez por processo, nunca por chamada).
async function obterCliente(resolucao: Resolucao): Promise<Cliente> {
  const cacheado = clientesPorConta.get(resolucao.contaId);
  if (cacheado) return cacheado;
  const conta = resolucao.conta ?? (await buscarContaPorId(resolucao.contaId));
  if (!conta || !conta.ativo)
    throw new ContaInvalidaOuInativaError(ERRO_SEM_CONTA);
  return clienteParaConta(conta);
}

// Função simples (não `async function`) pra continuar chamável
// sincronamente como template tag: sql`SELECT ...`.
function sql(strings: TemplateStringsArray, ...values: unknown[]) {
  return resolverContaAtual()
    .then(obterCliente)
    .then((cliente) => cliente(strings, ...values));
}

// Única chamada fora de template tag encontrada no projeto (ver
// biblioteca-juridica-db.ts): placeholders $1/$2 reais em vez de sql``.
sql.query = (text: string, params?: unknown[]) =>
  resolverContaAtual()
    .then(obterCliente)
    .then((cliente) => cliente.query(text, params));

// Fragmento de SQL cru pra splicing direto (ex: ORDER BY ... ASC/DESC
// dinâmico, nome de coluna dinâmico) — NUNCA com texto vindo do usuário,
// só com valores fixos computados em código. UnsafeRawSql não carrega
// nenhuma referência de conexão (ver constructor no pacote), por isso não
// precisa passar por resolverContaAtual()/obterCliente() como o resto
// deste arquivo: ao contrário de `sql\`ASC\`` (que executaria "ASC" como
// query própria contra o banco — é assim que esse bug quebrava Controles
// e, por derrubar o processo Node.js compartilhado, Publicações junto),
// isto só marca o texto pra ser colado cru na posição onde aparece dentro
// do template externo.
sql.unsafe = (text: string) => new UnsafeRawSql(text);

export default sql;
