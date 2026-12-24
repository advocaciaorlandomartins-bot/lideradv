import type { ClientFull } from "./clients-db";
import type { EscritorioConfig } from "./escritorio-db";
import type { AdvogadoParaDocumento, Colaborador } from "./colaboradores-db";
import type { Block } from "./modelo-blocks";

// Não inclui a cidade individual de cada advogado aqui — antes causava um
// texto inconsistente dentro da mesma lista corrida (só aparecia "com
// endereço profissional em X" pra quem tinha o campo Cidade preenchido no
// cadastro, ficando faltando pros outros) e virou redundante depois que
// {{endereco_escritorio}} passou a cobrir o endereço completo (rua + CEP)
// numa cláusula própria do documento.
export function formatAdvogado(a: AdvogadoParaDocumento): string {
  return `${a.nome}, inscrito(a) na OAB/${a.oab_uf} sob o nº ${a.oab}`;
}

/**
 * Expande o placeholder signatureLineAdvogados numa linha de assinatura
 * própria por advogado ativo (mesma lista/critério de {{advogados}} —
 * getAdvogadosParaDocumento) — substitui o padrão antigo de um
 * signatureLine só com {{advogados}} (todos os nomes numa linha corrida,
 * uma única linha de assinatura pra todos assinarem juntos) sempre que o
 * documento precisa de uma linha separada por advogado, não importa
 * quantos existam. Chamada em todo ponto de geração ANTES de
 * substituteVariablesInBlocks/blocksToHtml/renderBlocks — ver callers.
 */
export function expandSignatureLineAdvogados(
  blocks: Block[],
  advogados: AdvogadoParaDocumento[]
): Block[] {
  return blocks.flatMap((b): Block[] => {
    if (b.type !== "signatureLineAdvogados") return [b];
    if (advogados.length === 0) return [{ type: "signatureLine", label: "" }];
    return advogados.map((a) => ({
      type: "signatureLine" as const,
      label: formatAdvogado(a),
    }));
  });
}

// Junta em texto corrido no padrão jurídico ("Fulano, Ciclano e Beltrano")
// em vez de vírgula solta no fim — usado quando mais de um advogado
// precisa aparecer citado no mesmo parágrafo (contrato, procuração etc.).
function joinComE(items: string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;
}

// Cobre a tabela "RENDA FAMILIAR" do Formulário LOAS — número fixo de
// linhas (variáveis {{membro1_nome}}..{{membro6_cpf}}) pra caber no
// mecanismo de substituição por regex já existente, sem precisar de um
// tipo de bloco de tabela dinâmica no editor. Linha sem membro cadastrado
// nessa posição fica em branco no documento.
const MAX_MEMBROS_FAMILIA = 6;

// O CadÚnico não traz renda mensal individual por pessoa — só a faixa per
// capita da família inteira (ex: "Entre R$ 210,01 até meio salário
// mínimo"). A pedido do Orlando, a coluna "Remuneração mensal em R$" da
// tabela usa o valor inicial dessa faixa (ex: "R$ 210,01"), repetido pra
// cada membro cadastrado — não é o valor real de cada um, só o piso da
// faixa em que a família se enquadra.
function extrairValorPerCapita(texto: string | null): string {
  if (!texto) return "";
  const m = texto.match(/R\$\s*[\d.,]+/);
  return m ? m[0] : "";
}

/**
 * Qualificação pronta pra usar em qualquer "EU, {{qualificacao}}, resido/
 * declaro..." — nome, CPF e RG do próprio cliente e, quando ele é menor/
 * incapaz com responsável cadastrado, acrescenta a qualificação do
 * responsável também (parentesco, nome, CPF, RG), SEM substituir o cliente
 * pelo responsável — o cliente continua sendo o declarante, só com a
 * representação legal explícita no texto (mesmo padrão já usado na
 * Declaração Conjunta de Autenticidade de Imagem do JEF, que já cita nome
 * do menor + nome/CPF/RG do responsável). Sem isso, um cliente incapaz virava
 * o único "declarante" de um documento sob pena do art. 299 do Código
 * Penal, sem nenhuma menção a quem de fato responde por ele (achado real do
 * Orlando em 24/12/2026, Declaração de Moradia gerada sem o responsável).
 */
