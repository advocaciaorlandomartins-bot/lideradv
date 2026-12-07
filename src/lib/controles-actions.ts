"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import sql from "./db";
import { getSession } from "./session";
import { hasPermission } from "./permissoes";
import { podeAcessarControle } from "./acesso";
import { logAction } from "./audit";
import { registrarPontosConclusao, reverterPontosConclusao } from "./pontuacao";
import { checklistCompleto } from "./checklist";
import { alertarPrazoFatalNovo } from "./resumo-diario";
import { agendarLembretesResponsavelControleFatal } from "./lembretes";

export type ControleFormState = {
  error?: string;
  success?: boolean;
  id?: string;
  /** true só quando o controle criado/atualizado é fatal, tem responsável
   * com telefone cadastrado, e os avisos dedicados a ele (imediato +
   * 5d/1d antes) foram agendados — usado pra tela não afirmar "o
   * responsável foi avisado" quando isso de fato não aconteceu (ex: sem
   * responsável, responsável sem telefone, ou controle não fatal). */
  avisoResponsavelAgendado?: boolean;
} | null;

async function buildDadosAudiencia(formData: FormData): Promise<string | null> {
  const hora = ((formData.get("hora") as string) ?? "").trim() || null;
  const linkVirtual =
    ((formData.get("link_virtual") as string) ?? "").trim() || null;
  const localMode = (formData.get("local_mode") as string) ?? "existente";
  let localId = ((formData.get("local_id") as string) ?? "").trim() || null;
  let localTitulo: string | null = null;

  if (localMode === "novo") {
    const novoTitulo =
      ((formData.get("novo_local_titulo") as string) ?? "").trim() || null;
    const novoEndereco =
      ((formData.get("novo_local_endereco") as string) ?? "").trim() || null;
    const novoMapa =
      ((formData.get("novo_local_mapa") as string) ?? "").trim() || null;
    if (novoTitulo) {
      const rows = await sql`
        INSERT INTO locais_audiencia (titulo, endereco, mapa_url)
        VALUES (${novoTitulo}, ${novoEndereco}, ${novoMapa})
        ON CONFLICT (titulo) DO UPDATE SET titulo = EXCLUDED.titulo
        RETURNING id::text, titulo
      `;
      localId = String(rows[0].id);
      localTitulo = String(rows[0].titulo);
    }
  } else if (localId === "outro") {
    const outroTexto =
      ((formData.get("local_outro_texto") as string) ?? "").trim() || null;
    localTitulo = outroTexto;
    localId = null;
  } else if (localId) {
    const rows = await sql`
      SELECT titulo FROM locais_audiencia WHERE id = ${localId}::uuid
    `;
    localTitulo = rows[0]?.titulo ? String(rows[0].titulo) : null;
  }

  const dados: Record<string, string | null> = {
    hora,
    link_virtual: linkVirtual,
    local_id: localId,
    local_titulo: localTitulo,
  };

  const hasDados = Object.values(dados).some((v) => v !== null);
  return hasDados ? JSON.stringify(dados) : null;
}

