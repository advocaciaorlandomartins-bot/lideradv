"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "./session";
import { hasPermission } from "./permissoes";
import {
  criarCompromisso,
  atualizarCompromisso,
  deletarCompromisso,
} from "./compromissos-db";
import {
  agendarNotificacoesCompromisso,
  cancelarLembretesCompromisso,
} from "./lembretes";
import sql from "./db";

// Tipos que disparam notificação automática + tarefa para colaborador
const TIPOS_COM_NOTIFICACAO = new Set([
  "videochamada",
  "reuniao",
  "fechamento",
  "consulta",
]);

interface CompromissoData {
  titulo: string;
  tipo: string;
  dataInicio: string;
  horaInicio: string | null;
  horaFim: string | null;
  localLink: string | null;
  descricao: string | null;
  status?: string;
  clienteId?: string | null;
  responsavelLogin?: string | null;
}

/**
 * Agenda os avisos de WhatsApp de um compromisso (colaborador + cliente) e,
 * opcionalmente, cria a tarefa em `controles`. Usado tanto na criação quanto
 * na edição — na edição os lembretes antigos já foram baixados antes de
 * chamar isto, senão o cliente receberia o aviso com a data/horário antigos.
 */
async function agendarAvisosCompromisso(
  id: string,
  data: CompromissoData,
  sessionLogin: string,
  opts: { criarTarefa: boolean }
): Promise<void> {
  if (!TIPOS_COM_NOTIFICACAO.has(data.tipo)) return;
  const dataEvento = new Date(data.dataInicio + "T12:00:00");
  if (!(dataEvento > new Date())) return;

  // Usa o responsável escolhido no modal, senão o usuário da sessão
  const loginEfetivo = data.responsavelLogin || sessionLogin;

  // Busca dados do colaborador e do cliente em paralelo
  const [colaboradorRows, clienteRows, usuarioRows] = await Promise.all([
    sql`
      SELECT col.nome, col.telefone
      FROM colaboradores col
      JOIN usuarios u ON u.colaborador_id = col.id
      WHERE u.login = ${loginEfetivo} AND col.status = 'ativo'
      LIMIT 1
    `.catch(() => [] as Record<string, unknown>[]),
    data.clienteId
      ? sql`
          SELECT id::text, name, phone, menor_incapaz, responsavel_nome, responsavel_telefone
          FROM clients WHERE id = ${data.clienteId}::uuid LIMIT 1
        `.catch(() => [] as Record<string, unknown>[])
      : Promise.resolve([] as Record<string, unknown>[]),
    sql`
      SELECT id::text FROM usuarios WHERE login = ${loginEfetivo} LIMIT 1
    `.catch(() => [] as Record<string, unknown>[]),
  ]);

  const colaborador =
    colaboradorRows.length > 0 && colaboradorRows[0].telefone
      ? {
          nome: String(colaboradorRows[0].nome ?? sessionLogin),
          telefone: String(colaboradorRows[0].telefone),
        }
      : null;

  const clienteRow = clienteRows.length > 0 ? clienteRows[0] : null;
  const cliente =
    clienteRow && clienteRow.phone
      ? {
          id: String(clienteRow.id),
          nome: String(clienteRow.name),
          telefone: String(clienteRow.phone),
        }
      : null;
  // Responsável legal do cliente (menor/incapaz) — mensagens vão a ele.
  // Só redireciona quando o cliente é efetivamente menor/incapaz —
  // um contato de emergência cadastrado não deve desviar as mensagens
  // de um cliente adulto.
  const clienteResponsavel =
    clienteRow?.menor_incapaz &&
    clienteRow?.responsavel_nome &&
    clienteRow?.responsavel_telefone
      ? {
          nome: String(clienteRow.responsavel_nome),
          telefone: String(clienteRow.responsavel_telefone),
        }
      : null;

  // Detecta link de videochamada no campo localLink
  const link = data.localLink?.startsWith("http") ? data.localLink : null;

  // Agenda notificações WhatsApp (colaborador + cliente/responsável)
  await agendarNotificacoesCompromisso({
    compromissoId: id,
    titulo: data.titulo,
    tipo: data.tipo,
    dataEvento,
    hora: data.horaInicio,
    local: link ? null : data.localLink,
    link,
    colaborador,
    cliente,
    clienteResponsavel,
  }).catch((e) => {
    console.error("[agendarAvisosCompromisso] falha ao agendar:", e);
    return null;
  });

  // Cria entrada em controles → aparece em Minhas Tarefas do colaborador
  if (opts.criarTarefa && usuarioRows.length > 0) {
    const usuarioId = String(usuarioRows[0].id);
    const tipoLabel: Record<string, string> = {
      videochamada: "Videochamada",
      reuniao: "Reunião",
      fechamento: "Fechamento",
      consulta: "Consulta",
    };
    const descricao = `${tipoLabel[data.tipo] ?? data.tipo}: ${data.titulo}${
      cliente ? ` — ${cliente.nome}` : ""
    }`;

    // tipo_demanda é varchar(20) com vocabulário fixo (Judicial/
    // Extrajudicial/Consultiva, ver TIPOS_DEMANDA) — não cabe (e não faz
    // sentido) usar o título livre do compromisso ali. Botado sem querer
    // antes: TODA tarefa de agenda vinha derrubando esse INSERT inteiro em
    // silêncio ("value too long for type character varying(20)"), por isso
    // "Minhas Tarefas" nunca mostrava nada vindo da Agenda.
    await sql`
      INSERT INTO controles
        (tipo, data_evento, descricao, responsavel_id, cliente_id, prioridade)
      VALUES
        ('agenda',
         ${data.dataInicio}::date,
         ${descricao},
         ${usuarioId}::uuid,
         ${data.clienteId ?? null}::uuid,
         'normal')
    `.catch((e) => {
      console.error(
        "[agendarAvisosCompromisso] falha ao inserir controle/tarefa:",
        e
      );
      return null;
    });
  }
}

