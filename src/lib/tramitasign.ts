// Wraps the TramitaSign (tramitacaointeligente.com.br) API for use within LiderAdv.
// Set TRAMITASIGN_API_KEY and TRAMITASIGN_BASE_URL in .env.local and Vercel.
//
// Endpoints de assinatura de envelope confirmados contra a documentação
// oficial (Swagger real, servido pelo próprio TramitaSign em
// https://planilha.tramitacaointeligente.com.br/api/docs.json e
// /api/docs/endpoints/<grupo>.json — não é doc de terceiro). A
// implementação anterior (função tramitaEnviarDocumento, removida) mandava
// um POST /documentos com content_html + require_signature — esse endpoint
// não existe na API real. O fluxo correto de assinatura eletrônica é:
//   1. POST /arquivos/envios-diretos  → signed_id + upload_url (S3)
//   2. PUT no upload_url              → sobe os bytes do PDF
//   3. POST /arquivos                 → registra o upload, devolve id
//   4. POST /assinaturas              → cria o envelope (rascunho) com os upload_ids
//   5. PATCH /assinaturas/{id}        → define os assinantes (signers)
//   6. POST /assinaturas/{id}/envio   → envia de verdade; a resposta traz
//      signature_link por assinante.
import crypto from "crypto";
import { contaIdAtual } from "./db";
import { buscarContaControladora } from "./contas-db";

const TRAMITA_PLANILHA_BASE = "https://planilha.tramitacaointeligente.com.br";