function subtractDays(dateStr: string, days: number): string {
  if (!dateStr) return "";
  const d = new Date(dateStr + "T12:00:00");
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

async function insertOrUpdateLinkedControle(params: {
  existingId: string | null;
  tipo: string;
  dataEvento: string;
  descricao: string;
  clienteId: string | null;
  processoId: string | null;
  responsavelId: string | null;
  tipoDemanda: string | null;
}): Promise<string> {
  const {
    existingId,
    tipo,
    dataEvento,
    descricao,
    clienteId,
    processoId,
    responsavelId,
    tipoDemanda,
  } = params;

  if (existingId) {
    await sql`UPDATE controles SET data_evento = ${dataEvento}::date, updated_at = NOW() WHERE id = ${existingId}::uuid`;
    return existingId;
  }

  let rows;
  if (clienteId && processoId && responsavelId) {
    rows = await sql`
      INSERT INTO controles (tipo, data_evento, descricao, cliente_id, processo_id, responsavel_id, tipo_demanda)
      VALUES (${tipo}, ${dataEvento}::date, ${descricao}, ${clienteId}::uuid, ${processoId}::uuid, ${responsavelId}::uuid, ${tipoDemanda})
      RETURNING id::text
    `;
  } else if (clienteId && processoId) {
    rows = await sql`
      INSERT INTO controles (tipo, data_evento, descricao, cliente_id, processo_id, tipo_demanda)
      VALUES (${tipo}, ${dataEvento}::date, ${descricao}, ${clienteId}::uuid, ${processoId}::uuid, ${tipoDemanda})
      RETURNING id::text
    `;
  } else if (clienteId && responsavelId) {
    rows = await sql`
      INSERT INTO controles (tipo, data_evento, descricao, cliente_id, responsavel_id, tipo_demanda)
      VALUES (${tipo}, ${dataEvento}::date, ${descricao}, ${clienteId}::uuid, ${responsavelId}::uuid, ${tipoDemanda})
      RETURNING id::text
    `;
  } else if (clienteId) {
    rows = await sql`
      INSERT INTO controles (tipo, data_evento, descricao, cliente_id, tipo_demanda)
      VALUES (${tipo}, ${dataEvento}::date, ${descricao}, ${clienteId}::uuid, ${tipoDemanda})
      RETURNING id::text
    `;
  } else {
    rows = await sql`
      INSERT INTO controles (tipo, data_evento, descricao, tipo_demanda)
      VALUES (${tipo}, ${dataEvento}::date, ${descricao}, ${tipoDemanda})
      RETURNING id::text
    `;
  }
  return String(rows[0].id);
}

async function buildDadosImplantadosData(
  formData: FormData,
  clienteId: string | null,
  processoId: string | null,
  responsavelId: string | null,
  tipoDemanda: string | null,
  descricao: string
): Promise<string | null> {
  const data1pag = ((formData.get("data_1pag") as string) ?? "").trim() || null;
  const dataCessacao =
    ((formData.get("data_cessacao") as string) ?? "").trim() || null;
  const existingImplantadosId =
    ((formData.get("implantados_id") as string) ?? "").trim() || null;
  const existingDcbId =
    ((formData.get("dcb_id") as string) ?? "").trim() || null;

  let implantadosId: string | null = existingImplantadosId;
  let dcbId: string | null = existingDcbId;

  if (data1pag) {
    implantadosId = await insertOrUpdateLinkedControle({
      existingId: existingImplantadosId,
      tipo: "implantados",
      dataEvento: data1pag,
      descricao: descricao || "Benefício implantado (1° Pagamento)",
      clienteId,
      processoId,
      responsavelId,
      tipoDemanda,
    });
  }

  if (dataCessacao) {
    const dcbData = subtractDays(dataCessacao, 15);
    dcbId = await insertOrUpdateLinkedControle({
      existingId: existingDcbId,
      tipo: "dcb",
      dataEvento: dcbData,
      descricao: descricao || "DCB — Prorrogação automática",
      clienteId,
      processoId,
      responsavelId,
      tipoDemanda,
    });
  }

  const dados: Record<string, string | null> = {
    data_1pag: data1pag,
    data_cessacao: dataCessacao,
    implantados_id: implantadosId,
    dcb_id: dcbId,
  };

  const hasDados = Object.values(dados).some((v) => v !== null);
  return hasDados ? JSON.stringify(dados) : null;
}

async function buildDadosPrazoInss(formData: FormData): Promise<string | null> {
  const numeroRequerimento =
    ((formData.get("numero_requerimento") as string) ?? "").trim() || null;
  const tipoRequerimento =
    ((formData.get("tipo_requerimento") as string) ?? "").trim() || null;

  const dados: Record<string, string | null> = {
    numero_requerimento: numeroRequerimento,
    tipo_requerimento: tipoRequerimento,
  };

  const hasDados = Object.values(dados).some((v) => v !== null);
  return hasDados ? JSON.stringify(dados) : null;
}

async function buildDadosPericia(formData: FormData): Promise<string | null> {
  const hora = ((formData.get("hora") as string) ?? "").trim() || null;
  const tipoPericia =
    ((formData.get("tipo_pericia") as string) ?? "").trim() || null;
  let localId = ((formData.get("local_id") as string) ?? "").trim() || null;
  let localTitulo: string | null = null;

  if (localId === "outro") {
    const outroTexto =
      ((formData.get("local_outro_texto") as string) ?? "").trim() || null;
    localTitulo = outroTexto;
    localId = null;
  } else if (localId) {
    const rows = await sql`
      SELECT titulo FROM locais_pericia WHERE id = ${localId}::uuid
    `;
    localTitulo = rows[0]?.titulo ? String(rows[0].titulo) : null;
  }

  const dados: Record<string, string | null> = {
    hora,
    tipo_pericia: tipoPericia,
    local_id: localId,
    local_titulo: localTitulo,
  };

  const hasDados = Object.values(dados).some((v) => v !== null);
  return hasDados ? JSON.stringify(dados) : null;
}

export async function createControleAction(
  _prev: ControleFormState,
  formData: FormData
): Promise<ControleFormState> {
  const session = await getSession();
  if (!session || !hasPermission(session, "controles", "criar"))
    return { error: "Sem permissão." };

  const tipo = (formData.get("tipo") as string) ?? "";
  const dataEvento =
    ((formData.get("data_evento") as string) ?? "").trim() || null;
  const prazoInterno =
    ((formData.get("prazo_interno") as string) ?? "").trim() || null;
  const descricao = ((formData.get("descricao") as string) ?? "").trim();
  const clienteId =
    ((formData.get("cliente_id") as string) ?? "").trim() || null;
  const processoId =
    ((formData.get("processo_id") as string) ?? "").trim() || null;
  // Só administrador escolhe/reatribui responsável — um usuário comum
  // (ex: um Advogado(a) sem esse privilégio) sempre vira responsável de
  // qualquer controle que ele criar, mesmo que a tela mande outro id (o
  // campo do formulário é ignorado nesse caso). Regra de negócio pedida
  // explicitamente pelo dono do escritório, não só uma preferência de UI.
  // controles.responsavel_id referencia usuarios(id), não colaboradores
  // (id) — usar session.id direto, não getColaboradorIdForUser.
  const podeEscolherResponsavel = hasPermission(
    session,
    "configuracoes",
    "editar"
  );
  const responsavelId = podeEscolherResponsavel
    ? ((formData.get("responsavel_id") as string) ?? "").trim() || null
    : session.id;
  const tipoDemanda =
    ((formData.get("tipo_demanda") as string) ?? "").trim() || null;
  const observacoes =
    ((formData.get("observacoes") as string) ?? "").trim() || null;
  const prioridade =
    (["baixa", "media", "alta"].includes(
      (formData.get("prioridade") as string) ?? ""
    )
      ? (formData.get("prioridade") as string)
      : "media") || "media";
  const fatal = formData.get("fatal") === "on";
  const pontosRaw = ((formData.get("pontos") as string) ?? "").trim();
  const pontos =
    pontosRaw && /^\d+$/.test(pontosRaw) && Number(pontosRaw) > 0
      ? Number(pontosRaw)
      : 1;
  const publicacaoIdRaw = (
    (formData.get("publicacao_id") as string) ?? ""
  ).trim();
  const publicacaoId =
    publicacaoIdRaw && /^\d+$/.test(publicacaoIdRaw)
      ? Number(publicacaoIdRaw)
      : null;
  const checklistTexto = (formData.get("checklist_texto") as string) ?? "";
  const checklistJsonNovo = JSON.stringify(
    checklistTexto
      .split("\n")
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 30)
      .map((texto) => ({ texto: texto.slice(0, 200), feito: false }))
  );

  if (!tipo) return { error: "Tipo de controle obrigatório." };
  if (
    tipo !== "audiencias" &&
    tipo !== "pericias" &&
    tipo !== "implantados-data" &&
    tipo !== "dcb" &&
    !descricao
  )
    return { error: "Descrição é obrigatória." };

  let dadosJson: string | null = null;
  try {
    if (tipo === "audiencias") dadosJson = await buildDadosAudiencia(formData);
    else if (tipo === "pericias") dadosJson = await buildDadosPericia(formData);
    else if (tipo === "prazos_inss")
      dadosJson = await buildDadosPrazoInss(formData);
    else if (tipo === "implantados-data")
      dadosJson = await buildDadosImplantadosData(
        formData,
        clienteId,
        processoId,
        responsavelId,
        tipoDemanda,
        descricao
      );
  } catch (err) {
    console.error("buildDados:", err);
    return { error: "Erro ao processar dados." };
  }

  let novoId: string | null = null;
  try {
    if (clienteId && processoId && responsavelId) {
      const rows = await sql`
        INSERT INTO controles (tipo, data_evento, prazo_interno, descricao, prioridade, fatal, cliente_id, processo_id, responsavel_id, tipo_demanda, observacoes, dados, checklist)
        VALUES (${tipo}, ${dataEvento}::date, ${prazoInterno}::date, ${descricao}, ${prioridade}, ${fatal}, ${clienteId}::uuid, ${processoId}::uuid, ${responsavelId}::uuid, ${tipoDemanda}, ${observacoes}, ${dadosJson}::jsonb, ${checklistJsonNovo}::jsonb)
        RETURNING id::text
      `;
      novoId = rows[0]?.id ?? null;
    } else if (clienteId && processoId) {
      const rows = await sql`
        INSERT INTO controles (tipo, data_evento, prazo_interno, descricao, prioridade, fatal, cliente_id, processo_id, tipo_demanda, observacoes, dados, checklist)
        VALUES (${tipo}, ${dataEvento}::date, ${prazoInterno}::date, ${descricao}, ${prioridade}, ${fatal}, ${clienteId}::uuid, ${processoId}::uuid, ${tipoDemanda}, ${observacoes}, ${dadosJson}::jsonb, ${checklistJsonNovo}::jsonb)
        RETURNING id::text
      `;
      novoId = rows[0]?.id ?? null;
    } else if (clienteId && responsavelId) {
      const rows = await sql`
        INSERT INTO controles (tipo, data_evento, prazo_interno, descricao, prioridade, fatal, cliente_id, responsavel_id, tipo_demanda, observacoes, dados, checklist)
        VALUES (${tipo}, ${dataEvento}::date, ${prazoInterno}::date, ${descricao}, ${prioridade}, ${fatal}, ${clienteId}::uuid, ${responsavelId}::uuid, ${tipoDemanda}, ${observacoes}, ${dadosJson}::jsonb, ${checklistJsonNovo}::jsonb)
        RETURNING id::text
      `;
      novoId = rows[0]?.id ?? null;
    } else if (clienteId) {
      const rows = await sql`
        INSERT INTO controles (tipo, data_evento, prazo_interno, descricao, prioridade, fatal, cliente_id, tipo_demanda, observacoes, dados, checklist)
        VALUES (${tipo}, ${dataEvento}::date, ${prazoInterno}::date, ${descricao}, ${prioridade}, ${fatal}, ${clienteId}::uuid, ${tipoDemanda}, ${observacoes}, ${dadosJson}::jsonb, ${checklistJsonNovo}::jsonb)
        RETURNING id::text
      `;
      novoId = rows[0]?.id ?? null;
    } else {
      const rows = await sql`
        INSERT INTO controles (tipo, data_evento, prazo_interno, descricao, prioridade, fatal, tipo_demanda, observacoes, dados, checklist)
        VALUES (${tipo}, ${dataEvento}::date, ${prazoInterno}::date, ${descricao}, ${prioridade}, ${fatal}, ${tipoDemanda}, ${observacoes}, ${dadosJson}::jsonb, ${checklistJsonNovo}::jsonb)
        RETURNING id::text
      `;
      novoId = rows[0]?.id ?? null;
    }
    if (novoId) {
      await sql`
        UPDATE controles
        SET pontos = ${pontos},
            publicacao_id = COALESCE(${publicacaoId}, publicacao_id)
        WHERE id = ${novoId}::uuid
      `;
    }
  } catch (err) {
    console.error("createControleAction:", err);
    return { error: "Erro ao criar controle." };
  }

  await logAction({
    acao: "criar",
    entidade: "controle",
    descricao: `Criou controle: ${tipo}`,
  });

  let avisoResponsavelAgendado = false;

  if (fatal && novoId) {
    const descricaoFinal = descricao || tipo;
    const clienteIdFinal = clienteId;

    // Alerta geral do escritório (já existia) — segue em background, não
    // precisa que a tela espere isso pra responder.
    after(async () => {
      const clienteNome = clienteIdFinal
        ? await sql`SELECT name FROM clients WHERE id = ${clienteIdFinal}::uuid`
            .then((r) => (r[0]?.name as string | undefined) ?? null)
            .catch(() => null)
        : null;
      await alertarPrazoFatalNovo(descricaoFinal, dataEvento, clienteNome);
    });

    // Aviso dedicado ao responsável do controle (pedido do Orlando,
    // 2026-11-05: generalizado de Processar Judicial pra qualquer controle
    // fatal criado por aqui — formulário manual, Processar Judicial etc.).
    // Síncrono (só inserts em lembretes_agendados, sem chamada de API aqui
    // dentro) pra poder reportar de verdade se o aviso foi agendado.
    if (responsavelId && clienteIdFinal && dataEvento) {
      try {
        const [usr] = await sql`
          SELECT colaborador_id::text FROM usuarios WHERE id = ${responsavelId}::uuid
        `;
        const colaboradorId =
          (usr?.colaborador_id as string | undefined) ?? null;
        if (colaboradorId) {
          const [col] = await sql`
            SELECT telefone, nome FROM colaboradores WHERE id = ${colaboradorId}::uuid
          `;
          const colaboradorTelefone = col?.telefone
            ? String(col.telefone)
            : null;
          const colaboradorNome = col?.nome ? String(col.nome) : null;
          if (colaboradorTelefone) {
            const [cli] = await sql`
              SELECT name FROM clients WHERE id = ${clienteIdFinal}::uuid
            `;
            await agendarLembretesResponsavelControleFatal({
              controleId: novoId,
              clienteId: clienteIdFinal,
              clienteNome: (cli?.name as string | undefined) ?? "",
              descricao: descricaoFinal,
              dataEvento: new Date(`${dataEvento}T12:00:00`),
              colaboradorTelefone,
              colaboradorNome: colaboradorNome ?? "Responsável",
            });
            avisoResponsavelAgendado = true;
          }
        }
      } catch (err) {
        console.error(
          "[createControleAction] falha ao agendar aviso do responsável:",
          err
        );
      }
    }
  }

  revalidatePath("/dashboard/controles");
  return {
    success: true,
    id: novoId ?? undefined,
    avisoResponsavelAgendado,
  };
}