export async function criarCompromissoAction(
  data: CompromissoData
): Promise<{ id: string }> {
  const session = await getSession();
  if (!session || !hasPermission(session, "controles", "criar"))
    throw new Error("Não autenticado");

  const id = await criarCompromisso({ ...data, criadoPor: session.login });

  await agendarAvisosCompromisso(id, data, session.login, {
    criarTarefa: true,
  });

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/agenda");
  return { id };
}

// Compromissos são a agenda PESSOAL de cada colaborador (listarCompromissos*
// já filtra por criado_por) — só o dono do compromisso ou um Admin/Sócio
// pode editar/excluir. Sem isso, qualquer usuário com controles:editar
// (Advogado(a)/Estagiário(a) por padrão) conseguia alterar/apagar a agenda
// de qualquer colega só sabendo o UUID.
function podeGerenciarTodosCompromissos(categoria: string): boolean {
  return categoria === "Administrador(a)" || categoria === "Sócio(a)";
}

export async function atualizarCompromissoAction(
  id: string,
  data: CompromissoData
): Promise<void> {
  const session = await getSession();
  if (!session || !hasPermission(session, "controles", "editar"))
    throw new Error("Não autenticado");

  if (!podeGerenciarTodosCompromissos(session.categoria)) {
    const [row] = await sql`
      SELECT criado_por FROM compromissos WHERE id = ${id}::uuid
    `;
    if (!row || row.criado_por !== session.login) {
      throw new Error("Sem permissão para editar este compromisso.");
    }
  }

  await atualizarCompromisso(id, data);

  // Os lembretes já agendados carregam a data/hora/local antigos no texto da
  // mensagem. Remarcar sem baixá-los fazia o cliente receber o aviso da data
  // anterior; concluir o compromisso não impedia o disparo.
  await cancelarLembretesCompromisso(id, "compromisso_remarcado").catch(
    () => null
  );
  if (data.status !== "concluido") {
    await agendarAvisosCompromisso(id, data, session.login, {
      criarTarefa: false,
    });
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/agenda");
}

export async function deletarCompromissoAction(id: string): Promise<void> {
  const session = await getSession();
  if (!session || !hasPermission(session, "controles", "excluir"))
    throw new Error("Não autenticado");

  if (!podeGerenciarTodosCompromissos(session.categoria)) {
    const [row] = await sql`
      SELECT criado_por FROM compromissos WHERE id = ${id}::uuid
    `;
    if (!row || row.criado_por !== session.login) {
      throw new Error("Sem permissão para excluir este compromisso.");
    }
  }

  // `lembretes_agendados` não tem FK para `compromissos` — sem baixar os
  // pendentes, o cliente receberia lembrete de uma reunião já excluída.
  await cancelarLembretesCompromisso(id, "compromisso_excluido").catch(
    () => null
  );
  await deletarCompromisso(id);

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/agenda");
}

/**
 * Dar baixa rápida (só muda o status, sem reabrir o formulário completo) —
 * usado no banner de Pendências da ficha do cliente, que já tem tudo que
 * esse compromisso precisa só pra ser concluído, sem pedir titulo/data de
 * novo como `atualizarCompromissoAction` exige.
 */
export async function darBaixaCompromissoAction(
  id: string
): Promise<{ error?: string }> {
  const session = await getSession();
  if (!session || !hasPermission(session, "controles", "editar"))
    return { error: "Sem permissão." };

  if (!podeGerenciarTodosCompromissos(session.categoria)) {
    const [row] = await sql`
      SELECT criado_por FROM compromissos WHERE id = ${id}::uuid
    `;
    if (!row || row.criado_por !== session.login) {
      return { error: "Sem permissão para concluir este compromisso." };
    }
  }

  await sql`
    UPDATE compromissos
    SET status = 'concluido', atualizado_em = NOW()
    WHERE id = ${id}::uuid
  `;
  // Compromisso já concluído não deve mais lembrar ninguém de comparecer.
  await cancelarLembretesCompromisso(id, "compromisso_concluido").catch(
    () => null
  );

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/agenda");
  return {};
}
