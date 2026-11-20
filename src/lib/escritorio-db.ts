import { unstable_cache } from "next/cache";
import sql, { comConta, contaIdAtual, ContaInvalidaOuInativaError } from "./db";
import { buscarContaControladora } from "./contas-db";

export interface EscritorioConfig {
  id: string;
  nome: string;
  oab: string | null;
  oab_uf: string | null;
  cnpj: string | null;
  telefone: string | null;
  email: string | null;
  site: string | null;
  endereco: string | null;
  cidade: string | null;
  estado: string | null;
  cep: string | null;
  logo_url: string | null;
  logo_ativo: boolean;
  // Identidade visual do sistema (sidebar, login, ícone do app/PWA) —
  // independente da "logo marca" acima, que é só para documentos gerados.
  // null = usa os arquivos padrão em /public (logo.png / logo-icon.png).
  logo_app_url: string | null;
  logo_app_icon_url: string | null;
  // Typography & page layout
  font_padrao: string;
  tamanho_padrao: number;
  line_height: number;
  margem_topo: number;
  margem_direita: number;
  margem_inferior: number;
  margem_esquerda: number;
  // Se falso, nome/OAB/CNPJ etc. cadastrados aqui não são aplicados nos
  // documentos gerados — cai no fallback genérico ("Advocacia Orlando
  // Martins"), mesmo com os campos preenchidos. Independente do timbrado.
  identificacao_ativo: boolean;
  // Letterhead layout
  modelo_timbrado: string;
  modelo_timbrado_ativo: boolean;
  // Background letterhead (base64 data URI — PNG, JPG or PDF)
  fundo_timbrado: string | null;
  fundo_timbrado_ativo: boolean;
  // Parâmetros financeiros
  salario_minimo: number;
}

// Config do escritório (nome, OAB, logo, formatação de PDF, salário
// mínimo) é a mesma pra TODOS os usuários de UMA conta e muda raríssimas
// vezes — mas getEscritorioConfig() era chamada sem cache nenhum em ~22
// lugares, incluindo dashboard/layout.tsx (via getBrandingSrcs), ou seja,
// essa query rodava em TODA navegação de TODA página do dashboard.
// unstable_cache (compartilhado entre usuários/requisições do MESMO
// processo, diferente do cache() de session.ts que é por-requisição)
// com revalidateTag/updateTag(escritorioConfigTag(contaId)) nos dois
// pontos que escrevem na tabela (escritorio-actions.ts e a ferramenta
// "atualizar_escritorio" da Íris em iris-tools.ts) garante que uma
// alteração aparece na hora pra todo mundo daquela conta, sem pagar a
// query em toda navegação enquanto nada mudou.
//
// contaId é resolvido FORA da função cacheada (em getEscritorioConfig,
// abaixo) e passado como argumento pra _getEscritorioConfig — isso é
// necessário por dois motivos, não só um:
// 1. cookies()/headers() (via contaIdAtual()) não funcionam de dentro do
//    corpo de uma função unstable_cache — o Next.js roda esse corpo fora
//    da árvore de requisição normal, então cookies() lançaria ou veria o
//    cookie errado. Resolver antes e entrar via comConta(contaId, ...)
//    reaproveita exatamente o mecanismo já usado pelo cron/webhook em
//    db.ts (Task 4) pra esse mesmo problema.
// 2. unstable_cache inclui os argumentos de chamada na chave do cache —
//    sem contaId como argumento, a MESMA entrada de cache seria servida
//    pra qualquer conta (vazamento real: conta B lendo a config cacheada
//    da conta A). Com contaId como argumento, cada conta tem sua própria
//    entrada.
//
// Cada conta também precisa da sua própria tag (pra revalidateTag/
// updateTag invalidar só a conta certa, nunca o cache de todas de uma
// vez) — e tags são fixadas no momento em que unstable_cache(...) é
// chamado, não por chamada da função resultante. Por isso a instância
// cacheada em si é construída uma vez por contaId (Map abaixo), não uma
// única vez globalmente.
export function escritorioConfigTag(contaId: string): string {
  return `escritorio-config:${contaId}`;
}