/**
 * Cria prazo/audiência diretamente, com o responsável sendo o do PROCESSO
 * vinculado (se houver) em vez de ficar em branco. Usado pelos fluxos de
 * "um clique, cria de verdade" — Processar Judicial (modal na ficha do
 * cliente) e o botão "Criar prazo"/"Criar audiência" do Resumo Inteligente
 * de uma publicação. Sem resolver o responsável aqui, o prazo criado não
 * aparecia pro advogado responsável em nenhuma visão filtrada por
 * responsável (Minhas Tarefas, Controles sem "ver todos"), só pra quem tem
 * processos_ver_todos.
 *
 * processos.responsavel_id referencia colaboradores(id), mas
 * controles.responsavel_id referencia usuarios(id) (mesma regra já
 * documentada dentro de createControleAction) — por isso faz a conversão
 * colaborador→usuário aqui antes de montar o form, em vez de repassar o id
 * do processo direto (isso gravaria um colaboradores.id num campo que
 * espera usuarios.id, quebrando silenciosamente qualquer filtro por
 * responsável que depois comparasse com session.id).
 *
 * fatal=true sempre — prazo de intimação/decisão perdido pode encerrar o
 * direito do cliente. createControleAction cuida do resto sozinho a partir
 * daqui: alerta pro escritório, resumo diário por e-mail, Agenda/Controles,
 * e — se o responsavel_id resolvido abaixo tiver telefone cadastrado — os
 * avisos dedicados a ele (aviso quase-imediato + 5 e 1 dia antes do
 * vencimento, nunca só "no dia"; ver agendarLembretesResponsavelControleFatal
 * em lembretes.ts), já generalizado pra valer em qualquer controle fatal
 * criado no sistema, não só por aqui.
 */
