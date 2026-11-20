/**
 * GET /api/cron/atualizacoes-legais
 * Executa diariamente às 08:30 BRT (seg-sáb).
 *
 * FONTES (em cascata — usa o que estiver disponível):
 *  1. DOU via InLabs  — requer env DOU_INLABS_KEY (inlabs.in.gov.br)
 *  2. INSS Notícias   — RSS público gov.br, sem chave (sempre ativo)
 *  3. Previdência     — RSS público gov.br, sem chave (sempre ativo)
 */

import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import sql from "@/lib/db";
import { getSession } from "@/lib/session";
import { extractText } from "@/lib/anthropic-text";
import { agentesEstaoAtivos } from "@/lib/config-agentes-db";
import { registrarUsoIA } from "@/lib/ia-uso-db";
import { paraCadaContaAtiva } from "@/lib/contas-loop";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

let claude: Anthropic | null = null;
function getClaude(): Anthropic {
  if (!claude) {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error("ANTHROPIC_API_KEY não configurada");
    claude = new Anthropic({ apiKey: key });
  }
  return claude;
}

// ─── DOU via InLabs (requer chave) ───────────────────────────────────────────

const TERMOS_DOU = [
  "INSS benefício",
  "instrução normativa INSS",
  "portaria previdência social",
  "salário mínimo decreto",
  "auxílio-doença aposentadoria por invalidez",
  "auxílio por incapacidade temporária permanente",
  "BPC LOAS deficiência",
];

interface DouArticle {
  id_materia?: string;
  titulo?: string;
  subtitulo?: string;
  txt?: string;
  identifica?: string;
  fullUrl?: string;
  urlTitle?: string;
  pubDate?: string;
  pubName?: string;
  nome_orgao?: string;
}

async function buscarDOU(termo: string, data: string): Promise<DouArticle[]> {
  const key = process.env.DOU_INLABS_KEY;
  if (!key) return [];

  const url = new URL("https://inlabs.in.gov.br/openapi.php");
  url.searchParams.set("chave", key);
  url.searchParams.set("edicao", data);
  url.searchParams.set("campo", "texto");
  url.searchParams.set("q", termo);

  try {
    const res = await fetch(url.toString(), {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json) ? json : [];
  } catch {
    return [];
  }
}

// ─── RSS gov.br (sem chave) ───────────────────────────────────────────────────

interface RssItem {
  titulo: string;
  link: string;
  descricao: string;
  pubDate: string;
  fonte: string;
}

function parseRssItems(xml: string, fonte: string): RssItem[] {
  const items: RssItem[] = [];
  const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/gi);
  for (const match of itemMatches) {
    const bloco = match[1];
    const titulo =
      bloco.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/i)?.[1] ??
      bloco.match(/<title>(.*?)<\/title>/i)?.[1] ??
      "";
    const link =
      bloco.match(/<link>(.*?)<\/link>/i)?.[1] ??
      bloco.match(/<guid>(.*?)<\/guid>/i)?.[1] ??
      "";
    const descricao =
      bloco.match(
        /<description><!\[CDATA\[([\s\S]*?)\]\]><\/description>/i
      )?.[1] ??
      bloco.match(/<description>([\s\S]*?)<\/description>/i)?.[1] ??
      "";
    const pubDate = bloco.match(/<pubDate>(.*?)<\/pubDate>/i)?.[1] ?? "";
    if (titulo) items.push({ titulo, link, descricao, pubDate, fonte });
  }
  return items;
}

async function buscarRSS(
  url: string,
  fonte: string
): Promise<{ items: RssItem[]; status: number; erro?: string }> {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; LiderAdv/1.0; +https://lideradv.vercel.app)",
        Accept: "application/rss+xml, application/xml, text/xml, */*",
      },
      cache: "no-store",
    });
    if (!res.ok)
      return { items: [], status: res.status, erro: `HTTP ${res.status}` };
    const xml = await res.text();
    const items = parseRssItems(xml, fonte);
    return { items, status: res.status };
  } catch (e) {
    return {
      items: [],
      status: 0,
      erro: e instanceof Error ? e.message : String(e),
    };
  }
}