// Achado C3 da revisão final do branch inteiro (Steps 6-7, confirmado pelo
// controller como a mesma classe de bug): TRAMITASIGN_BASE_URL/API_KEY
// acima são lidas do env GLOBAL do processo, sem resolução por conta
// nenhuma — exatamente o mesmo problema já corrigido em
// prevbot-outbound.ts/prevbot-status.ts, só que aqui o gatilho não é um
// cron (é uma Server Action autenticada, assinaturas-actions.ts, "enviar
// para assinatura"), mas o vazamento é da mesma natureza: qualquer conta
// locatária que use essa tela sobe o documento e cria o envelope de
// assinatura na conta TramitaSign do próprio Orlando, não na dela.
//
// Fix interino, fail-closed (idêntico ao de C3): só a conta CONTROLADORA
// pode de fato chamar a API real do TramitaSign daqui. Qualquer outra
// conta recebe um resultado "vazio"/null/false claro, com log, nunca uma
// chamada real. Uma config de outbound de verdade por conta é trabalho de
// produto novo, fora de escopo deste plano.
// Exportada (não só local a este arquivo) — achado 8a/8b da re-revisão:
// tramitasign-sync.ts precisa do MESMO guard pra sincronizarTramitaSign e
// adicionarOabTramitaSign (ver esse arquivo), e reusar esta única
// implementação evita uma 4ª cópia divergente da mesma lógica
// security-sensitive (contaIdAtual() + buscarContaControladora()).
export async function contaAutorizadaParaChamarTramitaSign(): Promise<boolean> {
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

function logIntegracaoNaoConfigurada(funcao: string): void {
  console.log(
    `[TramitaSign] ${funcao}: integração não configurada pra esta conta.`
  );
}

function baseUrl(): string {
  // TRAMITASIGN_BASE_URL em produção estava salva terminando em "/api"
  // (não no domínio puro, nem em "/api/v1") — confirmado ao vivo: o erro
  // batido pelo usuário mostrou a URL de verdade sendo montada como
  // ".../api/api/v1/usuarios" (404 puro). Tentativas anteriores de
  // normalizar só cobriam alguns formatos (com/sem "/api/v1", barra(s) no
  // fim) e continuavam vulneráveis a qualquer outro caminho salvo na
  // variável. Em vez de adivinhar mais formatos, ignora completamente
  // qualquer caminho salvo — usa só o domínio (origin) e monta "/api/v1"
  // do zero. Blindado contra qualquer lixo de caminho na variável.
  const raw = (process.env.TRAMITASIGN_BASE_URL ?? "").trim();
  try {
    return `${new URL(raw).origin}/api/v1`;
  } catch {
    return `${raw.replace(/\/+$/, "")}/api/v1`;
  }
}

// O grupo /assinaturas tem v2 (anunciada por e-mail pelo TramitaSign,
// 04/10/2026) — resto da API (clientes, arquivos, usuarios) continua só
// na v1, sem equivalente v2. V2 corrige de raiz o problema do dono do
// envelope virar assinante automático (v1 sempre incluía; v2 só inclui
// se estiver explicitamente em "signers") — por isso só o grupo de
// assinatura usa esta base, o resto do arquivo continua em baseUrl().
function baseUrlV2(): string {
  const raw = (process.env.TRAMITASIGN_BASE_URL ?? "").trim();
  try {
    return `${new URL(raw).origin}/api/v2`;
  } catch {
    return `${raw.replace(/\/+$/, "")}/api/v2`;
  }
}

function apiKey(): string {
  return process.env.TRAMITASIGN_API_KEY ?? "";
}

function headers(): Record<string, string> {
  return {
    Authorization: `Bearer ${apiKey()}`,
    "Content-Type": "application/json",
  };
}

export function tramitaSignAtivo(): boolean {
  return !!(
    process.env.TRAMITASIGN_BASE_URL && process.env.TRAMITASIGN_API_KEY
  );
}

// ── Formato retornado pela API REST /api/publicacoes ────────────────────────
export interface PublicacaoTramitaAPI {
  id?: number;
  numero_processo?: string;
  destinatarios?: string[] | { nome: string }[];
  advogados?: string[] | { nome: string }[];
  orgao?: string;
  tribunal?: string;
  data_disponibilizacao?: string;
  status?: string;
  tipo_movimento?: string;
  url_publica?: string;
  oab_responsavel?: string;
  // campos alternativos que o Tramita pode usar
  nomeOrgao?: string;
  siglaTribunal?: string;
  tipoDocumento?: string;
  link?: string;
  sanitized_text?: string;
  conteudo?: string;
  texto?: string;
  created_at?: string;
  publication_date?: string;
}

function normalizarArrayNomes(arr?: string[] | { nome: string }[]): string[] {
  if (!arr) return [];
  return (arr as (string | { nome: string })[])
    .map((x) => (typeof x === "string" ? x : (x?.nome ?? "")))
    .filter(Boolean);
}

/**
 * Busca publicações diretamente pela API REST do Tramita.
 * Tenta dois endpoints: /api/publicacoes e /publicacoes (alguns tenants).
 * Usa o mesmo TRAMITASIGN_API_KEY e TRAMITASIGN_BASE_URL.
 */
export async function tramitaBuscarPublicacoesAPI(dias = 30): Promise<
  {
    processo: string;
    tipo: string;
    tribunal: string;
    orgao: string;
    link: string | null;
    disponibilizacao: string;
    destinatario: string | null;
    advogados: string[];
    conteudoCompleto: string | null;
  }[]
> {
  const key = apiKey();
  if (!key) return [];
  if (!(await contaAutorizadaParaChamarTramitaSign())) {
    logIntegracaoNaoConfigurada("tramitaBuscarPublicacoesAPI");
    return [];
  }

  // Calcula a data de corte
  const corte = new Date();
  corte.setDate(corte.getDate() - dias);
  const corteStr = corte.toISOString().slice(0, 10);

  // Tenta o endpoint da API Tramita (pode variar por tenant)
  const candidatos = [
    `${TRAMITA_PLANILHA_BASE}/api/publicacoes`,
    `${baseUrl()}/publicacoes`,
    `${TRAMITA_PLANILHA_BASE}/publicacoes.json`,
  ].filter((u, i, a) => a.indexOf(u) === i); // deduplicar

  for (const url of candidatos) {
    try {
      const res = await fetch(`${url}?data_inicio=${corteStr}&per_page=200`, {
        headers: {
          Authorization: `Bearer ${key}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(20000),
      });

      if (!res.ok) continue;

      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("json")) continue;

      const json = (await res.json()) as
        | {
            publicacoes?: PublicacaoTramitaAPI[];
            data?: PublicacaoTramitaAPI[];
          }
        | PublicacaoTramitaAPI[];

      const lista: PublicacaoTramitaAPI[] = Array.isArray(json)
        ? json
        : ((
            json as {
              publicacoes?: PublicacaoTramitaAPI[];
              data?: PublicacaoTramitaAPI[];
            }
          ).publicacoes ??
          (
            json as {
              publicacoes?: PublicacaoTramitaAPI[];
              data?: PublicacaoTramitaAPI[];
            }
          ).data ??
          []);

      if (lista.length === 0) continue;

      return lista.map((pub) => ({
        processo:
          pub.numero_processo ?? pub.orgao ?? `tramita-${pub.id ?? Date.now()}`,
        tipo: pub.tipo_movimento ?? pub.tipoDocumento ?? "Publicação",
        tribunal: pub.tribunal ?? pub.siglaTribunal ?? "",
        orgao: pub.orgao ?? pub.nomeOrgao ?? "—",
        link: pub.url_publica ?? pub.link ?? null,
        disponibilizacao: (
          pub.data_disponibilizacao ??
          pub.publication_date ??
          pub.created_at ??
          new Date().toISOString()
        ).slice(0, 10),
        destinatario:
          normalizarArrayNomes(
            pub.destinatarios as string[] | { nome: string }[]
          )[0] ?? null,
        advogados: normalizarArrayNomes(
          pub.advogados as string[] | { nome: string }[]
        ),
        conteudoCompleto:
          pub.sanitized_text ?? pub.conteudo ?? pub.texto ?? null,
      }));
    } catch {
      // tenta próximo candidato
      continue;
    }
  }

  return [];
}

export async function tramitaCriarCliente(dados: {
  nome: string;
  email?: string | null;
  telefone?: string | null;
  cpf?: string | null;
}): Promise<{ id: number | string } | null> {
  if (!(await contaAutorizadaParaChamarTramitaSign())) {
    logIntegracaoNaoConfigurada("tramitaCriarCliente");
    return null;
  }
  try {
    const payload: Record<string, unknown> = {
      customer: {
        name: dados.nome,
        customer_type: "contato",
        phone_mobile: dados.telefone?.replace(/\D/g, "") ?? null,
        email: dados.email ?? null,
        ...(dados.cpf ? { cpf_cnpj: dados.cpf.replace(/\D/g, "") } : {}),
      },
    };
    const res = await fetch(`${baseUrl()}/clientes`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data?.customer ?? data ?? null;
  } catch (e) {
    console.error("[TramitaSign] criarCliente error:", e);
    return null;
  }
}

export async function tramitaCriarNota(
  clienteId: number | string,
  userId: string,
  conteudo: string
): Promise<boolean> {
  if (!(await contaAutorizadaParaChamarTramitaSign())) {
    logIntegracaoNaoConfigurada("tramitaCriarNota");
    return false;
  }
  try {
    const res = await fetch(`${baseUrl()}/notas`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        note: { content: conteudo, user_id: userId, customer_id: clienteId },
      }),
    });
    return res.ok;
  } catch (e) {
    console.error("[TramitaSign] criarNota error:", e);
    return false;
  }
}

export interface TramitaUserIdResultado {
  userId: string;
  erro?: string;
}

export async function tramitaObterUserId(): Promise<TramitaUserIdResultado> {
  if (!(await contaAutorizadaParaChamarTramitaSign())) {
    logIntegracaoNaoConfigurada("tramitaObterUserId");
    return { userId: "", erro: "integração não configurada pra esta conta" };
  }
  const url = `${baseUrl()}/usuarios?per_page=1`;
  try {
    const res = await fetch(url, {
      headers: headers(),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      const erro = `obterUserId: HTTP ${res.status} em ${url} — ${txt.slice(0, 150)}`;
      console.error(`[TramitaSign] ${erro}`);
      return { userId: "", erro };
    }
    const data = await res.json();
    const id = String(data?.users?.[0]?.id ?? data?.[0]?.id ?? "");
    if (!id) {
      const erro = `obterUserId: resposta OK mas sem id de usuário — ${JSON.stringify(data).slice(0, 200)}`;
      console.error(`[TramitaSign] ${erro}`);
      return { userId: "", erro };
    }
    return { userId: id };
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    console.error("[TramitaSign] obterUserId error:", e);
    return { userId: "", erro };
  }
}

/**
 * Passo 1+2+3 do fluxo de assinatura: sobe um PDF pro TramitaSign (upload
 * direto estilo Rails ActiveStorage — pede uma URL assinada, manda os bytes
 * pra ela, depois registra o upload) e devolve o id numérico usável em
 * upload_ids na criação/edição de um envelope.
 */
export interface TramitaUploadResultado {
  id: number | null;
  erro?: string;
}

export async function tramitaUploadArquivo(
  buffer: Buffer,
  filename: string,
  contentType = "application/pdf"
): Promise<TramitaUploadResultado> {
  if (!(await contaAutorizadaParaChamarTramitaSign())) {
    logIntegracaoNaoConfigurada("tramitaUploadArquivo");
    return { id: null, erro: "integração não configurada pra esta conta" };
  }
  try {
    const checksum = crypto.createHash("md5").update(buffer).digest("base64");

    const directRes = await fetch(`${baseUrl()}/arquivos/envios-diretos`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        direct_upload: {
          filename,
          byte_size: buffer.byteLength,
          checksum,
          content_type: contentType,
        },
      }),
    });
    if (!directRes.ok) {
      const txt = await directRes.text().catch(() => "");
      const erro = `envios-diretos: HTTP ${directRes.status} — ${txt.slice(0, 200)}`;
      console.error(`[TramitaSign] ${erro}`);
      return { id: null, erro };
    }
    const directData = await directRes.json();
    const du = directData?.direct_upload;
    if (!du?.upload_url || !du?.signed_id) {
      const erro = `envios-diretos: resposta sem upload_url/signed_id — ${JSON.stringify(directData).slice(0, 200)}`;
      console.error(`[TramitaSign] ${erro}`);
      return { id: null, erro };
    }

    // PUT direto no armazenamento assinado (S3 ou equivalente) — não é a
    // API do TramitaSign: não manda o Bearer token, só os headers
    // exatamente como vieram em upload_headers.
    const putRes = await fetch(du.upload_url, {
      method: "PUT",
      headers: du.upload_headers ?? {},
      body: new Uint8Array(buffer),
    });
    if (!putRes.ok) {
      const putTxt = await putRes.text().catch(() => "");
      const erro = `PUT upload_url: HTTP ${putRes.status} ao subir ${filename} — ${putTxt.slice(0, 200)}`;
      console.error(`[TramitaSign] ${erro}`);
      return { id: null, erro };
    }

    const registerRes = await fetch(`${baseUrl()}/arquivos`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ upload: { signed_id: du.signed_id } }),
    });
    if (!registerRes.ok) {
      const txt = await registerRes.text().catch(() => "");
      const erro = `registrar arquivo: HTTP ${registerRes.status} — ${txt.slice(0, 200)}`;
      console.error(`[TramitaSign] ${erro}`);
      return { id: null, erro };
    }
    const registerData = await registerRes.json();
    const id = registerData?.upload?.id;
    if (typeof id !== "number") {
      const erro = `registrar arquivo: resposta sem id numérico — ${JSON.stringify(registerData).slice(0, 200)}`;
      console.error(`[TramitaSign] ${erro}`);
      return { id: null, erro };
    }
    return { id };
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    console.error("[TramitaSign] uploadArquivo error:", e);
    return { id: null, erro };
  }
}

/** Passo 4: cria o envelope (nasce em rascunho) já com os documentos (upload_ids). */
export async function tramitaCriarEnvelopeAssinatura(params: {
  userId: string;
  nome: string;
  uploadIds: number[];
}): Promise<{ id: number } | null> {
  if (!(await contaAutorizadaParaChamarTramitaSign())) {
    logIntegracaoNaoConfigurada("tramitaCriarEnvelopeAssinatura");
    return null;
  }
  try {
    const res = await fetch(`${baseUrlV2()}/assinaturas`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        envelope: {
          user_id: params.userId,
          name: params.nome,
          upload_ids: params.uploadIds,
        },
      }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      console.error(
        `[TramitaSign] criarEnvelope: HTTP ${res.status} — ${txt.slice(0, 300)}`
      );
      return null;
    }
    const data = await res.json();
    const id = data?.envelope?.id;
    if (typeof id !== "number") {
      console.error(
        "[TramitaSign] criarEnvelope: resposta sem id numérico:",
        JSON.stringify(data).slice(0, 300)
      );
      return null;
    }
    return { id };
  } catch (e) {
    console.error("[TramitaSign] criarEnvelopeAssinatura error:", e);
    return null;
  }
}

export interface TramitaSignerInput {
  signerType: "user" | "customer" | "third_party";
  customerId?: number;
  userId?: string;
  fullName?: string;
  email?: string;
  signatureType?: "assinante" | "testemunha" | "avalista";
  selfieRequired?: boolean;
  documentPhotoRequired?: boolean;
  handwrittenSignatureRequired?: boolean;
}

/**
 * Passo 5: define os assinantes do envelope (só aceito enquanto está em
 * rascunho). Na v2 a lista enviada aqui SUBSTITUI a anterior por completo
 * (quem não está na lista sai do envelope) — não existe mais `_destroy`
 * (era um recurso só da v1, usado até ontem pra remover o dono do
 * envelope que a v1 incluía sozinha; a v2 nunca inclui, então nem precisa
 * mais desse passo de limpeza).
 */
export async function tramitaAtualizarSignatarios(
  envelopeId: number,
  signers: TramitaSignerInput[]
): Promise<boolean> {
  if (!(await contaAutorizadaParaChamarTramitaSign())) {
    logIntegracaoNaoConfigurada("tramitaAtualizarSignatarios");
    return false;
  }
  try {
    const res = await fetch(`${baseUrlV2()}/assinaturas/${envelopeId}`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({
        envelope: {
          signers: signers.map((s) => ({
            signer_type: s.signerType,
            ...(s.customerId != null ? { customer_id: s.customerId } : {}),
            ...(s.userId ? { user_id: s.userId } : {}),
            ...(s.fullName ? { full_name: s.fullName } : {}),
            ...(s.email ? { email: s.email } : {}),
            ...(s.signatureType ? { signature_type: s.signatureType } : {}),
            ...(s.selfieRequired ? { selfie_required: true } : {}),
            ...(s.documentPhotoRequired
              ? { document_photo_required: true }
              : {}),
            ...(s.handwrittenSignatureRequired
              ? { handwritten_signature_required: true }
              : {}),
          })),
        },
      }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      console.error(
        `[TramitaSign] atualizarSignatarios: HTTP ${res.status} — ${txt.slice(0, 300)}`
      );
      return false;
    }
    return true;
  } catch (e) {
    console.error("[TramitaSign] atualizarSignatarios error:", e);
    return false;
  }
}

export interface TramitaSignerResultado {
  id: string;
  signerType: string;
  email: string | null;
  fullName: string | null;
  signatureLink: string | null;
  allDocumentsSigned: boolean;
}

/** Passo 6: envia de verdade — a resposta traz o signature_link de cada assinante. */
function mapEnvelopeResposta(data: unknown): {
  status: string;
  signers: TramitaSignerResultado[];
  signedUrls: string[];
} {
  const env = (
    data as {
      envelope?: {
        status?: string;
        signers?: unknown[];
        documents?: unknown[];
      };
    }
  )?.envelope;
  const signers = (env?.signers ?? []) as Array<{
    id: string;
    signer_type: string;
    email: string | null;
    full_name: string | null;
    signature_link: string | null;
    all_documents_signed?: boolean;
  }>;
  const documents = (env?.documents ?? []) as Array<{
    signed_file_url?: string | null;
  }>;
  return {
    status: env?.status ?? "",
    signers: signers.map((s) => ({
      id: s.id,
      signerType: s.signer_type,
      email: s.email ?? null,
      fullName: s.full_name ?? null,
      signatureLink: s.signature_link ?? null,
      allDocumentsSigned: s.all_documents_signed ?? false,
    })),
    // Envelope pode ter vários documentos (Passo 2 do wizard permite
    // selecionar vários modelos) — pega TODOS os signed_file_url, não só
    // o primeiro, senão os demais documentos assinados somem sem nunca
    // aparecer nos Documentos do cliente.
    signedUrls: documents
      .map((d) => d.signed_file_url)
      .filter((u): u is string => !!u),
  };
}

export async function tramitaEnviarEnvelopeAssinatura(
  envelopeId: number
): Promise<{
  status: string;
  signers: TramitaSignerResultado[];
  signedUrls: string[];
} | null> {
  if (!(await contaAutorizadaParaChamarTramitaSign())) {
    logIntegracaoNaoConfigurada("tramitaEnviarEnvelopeAssinatura");
    return null;
  }
  try {
    // v2: sem corpo (ajustes vão antes, num PATCH) — Idempotency-Key evita
    // duplicar o envio se a chamada precisar ser repetida por timeout.
    const res = await fetch(`${baseUrlV2()}/assinaturas/${envelopeId}/envio`, {
      method: "POST",
      headers: {
        ...headers(),
        "Idempotency-Key": crypto.randomUUID(),
      },
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      console.error(
        `[TramitaSign] enviarEnvelope: HTTP ${res.status} — ${txt.slice(0, 300)}`
      );
      return null;
    }
    return mapEnvelopeResposta(await res.json());
  } catch (e) {
    console.error("[TramitaSign] enviarEnvelopeAssinatura error:", e);
    return null;
  }
}

/**
 * POST /assinaturas/{id}/envio responde 202 (aceito) enquanto o envelope
 * ainda está em preparação — o signature_link de cada assinante só vem
 * preenchido quando o envelope chega em aguardando_assinaturas (ou depois).
 * Usado logo após o envio pra tentar pegar o link já pronto sem esperar o
 * webhook, que também recebe esse mesmo dado quando fica disponível.
 */
export async function tramitaObterEnvelopeAssinatura(
  envelopeId: number
): Promise<{
  status: string;
  signers: TramitaSignerResultado[];
  signedUrls: string[];
} | null> {
  if (!(await contaAutorizadaParaChamarTramitaSign())) {
    logIntegracaoNaoConfigurada("tramitaObterEnvelopeAssinatura");
    return null;
  }
  try {
    const res = await fetch(`${baseUrlV2()}/assinaturas/${envelopeId}`, {
      headers: headers(),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      console.error(
        `[TramitaSign] obterEnvelope: HTTP ${res.status} — ${txt.slice(0, 300)}`
      );
      return null;
    }
    return mapEnvelopeResposta(await res.json());
  } catch (e) {
    console.error("[TramitaSign] obterEnvelopeAssinatura error:", e);
    return null;
  }
}

// ── Processos / Movimentações (reforço ao DataJud, confirmado contra a
// documentação pública /api/docs/endpoints/processos/*.json em 2026-10-20) ──
//
// Decisão do Orlando (2026-10-20): usar como REFORÇO ao DataJud, não
// substituição — os dois seguem rodando. Vantagem real: o TramitaSign
// atualiza as movimentações sozinho todo dia (basta a conta consultar a API
// pelo menos 1x a cada 7 dias), sem o rate-limit/timeout que o DataJud
// mostrou ter (achado em produção em 2026-10-17).
//
// POST /v1/processos exige "kind" + "number" (CNJ) e devolve 422 se o
// número já está cadastrado na organização — tratado como sucesso (já
// estava lá, provavelmente importado automaticamente ao cadastrar a OAB).
// Não é preciso guardar o id interno deles: GET movimentacoes aceita o
// próprio CNJ (sem máscara) como {id} no path.

/**
 * Garante que o processo está cadastrado na conta do TramitaSign — só assim
 * eles importam e mantêm as movimentações atualizadas (endpoint de leitura
 * nunca dispara import sozinho). Idempotente: 201 (criado agora) e 422
 * (já existia) contam como sucesso.
 */
export async function tramitaGarantirProcessoCadastrado(
  numeroCNJ: string
): Promise<boolean> {
  if (!(await contaAutorizadaParaChamarTramitaSign())) {
    logIntegracaoNaoConfigurada("tramitaGarantirProcessoCadastrado");
    return false;
  }
  try {
    const res = await fetch(`${baseUrl()}/processos`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        lawsuit: { number: numeroCNJ, kind: "judicial" },
      }),
    });
    if (res.status === 201 || res.status === 422) return true;
    if (res.status === 402) {
      console.error(
        "[TramitaSign] garantirProcessoCadastrado: plano sem acesso à API de processos"
      );
      return false;
    }
    const txt = await res.text().catch(() => "");
    console.error(
      `[TramitaSign] garantirProcessoCadastrado: HTTP ${res.status} — ${txt.slice(0, 300)}`
    );
    return false;
  } catch (e) {
    console.error("[TramitaSign] garantirProcessoCadastrado error:", e);
    return false;
  }
}

export interface TramitaMovimento {
  dataHora: string | null;
  descricao: string | null;
  tipoNome: string | null;
  grau: string | null;
}

/**
 * Busca as movimentações já importadas pelo TramitaSign para o processo
 * (aceita o CNJ sem máscara direto como {id}). Nunca dispara import — só
 * lê o que já foi coletado; processo recém-cadastrado pode voltar vazio
 * até a próxima rodada de importação deles.
 */
export async function tramitaBuscarMovimentacoes(
  numeroCNJ: string
): Promise<TramitaMovimento[]> {
  if (!(await contaAutorizadaParaChamarTramitaSign())) {
    logIntegracaoNaoConfigurada("tramitaBuscarMovimentacoes");
    return [];
  }
  const idSemMascara = numeroCNJ.replace(/\D/g, "");
  try {
    const res = await fetch(
      `${baseUrl()}/processos/${idSemMascara}/movimentacoes?per_page=100`,
      { headers: headers() }
    );
    if (!res.ok) {
      if (res.status !== 404) {
        const txt = await res.text().catch(() => "");
        console.error(
          `[TramitaSign] buscarMovimentacoes: HTTP ${res.status} — ${txt.slice(0, 300)}`
        );
      }
      return [];
    }
    const data = await res.json();
    const movements = Array.isArray(data?.movements) ? data.movements : [];
    return movements.map((m: Record<string, unknown>) => ({
      dataHora: typeof m.data_hora === "string" ? m.data_hora : null,
      descricao: typeof m.descricao === "string" ? m.descricao : null,
      tipoNome: typeof m.tipo_nome === "string" ? m.tipo_nome : null,
      grau: typeof m.grau === "string" ? m.grau : null,
    }));
  } catch (e) {
    console.error("[TramitaSign] buscarMovimentacoes error:", e);
    return [];
  }
}