export async function criarControleComResponsavelDoProcessoAction(opts: {
  clienteId: string;
  clienteNome: string;
  processoId: string | null;
  tipo: "prazos" | "audiencias";
  descricao: string;
  dataEvento: string;
  hora?: string | null;
  localTexto?: string | null;
  publicacaoId?: number | null;
}): Promise<ControleFormState> {
  const session = await getSession();
  if (!session || !hasPermission(session, "controles", "criar"))
    return { error: "Sem permissão." };

  let usuarioResponsavelId: string | null = null;
  if (opts.processoId) {
    const [proc] = await sql`
      SELECT responsavel_id::text FROM processos WHERE id = ${opts.processoId}::uuid
    `;
    const colaboradorId = (proc?.responsavel_id as string | undefined) ?? null;
    if (colaboradorId) {
      const [usr] = await sql`
        SELECT id::text FROM usuarios WHERE colaborador_id = ${colaboradorId}::uuid
      `;
      usuarioResponsavelId = (usr?.id as string | undefined) ?? null;
    }
  }

  const form = new FormData();
  form.set("tipo", opts.tipo);
  form.set("cliente_id", opts.clienteId);
  if (opts.processoId) form.set("processo_id", opts.processoId);
  if (usuarioResponsavelId) form.set("responsavel_id", usuarioResponsavelId);
  form.set("descricao", opts.descricao);
  form.set("data_evento", opts.dataEvento);
  form.set("fatal", "on");
  form.set("prioridade", "alta");
  if (opts.publicacaoId != null)
    form.set("publicacao_id", String(opts.publicacaoId));
  if (opts.tipo === "audiencias") {
    if (opts.hora) form.set("hora", opts.hora);
    if (opts.localTexto) {
      form.set("local_mode", "existente");
      form.set("local_id", "outro");
      form.set("local_outro_texto", opts.localTexto);
    }
  }

  return createControleAction(null, form);
}