async function _getEscritorioConfig(
  contaId: string
): Promise<EscritorioConfig> {
  return comConta(contaId, async () => {
    const rows = await sql`
    SELECT id::text, nome, oab, oab_uf, cnpj, telefone, email, site,
           endereco, cidade, estado, cep, logo_url, logo_ativo,
           logo_app_url, logo_app_icon_url,
           identificacao_ativo,
           font_padrao, tamanho_padrao::float AS tamanho_padrao,
           line_height::float AS line_height,
           margem_topo::float AS margem_topo,
           margem_direita::float AS margem_direita,
           margem_inferior::float AS margem_inferior,
           margem_esquerda::float AS margem_esquerda,
           modelo_timbrado, modelo_timbrado_ativo,
           fundo_timbrado, fundo_timbrado_ativo,
           salario_minimo::float AS salario_minimo
    FROM escritorio_config
    LIMIT 1
  `;
    const DEFAULTS = {
      logo_ativo: true,
      identificacao_ativo: true,
      font_padrao: "Times",
      tamanho_padrao: 12,
      line_height: 1.8,
      margem_topo: 25,
      margem_direita: 25,
      margem_inferior: 28,
      margem_esquerda: 25,
      modelo_timbrado: "classico",
      modelo_timbrado_ativo: true,
      fundo_timbrado: null,
      fundo_timbrado_ativo: true,
      salario_minimo: 1518.0,
    };

    if (rows.length === 0) {
      return {
        id: "",
        nome: "Advocacia Orlando Martins",
        oab: null,
        oab_uf: null,
        cnpj: null,
        telefone: null,
        email: null,
        site: null,
        endereco: null,
        cidade: null,
        estado: null,
        cep: null,
        logo_url: null,
        logo_app_url: null,
        logo_app_icon_url: null,
        ...DEFAULTS,
      };
    }
    const r = rows[0];
    return {
      id: r.id,
      nome: r.nome,
      oab: r.oab ?? null,
      oab_uf: r.oab_uf ?? null,
      cnpj: r.cnpj ?? null,
      telefone: r.telefone ?? null,
      email: r.email ?? null,
      site: r.site ?? null,
      endereco: r.endereco ?? null,
      cidade: r.cidade ?? null,
      estado: r.estado ?? null,
      cep: r.cep ?? null,
      logo_url: r.logo_url ?? null,
      logo_ativo: r.logo_ativo ?? DEFAULTS.logo_ativo,
      logo_app_url: r.logo_app_url ?? null,
      logo_app_icon_url: r.logo_app_icon_url ?? null,
      identificacao_ativo:
        r.identificacao_ativo ?? DEFAULTS.identificacao_ativo,
      font_padrao: r.font_padrao ?? DEFAULTS.font_padrao,
      tamanho_padrao: r.tamanho_padrao ?? DEFAULTS.tamanho_padrao,
      line_height: r.line_height ?? DEFAULTS.line_height,
      margem_topo: r.margem_topo ?? DEFAULTS.margem_topo,
      margem_direita: r.margem_direita ?? DEFAULTS.margem_direita,
      margem_inferior: r.margem_inferior ?? DEFAULTS.margem_inferior,
      margem_esquerda: r.margem_esquerda ?? DEFAULTS.margem_esquerda,
      modelo_timbrado: r.modelo_timbrado ?? DEFAULTS.modelo_timbrado,
      modelo_timbrado_ativo:
        r.modelo_timbrado_ativo ?? DEFAULTS.modelo_timbrado_ativo,
      fundo_timbrado: r.fundo_timbrado ?? null,
      fundo_timbrado_ativo:
        r.fundo_timbrado_ativo ?? DEFAULTS.fundo_timbrado_ativo,
      salario_minimo: r.salario_minimo ?? DEFAULTS.salario_minimo,
    };
  });
}