export function montarQualificacaoCliente(
  client: Pick<
    ClientFull,
    | "name"
    | "doc"
    | "rg"
    | "menor_incapaz"
    | "responsavel_nome"
    | "responsavel_cpf"
    | "responsavel_rg"
    | "responsavel_parentesco"
  >
): string {
  const partes = [
    client.name,
    client.doc ? `portador(a) do CPF nº ${client.doc}` : null,
    client.rg ? `portador(a) do RG nº ${client.rg}` : null,
  ].filter(Boolean);
  let qualificacao = partes.join(", ");

  if (client.menor_incapaz && client.responsavel_nome) {
    const parentesco = client.responsavel_parentesco || "responsável legal";
    const respPartes = [
      client.responsavel_cpf
        ? `portador(a) do CPF nº ${client.responsavel_cpf}`
        : null,
      client.responsavel_rg
        ? `portador(a) do RG nº ${client.responsavel_rg}`
        : null,
    ].filter(Boolean);
    qualificacao += `, neste ato representado(a) por seu(sua) ${parentesco}, ${client.responsavel_nome}${
      respPartes.length ? `, ${respPartes.join(", ")}` : ""
    }`;
  }
  return qualificacao;
}

/**
 * Mapa {{variavel}} → valor, usado tanto na geração de PDF (gerar-modelo)
 * quanto na geração de HTML pra assinatura (Assinaturas) — mesma fonte de
 * dados, pra não haver divergência entre o que o cliente vê no PDF e o que
 * ele assina.
 */