// ─── Análise IA ───────────────────────────────────────────────────────────────

function classificarTipo(identifica: string = ""): string {
  const txt = identifica.toUpperCase();
  if (txt.includes("INSTRUÇÃO NORMATIVA")) return "instrucao_normativa";
  if (txt.includes("PORTARIA")) return "portaria";
  if (txt.includes("RESOLUÇÃO")) return "resolucao";
  if (txt.includes("DECRETO")) return "decreto";
  if (txt.includes("CIRCULAR")) return "circular";
  if (txt.includes("NOTA TÉCNICA")) return "nota_tecnica";
  return "diario_oficial";
}

async function analisarComIA(
  titulo: string,
  descricao: string,
  orgao: string
): Promise<{
  impacto: "alto" | "medio" | "baixo";
  analise: string;
  o_que_muda: string;
  acao_recomendada: string;
  tipos_afetados: string[];
} | null> {
  const texto = [titulo, orgao, descricao.slice(0, 1500)]
    .filter(Boolean)
    .join("\n");

  try {
    const msg = await getClaude().messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 700,
      messages: [
        {
          role: "user",
          content: `Analise esta publicação previdenciária e responda APENAS em JSON (sem markdown):

${texto}

{
  "impacto": "alto" | "medio" | "baixo",
  "analise": "resumo técnico em 2 frases",
  "o_que_muda": "o que muda na prática para advogado previdenciário (1-2 frases diretas)",
  "acao_recomendada": "ação concreta (1 frase imperativa)",
  "tipos_afetados": ["lista dos tipos afetados"]
}

tipos_afetados válidos: aposentadoria_invalidez | auxilio_doenca | bpc_loas | rural | revisao_beneficio | salario_minimo | pensao_morte | acidente_trabalho | aposentadoria_tempo | aposentadoria_especial | calculo_beneficio | prazo_processo | outros

impacto alto = altera cálculo, carência, datas ou procedimentos de processos em andamento
impacto medio = nova instrução administrativa, mudança de formulário, novo prazo burocrático
impacto baixo = informativo sem efeito prático imediato`,
        },
      ],
    });

    registrarUsoIA(
      "/api/cron/atualizacoes-legais",
      "claude-haiku-4-5-20251001",
      msg.usage.input_tokens,
      msg.usage.output_tokens,
      null
    ).catch(() => {});

    const raw = extractText(msg).trim();
    const jsonStr = raw.includes("{")
      ? raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)
      : raw;
    const parsed = JSON.parse(jsonStr);
    return {
      impacto: parsed.impacto ?? "baixo",
      analise: parsed.analise ?? "",
      o_que_muda: parsed.o_que_muda ?? "",
      acao_recomendada: parsed.acao_recomendada ?? "",
      tipos_afetados: Array.isArray(parsed.tipos_afetados)
        ? parsed.tipos_afetados
        : [],
    };
  } catch {
    return null;
  }
}