const cacheadaPorConta = new Map<
  string,
  (contaId: string) => Promise<EscritorioConfig>
>();

function obterCacheada(contaId: string) {
  let cacheada = cacheadaPorConta.get(contaId);
  if (!cacheada) {
    cacheada = unstable_cache(
      _getEscritorioConfig,
      ["escritorio-config", contaId],
      { tags: [escritorioConfigTag(contaId)], revalidate: 300 }
    );
    cacheadaPorConta.set(contaId, cacheada);
  }
  return cacheada;
}

export async function getEscritorioConfig(): Promise<EscritorioConfig> {
  // Único fallback do projeto pra resolução ambiente "vazia" (visitante sem
  // cookie, sem bearer token, sem comConta override) — e só aqui. Toda outra
  // função que usa contaIdAtual()/sql continua fechando o acesso (lançando
  // ERRO_SEM_CONTA) de propósito; replicar esse fallback em qualquer outro
  // lugar reabriria exatamente o vazamento entre contas que a Task 4
  // existe pra evitar.
  //
  // É seguro especificamente aqui porque esta função só devolve
  // marca/formatação PÚBLICA (logo, fontes, margens) — nunca dado de
  // cliente/processo. A própria página de /login (e qualquer outra tela
  // pública antes da autenticação) chama isto pra buscar a logo, e nesse
  // momento não existe sessão nenhuma pra resolver uma conta — sem este
  // fallback, a página de login em si quebra (500) pra todo visitante sem
  // cookie, que é exatamente o estado normal de quem ainda não logou.
  // Cair pra buscarContaControladora() aqui é a mesma regra que o login já
  // segue hoje ("sem slug cai na controladora", ver loginAction) — um
  // visitante anônimo ver a marca da conta controladora por padrão não tem
  // consequência de confidencialidade, só estética, até a Task 6 trazer
  // login por slug (e com ele, uma forma de resolver a marca certa antes
  // do login também).
  //
  // Achado de revisão: db.ts lança o MESMO Error genérico tanto quando não
  // havia nada pra resolver (sem cookie/bearer/override) quanto quando um
  // contaId FOI encontrado mas a conta está inativa/não existe — um catch
  // cego aqui serviria a marca da controladora até pra uma sessão de uma
  // conta desativada, bem mais amplo do que a justificativa acima.
  // ContaInvalidaOuInativaError distingue os dois casos; só cai pra
  // controladora quando NÃO é esse erro mais específico.
  let contaId: string;
  try {
    contaId = await contaIdAtual();
  } catch (e) {
    if (e instanceof ContaInvalidaOuInativaError) throw e;
    const controladora = await buscarContaControladora();
    if (!controladora)
      throw new Error(
        "[escritorio-db] Nenhuma conta resolvida e nenhuma conta controladora configurada."
      );
    contaId = controladora.id;
  }
  return obterCacheada(contaId)(contaId);
}

/**
 * Aplica o toggle "identificacao_ativo" removendo nome/OAB/CNPJ/contato/
 * endereço reais do config antes de montar QUALQUER documento — inclusive
 * com papel timbrado ativo. TimbradoHeader/TimbradoFooter (pdf-timbrado.tsx)
 * leem esses campos direto do config que recebem, sem saber desse toggle;
 * por isso todo lugar que monta um PDF (com ou sem timbrado) deve passar o
 * config por aqui antes de repassar pro Timbrado, não só no fallback sem
 * timbrado.
 */
export function configParaDocumento(
  config: EscritorioConfig
): EscritorioConfig {
  if (config.identificacao_ativo) return config;
  return {
    ...config,
    nome: "Advocacia Orlando Martins",
    oab: null,
    oab_uf: null,
    cnpj: null,
    telefone: null,
    email: null,
    site: null,
    endereco: null,
    cidade: null,
    estado: null,
    cep: null,
  };
}