export function buildModeloVars(
  client: ClientFull,
  escritorioConfig: EscritorioConfig,
  date: string,
  advogados: AdvogadoParaDocumento[] = []
): Record<string, string> {
  const addrParts = [
    client.street,
    client.addr_number,
    client.complement,
  ].filter(Boolean);
  const enderecoCompleto = `${addrParts.join(", ")}, ${client.neighborhood}, ${client.city}/${client.state}, CEP ${client.cep}`;

  const valorPerCapita = extrairValorPerCapita(
    client.renda_familiar_per_capita
  );
  const membrosVars: Record<string, string> = {};
  for (let i = 0; i < MAX_MEMBROS_FAMILIA; i++) {
    const m = client.membros_familia?.[i];
    const n = i + 1;
    membrosVars[`{{membro${n}_nome}}`] = m?.nome ?? "";
    membrosVars[`{{membro${n}_parentesco}}`] = m?.parentesco ?? "";
    membrosVars[`{{membro${n}_nascimento}}`] = m?.data_nascimento
      ? new Date(m.data_nascimento).toLocaleDateString("pt-BR", {
          timeZone: "UTC",
        })
      : "";
    membrosVars[`{{membro${n}_cpf}}`] = m?.cpf ?? "";
    membrosVars[`{{membro${n}_remuneracao}}`] = m ? valorPerCapita : "";
  }

  return {
    "{{nome}}": client.name,
    "{{cpf_cnpj}}": client.doc,
    "{{tipo}}": client.type === "PF" ? "Pessoa Física" : "Pessoa Jurídica",
    "{{email}}": client.email,
    "{{telefone}}": client.phone,
    "{{cep}}": client.cep ?? "",
    "{{endereco}}": addrParts.join(", "),
    "{{endereco_completo}}": enderecoCompleto,
    "{{bairro}}": client.neighborhood ?? "",
    "{{cidade}}": client.state ? `${client.city}-${client.state}` : client.city,
    "{{estado}}": client.state,
    // birth_date é "YYYY-MM-DD" (sem hora) — Date parseia como UTC meia-noite;
    // timeZone: "UTC" explícito evita retroceder um dia em qualquer ambiente
    // a oeste de Greenwich (mesmo padrão já usado em pdf-templates.tsx e
    // ai-juridico.ts — aqui dependia implicitamente do runtime rodar em UTC).
    "{{data_nascimento}}": client.birth_date
      ? new Date(client.birth_date).toLocaleDateString("pt-BR", {
          timeZone: "UTC",
        })
      : "",
    "{{nome_fantasia}}": client.trade_name ?? "",
    "{{rg}}": client.rg ?? "",
    "{{rg_orgao}}": client.rg_orgao ?? "",
    "{{estado_civil}}": client.estado_civil ?? "",
    "{{genero}}": client.genero ?? "",
    "{{profissao}}": client.profissao ?? "",
    "{{nacionalidade}}": client.nacionalidade ?? "",
    "{{parceria}}": client.parceria ?? "",
    "{{responsavel_nome}}": client.responsavel_nome ?? "",
    "{{responsavel_cpf}}": client.responsavel_cpf ?? "",
    "{{responsavel_rg}}": client.responsavel_rg ?? "",
    "{{responsavel_rg_orgao}}": client.responsavel_rg_orgao ?? "",
    "{{responsavel_telefone}}": client.responsavel_telefone ?? "",
    "{{responsavel_email}}": client.responsavel_email ?? "",
    "{{responsavel_parentesco}}": client.responsavel_parentesco ?? "",
    "{{qualificacao}}": montarQualificacaoCliente(client),
    "{{renda_familiar_per_capita}}": client.renda_familiar_per_capita ?? "",
    ...membrosVars,
    // Respostas de perguntas_extras já salvas antes pra esse cliente (ex:
    // b.1 a b.5 do Formulário LOAS) — sem isso, qualquer geração fora do
    // modal "Gerar Documento" (Assinaturas → Novo envelope, PrevBot) não
    // via essas respostas e mandava a tag {{pergunta_bN}} crua e sem
    // substituir pro documento final. Uma resposta nova digitada na hora
    // (gerar-modelo/route.ts, novo-envelope.tsx) ainda sobrescreve isso,
    // já que é aplicada DEPOIS de chamar buildModeloVars.
    ...Object.fromEntries(
      Object.entries(client.respostas_extras ?? {}).map(([tag, valor]) => [
        `{{${tag}}}`,
        valor,
      ])
    ),
    "{{data_hoje}}": date,
    "{{advogado}}":
      escritorioConfig.oab && escritorioConfig.oab_uf
        ? `${escritorioConfig.nome}, inscrito(a) na OAB/${escritorioConfig.oab_uf} sob o nº ${escritorioConfig.oab}`
        : escritorioConfig.nome,
    // Todos os advogados/advogadas ativos com OAB completa (número + UF)
    // cadastrada, prontos pra citar em procuração/contrato — antes só
    // existia {{advogado}}, que é o nome do escritório, sem OAB nenhuma.
    "{{advogados}}": joinComE(advogados.map(formatAdvogado)),
    // Endereço PROFISSIONAL do escritório (não confundir com {{endereco}}/
    // {{endereco_completo}}, que são do cliente) — usado na cláusula "Com
    // endereço profissional localizado em..." de procuração/contrato.
    // Antes esse endereço vinha digitado fixo no texto do modelo, e não
    // acompanhava quando o cadastro do escritório em Configurações mudava.
    "{{endereco_escritorio}}": [
      escritorioConfig.endereco,
      escritorioConfig.cidade && escritorioConfig.estado
        ? `${escritorioConfig.cidade}/${escritorioConfig.estado}`
        : escritorioConfig.cidade,
      escritorioConfig.cep ? `CEP ${escritorioConfig.cep}` : null,
    ]
      .filter(Boolean)
      .join(", "),
  };
}

function formatPct(pct: number | null): string {
  return pct != null ? `${pct}` : "a combinar";
}

/**
 * Mapa {{variavel}} → valor pro Contrato de Parceria entre Advogados — o
 * colaborador é a "outra parte" do documento (não há cliente envolvido).
 * Reaproveita as mesmas tags de escritório já usadas em
 * procuração/contrato de honorários ({{advogado}}, {{endereco_escritorio}},
 * {{data_hoje}}) pra não duplicar nomenclatura, e adiciona as tags
 * {{colaborador_*}}/{{comissao_*}} específicas desse modelo.
 */