export async function updateControleAction(
  _prev: ControleFormState,
  formData: FormData
): Promise<ControleFormState> {
  const session = await getSession();
  if (!session || !hasPermission(session, "controles", "editar"))
    return { error: "Sem permissão." };

  const id = (formData.get("id") as string) ?? "";
  const tipo = (formData.get("tipo") as string) ?? "";
  const dataEvento =
    ((formData.get("data_evento") as string) ?? "").trim() || null;
  const prazoInterno =
    ((formData.get("prazo_interno") as string) ?? "").trim() || null;
  const descricao = ((formData.get("descricao") as string) ?? "").trim();
  const status = ((formData.get("status") as string) ?? "").trim() || null;
  const clienteId =
    ((formData.get("cliente_id") as string) ?? "").trim() || null;
  const processoId =
    ((formData.get("processo_id") as string) ?? "").trim() || null;
  const tipoDemanda =
    ((formData.get("tipo_demanda") as string) ?? "").trim() || null;
  const observacoes =
    ((formData.get("observacoes") as string) ?? "").trim() || null;
  const prioridade =
    (["baixa", "media", "alta"].includes(
      (formData.get("prioridade") as string) ?? ""
    )
      ? (formData.get("prioridade") as string)
      : "media") || "media";
  const fatal = formData.get("fatal") === "on";
  const pontosRaw = ((formData.get("pontos") as string) ?? "").trim();
  const pontos =
    pontosRaw && /^\d+$/.test(pontosRaw) && Number(pontosRaw) > 0
      ? Number(pontosRaw)
      : 1;

  if (!id) return { error: "ID inválido." };
  // Checagem de módulo acima é só "tem acesso a Controles" — sem isto,
  // qualquer colaborador com permissão de editar controles podia editar o
  // controle de QUALQUER outro colega só sabendo o UUID (achado em
  // auditoria de segurança 2026-10-15; mesmo padrão já corrigido pra
  // processos/clientes/leads/perícias, faltava aqui).
  if (!(await podeAcessarControle(session, id)))
    return { error: "Sem permissão." };
  if (!tipo) return { error: "Tipo obrigatório." };
  if (
    tipo !== "audiencias" &&
    tipo !== "pericias" &&
    tipo !== "implantados-data" &&
    tipo !== "dcb" &&
    !descricao
  )
    return { error: "Descrição é obrigatória." };

  const dbStatus = status === "pendente" || !status ? null : status;

  const [antes] = await sql`
    SELECT fatal, responsavel_id::text FROM controles WHERE id = ${id}::uuid
  `.catch(() => [] as { fatal: boolean; responsavel_id: string | null }[]);
  const eraFatal = !!antes?.fatal;

  // Só administrador reatribui responsável — mesma regra de
  // createControleAction. Ignora o que veio no formulário e mantém o que
  // já estava salvo; sem isso, um usuário comum editando o próprio
  // controle pra "dar baixa" (mudar status) conseguia de quebra trocar o
  // responsável pra qualquer outra pessoa, e a tela nem escondia essa
  // opção — reportado de verdade pelo dono do escritório. Exceção: se
  // ainda não tinha ninguém responsável, quem está editando assume
  // (equivalente a "pegar" a tarefa), em vez de continuar sem dono.
  // controles.responsavel_id referencia usuarios(id) — session.id direto.
  const podeEscolherResponsavel = hasPermission(
    session,
    "configuracoes",
    "editar"
  );
  const responsavelId = podeEscolherResponsavel
    ? ((formData.get("responsavel_id") as string) ?? "").trim() || null
    : (antes?.responsavel_id ?? session.id);

  let dadosJson: string | null = null;
  try {
    if (tipo === "audiencias") dadosJson = await buildDadosAudiencia(formData);
    else if (tipo === "pericias") dadosJson = await buildDadosPericia(formData);
    else if (tipo === "prazos_inss")
      dadosJson = await buildDadosPrazoInss(formData);
    else if (tipo === "implantados-data")
      dadosJson = await buildDadosImplantadosData(
        formData,
        clienteId,
        processoId,
        responsavelId,
        tipoDemanda,
        descricao
      );
  } catch (err) {
    console.error("buildDados:", err);
    return { error: "Erro ao processar dados." };
  }

  try {
    if (clienteId && processoId && responsavelId) {
      await sql`
        UPDATE controles SET
          tipo = ${tipo}, data_evento = ${dataEvento}::date, prazo_interno = ${prazoInterno}::date,
          descricao = ${descricao}, status = ${dbStatus}, prioridade = ${prioridade}, fatal = ${fatal}, pontos = ${pontos},
          cliente_id = ${clienteId}::uuid,
          processo_id = ${processoId}::uuid, responsavel_id = ${responsavelId}::uuid,
          tipo_demanda = ${tipoDemanda}, observacoes = ${observacoes},
          dados = ${dadosJson}::jsonb, updated_at = NOW()
        WHERE id = ${id}::uuid
      `;
    } else if (clienteId && processoId) {
      await sql`
        UPDATE controles SET
          tipo = ${tipo}, data_evento = ${dataEvento}::date, prazo_interno = ${prazoInterno}::date,
          descricao = ${descricao}, status = ${dbStatus}, prioridade = ${prioridade}, fatal = ${fatal}, pontos = ${pontos},
          cliente_id = ${clienteId}::uuid,
          processo_id = ${processoId}::uuid, responsavel_id = NULL,
          tipo_demanda = ${tipoDemanda}, observacoes = ${observacoes},
          dados = ${dadosJson}::jsonb, updated_at = NOW()
        WHERE id = ${id}::uuid
      `;
    } else if (clienteId) {
      await sql`
        UPDATE controles SET
          tipo = ${tipo}, data_evento = ${dataEvento}::date, prazo_interno = ${prazoInterno}::date,
          descricao = ${descricao}, status = ${dbStatus}, prioridade = ${prioridade}, fatal = ${fatal}, pontos = ${pontos},
          cliente_id = ${clienteId}::uuid,
          processo_id = NULL, responsavel_id = NULL,
          tipo_demanda = ${tipoDemanda}, observacoes = ${observacoes},
          dados = ${dadosJson}::jsonb, updated_at = NOW()
        WHERE id = ${id}::uuid
      `;
    } else {
      await sql`
        UPDATE controles SET
          tipo = ${tipo}, data_evento = ${dataEvento}::date, prazo_interno = ${prazoInterno}::date,
          descricao = ${descricao}, status = ${dbStatus}, prioridade = ${prioridade}, fatal = ${fatal}, pontos = ${pontos},
          cliente_id = NULL, processo_id = NULL, responsavel_id = NULL,
          tipo_demanda = ${tipoDemanda}, observacoes = ${observacoes},
          dados = ${dadosJson}::jsonb, updated_at = NOW()
        WHERE id = ${id}::uuid
      `;
    }
  } catch (err) {
    console.error("updateControleAction:", err);
    return { error: "Erro ao atualizar controle." };
  }

  await logAction({
    acao: "editar",
    entidade: "controle",
    entidadeId: id,
    descricao: `Editou controle: ${tipo}`,
  });

  // Só dispara na transição false→true — reeditar um controle já fatal
  // (mudar outro campo qualquer) não deve reenviar o alerta.
  if (fatal && !eraFatal) {
    const descricaoFinal = descricao || tipo;
    const clienteIdFinal = clienteId;
    after(async () => {
      const clienteNome = clienteIdFinal
        ? await sql`SELECT name FROM clients WHERE id = ${clienteIdFinal}::uuid`
            .then((r) => (r[0]?.name as string | undefined) ?? null)
            .catch(() => null)
        : null;
      await alertarPrazoFatalNovo(descricaoFinal, dataEvento, clienteNome);
    });
  }

  revalidatePath("/dashboard/controles");
  return { success: true };
}