// ─── Busca/análise (roda ambiente, na conta já resolvida em contexto) ────────
//
// Extraído do handler único original (Task 7) pra poder rodar de dois jeitos
// diferentes: em loop, uma vez por conta ativa (disparo automático via
// CRON_SECRET — paraCadaContaAtiva) OU uma única vez, pra conta já resolvida
// pela sessão/cookie de quem clicou (disparo manual "Buscar agora" — um
// admin de uma conta locatária só deve analisar/gravar na PRÓPRIA conta,
// nunca em todas; diferente do /api/db/migrate, aqui não existe sentido de
// "ação global restrita à controladora", é uma ação normal de admin dentro
// da própria conta, igual a qualquer outra Server Action do sistema).
async function executarBuscaEAnalise() {
  // Esta rota resume o DOU/INSS/Previdência com o Claude (ao contrário dos
  // demais crons do orquestrador, que são só coleta/cálculo determinístico)
  // — por isso é a única sub-rota do orquestrador que respeita o kill switch.
  if (!(await agentesEstaoAtivos())) {
    return {
      ok: true,
      pulado: true,
      motivo: "Kill switch ativo (config_agentes.agentes_ativos = false).",
    };
  }

  const hoje = new Date(
    new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" })
  );
  const dataStr = hoje.toISOString().split("T")[0];
  const resultados = {
    buscados: 0,
    novos: 0,
    erros: 0,
    fontes: [] as string[],
    debug: [] as {
      fonte: string;
      url: string;
      status: number;
      itens: number;
      erro?: string;
    }[],
  };
  const vistos = new Set<string>();

  async function processarItem(
    uid: string,
    titulo: string,
    descricao: string,
    url: string | null,
    orgao: string,
    secao: string | null,
    tipo: string,
    fonte: string
  ) {
    if (!uid || vistos.has(uid)) return;
    vistos.add(uid);
    resultados.buscados++;

    const [existe] = await sql`
      SELECT id FROM atualizacoes_legais
      WHERE (url = ${url ?? ""} AND url IS NOT NULL AND url <> '')
         OR (titulo = ${titulo.slice(0, 500)} AND data_publicacao = ${dataStr})
      LIMIT 1
    `;
    if (existe) return;

    const analise = await analisarComIA(titulo, descricao, orgao);
    if (!analise) {
      resultados.erros++;
      return;
    }

    try {
      await sql`
        INSERT INTO atualizacoes_legais (
          titulo, resumo, url, data_publicacao, secao_dou, orgao,
          tipo, impacto, analise_ia, o_que_muda, acao_recomendada,
          tipos_afetados, fonte
        ) VALUES (
          ${titulo.slice(0, 500)},
          ${descricao.slice(0, 1000) || null},
          ${url},
          ${dataStr},
          ${secao},
          ${orgao.slice(0, 200)},
          ${tipo},
          ${analise.impacto},
          ${analise.analise},
          ${analise.o_que_muda},
          ${analise.acao_recomendada},
          ${analise.tipos_afetados},
          ${fonte}
        )
      `;
      resultados.novos++;
    } catch {
      resultados.erros++;
    }
  }

  // 1. DOU via InLabs (se chave configurada)
  if (process.env.DOU_INLABS_KEY) {
    resultados.fontes.push("DOU/InLabs");
    for (const termo of TERMOS_DOU) {
      const artigos = await buscarDOU(termo, dataStr);
      for (const art of artigos) {
        const uid = art.id_materia ?? art.urlTitle ?? art.titulo ?? "";
        await processarItem(
          uid,
          art.titulo ?? art.identifica ?? "Sem título",
          [art.subtitulo, art.txt?.slice(0, 800)].filter(Boolean).join(" — "),
          art.fullUrl ?? null,
          art.nome_orgao ?? "DOU",
          art.pubName ?? null,
          classificarTipo(art.identifica),
          "dou"
        );
      }
    }
  }

  // RSS feeds — Google News (acessível de datacenter) + gov.br como fallback
  const RSS_SOURCES = [
    {
      label: "Google News INSS",
      orgao: "INSS",
      fonte: "google_news_inss",
      urls: [
        "https://news.google.com/rss/search?q=INSS+instru%C3%A7%C3%A3o+normativa+portaria&hl=pt-BR&gl=BR&ceid=BR%3Apt-419",
        "https://news.google.com/rss/search?q=INSS+previd%C3%AAncia+social+lei&hl=pt-BR&gl=BR&ceid=BR%3Apt-419",
      ],
    },
    {
      label: "Google News Previdência",
      orgao: "Previdência Social",
      fonte: "google_news_previdencia",
      urls: [
        "https://news.google.com/rss/search?q=previd%C3%AAncia+social+reforma+benef%C3%ADcio&hl=pt-BR&gl=BR&ceid=BR%3Apt-419",
        "https://news.google.com/rss/search?q=aposentadoria+aux%C3%ADlio-doen%C3%A7a+BPC+LOAS+lei&hl=pt-BR&gl=BR&ceid=BR%3Apt-419",
      ],
    },
    {
      label: "INSS/gov.br",
      orgao: "INSS",
      fonte: "inss_noticias",
      urls: [
        "https://www.gov.br/inss/pt-br/noticias/RSS",
        "https://www.gov.br/inss/pt-br/@@search?portal_type=News+Item&sort_on=Date&sort_order=reverse&RSS=1",
      ],
    },
    {
      label: "Previdência/gov.br",
      orgao: "Previdência Social",
      fonte: "previdencia_noticias",
      urls: [
        "https://www.gov.br/previdencia/pt-br/noticias-e-conteudos/previdencia-social/noticias/RSS",
        "https://www.gov.br/previdencia/pt-br/@@search?portal_type=News+Item&sort_on=Date&sort_order=reverse&RSS=1",
      ],
    },
  ];

  for (const src of RSS_SOURCES) {
    resultados.fontes.push(src.label);
    let found = false;
    for (const url of src.urls) {
      const { items, status, erro } = await buscarRSS(url, src.fonte);
      resultados.debug.push({
        fonte: src.label,
        url,
        status,
        itens: items.length,
        erro,
      });
      if (items.length > 0) {
        found = true;
        for (const item of items.slice(0, 20)) {
          await processarItem(
            item.link || item.titulo,
            item.titulo,
            item.descricao.replace(/<[^>]+>/g, "").slice(0, 800),
            item.link || null,
            src.orgao,
            null,
            "diario_oficial",
            src.fonte
          );
        }
        break; // URL funcionou — não precisa tentar as outras
      }
      if (found) break;
    }
  }

  return { ok: true, data: dataStr, ...resultados };
}