export function buildModeloVarsColaborador(
  colaborador: Colaborador,
  escritorioConfig: EscritorioConfig,
  date: string
): Record<string, string> {
  const enderecoParts = [
    colaborador.street,
    colaborador.addr_number,
    colaborador.complement,
  ].filter(Boolean);
  const enderecoColaborador = [
    enderecoParts.join(", "),
    colaborador.neighborhood,
    colaborador.city && colaborador.state
      ? `${colaborador.city}/${colaborador.state}`
      : colaborador.city,
    colaborador.cep ? `CEP ${colaborador.cep}` : null,
  ]
    .filter(Boolean)
    .join(", ");

  return {
    "{{data_hoje}}": date,
    "{{advogado}}":
      escritorioConfig.oab && escritorioConfig.oab_uf
        ? `${escritorioConfig.nome}, inscrito(a) na OAB/${escritorioConfig.oab_uf} sob o nº ${escritorioConfig.oab}`
        : escritorioConfig.nome,
    "{{endereco_escritorio}}": [
      escritorioConfig.endereco,
      escritorioConfig.cidade && escritorioConfig.estado
        ? `${escritorioConfig.cidade}/${escritorioConfig.estado}`
        : escritorioConfig.cidade,
      escritorioConfig.cep ? `CEP ${escritorioConfig.cep}` : null,
    ]
      .filter(Boolean)
      .join(", "),
    "{{nome_escritorio}}": escritorioConfig.nome,
    "{{oab_escritorio}}": escritorioConfig.oab ?? "",
    "{{cidade_escritorio}}": escritorioConfig.cidade ?? "",
    "{{estado_escritorio}}": escritorioConfig.estado ?? "",
    "{{colaborador_nome}}": colaborador.nome,
    "{{colaborador_oab}}": colaborador.oab ?? "",
    "{{colaborador_oab_uf}}": colaborador.oab_uf ?? "",
    "{{colaborador_oab_numero}}": colaborador.oab ?? "",
    "{{colaborador_endereco}}": enderecoColaborador,
    "{{comissao_administrativo_pct}}": formatPct(
      colaborador.comissao_administrativo_pct
    ),
    "{{comissao_judicial_pct}}": formatPct(colaborador.comissao_judicial_pct),
    "{{comissao_ambos_pct}}": formatPct(colaborador.comissao_ambos_pct),
  };
}

/** Verifica se o colaborador tem os dados mínimos pro Contrato de Parceria (OAB + endereço) — sem isso o PDF sai com lacunas em branco no meio da cláusula. */
export function colaboradorDadosCompletosParaContrato(
  colaborador: Colaborador
): string[] {
  const faltando: string[] = [];
  if (!colaborador.nome.trim()) faltando.push("nome");
  if (!colaborador.email) faltando.push("e-mail");
  if (!colaborador.oab || !colaborador.oab_uf) faltando.push("OAB");
  if (!colaborador.street || !colaborador.city || !colaborador.state)
    faltando.push("endereço");
  // Sem isso, dava pra mandar o contrato com a cláusula de honorários
  // inteira em branco ("a combinar" nas 3 fases) — assinatura vinculante
  // de um texto obviamente incompleto.
  if (
    colaborador.comissao_administrativo_pct == null &&
    colaborador.comissao_judicial_pct == null &&
    colaborador.comissao_ambos_pct == null
  )
    faltando.push("percentual de comissão (Comissão por fase do processo)");
  return faltando;
}

/**
 * Substitui {{variavel}} pelo valor correspondente em texto puro (fallback
 * de modelo sem conteudo_blocks). Passada única com regex — um loop
 * sequencial de split/join por chave reprocessaria, na chave seguinte, um
 * placeholder que por coincidência apareça dentro do VALOR já substituído
 * (ex: nome de cliente contendo literalmente "{{cpf_cnpj}}"), vazando o
 * valor errado pro documento.
 */
export function replaceVars(
  texto: string,
  vars: Record<string, string>
): string {
  const keys = Object.keys(vars);
  if (keys.length === 0) return texto;
  const pattern = new RegExp(
    keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
    "g"
  );
  return texto.replace(pattern, (match) => vars[match] ?? match);
}