export async function updateStatusControleAction(
  id: string,
  novoStatus: "concluido" | "cancelado" | "pendente"
): Promise<{ error?: string }> {
  const session = await getSession();
  if (!session || !hasPermission(session, "controles", "editar"))
    return { error: "Sem permissão." };
  if (!(await podeAcessarControle(session, id)))
    return { error: "Sem permissão." };
  if (novoStatus === "concluido" && !(await checklistCompleto("controle", id)))
    return { error: "Marque todos os itens do checklist antes de concluir." };

  const dbStatus = novoStatus === "pendente" ? null : novoStatus;
  await sql`UPDATE controles SET status = ${dbStatus}, updated_at = NOW() WHERE id = ${id}::uuid`;
  if (novoStatus === "concluido") {
    await registrarPontosConclusao("controle", id);
  } else {
    await reverterPontosConclusao("controle", id);
  }
  await logAction({
    acao: "editar",
    entidade: "controle",
    entidadeId: id,
    descricao: `Status → ${novoStatus}`,
  });
  revalidatePath("/dashboard/controles");
  return {};
}

/** Adia a data do controle sem abrir o formulário completo — usado nos botões rápidos do quadro Kanban. */
export async function adiarControleAction(
  id: string,
  novaData: string
): Promise<{ error?: string }> {
  const session = await getSession();
  if (!session || !hasPermission(session, "controles", "editar"))
    return { error: "Sem permissão." };
  if (!(await podeAcessarControle(session, id)))
    return { error: "Sem permissão." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(novaData)) return { error: "Data inválida." };

  await sql`UPDATE controles SET data_evento = ${novaData}::date, updated_at = NOW() WHERE id = ${id}::uuid`;
  await logAction({
    acao: "editar",
    entidade: "controle",
    entidadeId: id,
    descricao: `Prazo adiado para ${novaData}`,
  });
  revalidatePath("/dashboard/controles");
  return {};
}