// ─── Handler principal ────────────────────────────────────────────────────────

async function handler(req: Request) {
  // Aceita: CRON_SECRET via header (Vercel, sempre GET) OU sessão de
  // administrador (disparo manual pelo botão "Buscar agora" — exigido via
  // POST, não GET, pra não ficar sujeito a CSRF por navegação/link com
  // cookie sameSite=lax anexado automaticamente).
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  const isVercel = secret && auth === `Bearer ${secret}`;

  if (isVercel) {
    // Disparo automático: roda pra TODA conta ativa, uma vez por conta
    // (paraCadaContaAtiva — Task 7), igual aos demais crons.
    const resultadosPorConta = await paraCadaContaAtiva(() =>
      executarBuscaEAnalise()
    );

    // Antes desta task, uma exceção não tratada em executarBuscaEAnalise()
    // (ex: analisarComIA ou a query de dedupe quebrando de um jeito
    // inesperado, fora dos catches internos já existentes) propagava sem
    // catch geral e virava o 500 padrão do Next. Nenhum retorno deste
    // callback usa a chave `error` — só `r.erro` (o catch do próprio
    // paraCadaContaAtiva) sinaliza essa classe de falha aqui. Só se aplica a
    // este ramo (CRON_SECRET) — o ramo manual abaixo não usa
    // paraCadaContaAtiva, então não tem este problema.
    const algumaContaFalhouTotalmente = resultadosPorConta.some(
      (r) => !!r.erro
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

  if (req.method !== "POST") {
    return NextResponse.json({ error: "Método inválido." }, { status: 405 });
  }
  const session = await getSession();
  if (!session || session.categoria !== "Administrador(a)") {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  // Disparo manual: roda uma única vez, na conta já resolvida pelo cookie
  // de sessão de quem clicou — nunca em todas as contas (um admin de uma
  // conta locatária não deve conseguir analisar/gravar na base de outro
  // escritório).
  const resultado = await executarBuscaEAnalise();
  return NextResponse.json(resultado);
}

export async function GET(req: Request) {
  return handler(req);
}

export async function POST(req: Request) {
  return handler(req);
}