/** Troca o responsável sem abrir o formulário completo — mesma regra do form completo: só administrador reatribui. */
export async function reatribuirControleAction(
  id: string,
  novoResponsavelId: string | null
): Promise<{ error?: string }> {
  const session = await getSession();
  if (!session || !hasPermission(session, "controles", "editar"))
    return { error: "Sem permissão." };
  if (!(await podeAcessarControle(session, id)))
    return { error: "Sem permissão." };
  if (!hasPermission(session, "configuracoes", "editar"))
    return { error: "Só um administrador pode reatribuir." };

  await sql`UPDATE controles SET responsavel_id = ${novoResponsavelId}::uuid, updated_at = NOW() WHERE id = ${id}::uuid`;
  await logAction({
    acao: "editar",
    entidade: "controle",
    entidadeId: id,
    descricao: "Responsável reatribuído",
  });
  revalidatePath("/dashboard/controles");
  return {};
}

export async function deleteControleAction(id: string): Promise<void> {
  const session = await getSession();
  if (!session || !hasPermission(session, "controles", "excluir")) return;
  if (!(await podeAcessarControle(session, id))) return;

  // Antes de excluir: reverte pontos se o controle já tinha sido concluído
  // — sem isso, o ponto "zumbi" (sem controle de origem) continuava sendo
  // somado no ranking pra sempre. Achado em auditoria de 2026-10-10.
  await reverterPontosConclusao("controle", id);
  await sql`DELETE FROM controles WHERE id = ${id}::uuid`;
  await logAction({
    acao: "excluir",
    entidade: "controle",
    entidadeId: id,
    descricao: "Excluiu controle",
  });
  revalidatePath("/dashboard/controles");
}
