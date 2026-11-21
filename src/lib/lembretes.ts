import sql from "./db";
import {
  INSS_MENSAGENS,
  HONORARIO_MENSAGENS,
  renderMensagem,
} from "@/config/mensagens";
import { getMensagensConfig } from "@/lib/mensagens-config-db";
import { getEscritorioConfig } from "@/lib/escritorio-db";

// Nome real do escritório, usado como fallback em {{escritorio}} quando o
// chamador não passa opts.escritorio (a maioria dos fluxos de perícia/INSS
// nunca passava isso, e o literal antigo "nosso escritório" só não quebrava
// porque nenhum template dizia "do {{escritorio}}" com artigo próprio na
// frente — depois que os templates passaram a dizer "do escritório
// {{escritorio}}" (2026-11-10), esse fallback virava "do escritório nosso
// escritório", visivelmente duplicado.
//
// Achado C4 da revisão final do branch inteiro: isto antes guardava o nome
// num `let` de módulo (_nomeEscritorioCache), cacheado pro processo inteiro
// — sem chave de conta nenhuma. Sob o loop de cron da Task 7 (que processa
// toda conta ativa no MESMO processo, em ordem fixa), a mensagem de uma
// conta B citava o nome do escritório da conta A (quem rodou primeiro no
// loop), de forma determinística, não uma corrida rara. Mesma classe de
// bug que o unstable_cache de getEscritorioConfig já corrigiu (Task 4) —
// só que como variável simples, não unstable_cache, aquela varredura não
// pegou esta. Fix: não cachear nada aqui — delega pra getEscritorioConfig()
// (escritorio-db.ts), que já é cacheada corretamente por conta
// (unstable_cache com contaId como argumento/chave).
export async function nomeEscritorioFallback(): Promise<string> {
  const config = await getEscritorioConfig();
  return config.nome?.trim() || "nosso escritório";
}

// ── Tipos ─────────────────────────────────────────────────────

export type TipoLembrete =
  | "inss_15d"
  | "inss_5d"
  | "inss_2d"
  | "inss_1d_manha"
  | "inss_1d_tarde"
  | "honorario_10d"
  | "honorario_5d"
  | "honorario_1d"
  | "honorario_vence_hoje"
  | "honorario_pago_confirmacao"
  | "compromisso_convite"
  | "compromisso_1d"
  | "compromisso_dia"
  | "conta_1d"
  | "conta_vence_hoje"
  | "dcb_30d"
  | "dcb_15d"
  | "dcb_5d"
  | "controle_fatal_imediato"
  | "controle_fatal_30d"
  | "controle_fatal_15d"
  | "controle_fatal_10d"
  | "controle_fatal_5d"
  | "controle_fatal_2d"
  | "pericia_judicial_30d"
  | "pericia_judicial_15d"
  | "pericia_judicial_10d"
  | "pericia_judicial_5d"
  | "pericia_judicial_2d";

// ── Helpers de data ───────────────────────────────────────────
//
// Estas funções rodam em serverless da Vercel, cujo runtime é sempre UTC —
// setHours()/getHours() operam no fuso do processo, não em Brasília. Antes,
// "8h" aqui virava 8h UTC = 5h da manhã no Brasil (o servidor "achava" que já
// era 8h quando na verdade eram 5h). Convertemos explicitamente para/de UTC
// usando o offset fixo -03:00 (Brasil não tem mais horário de verão desde
// 2019, então isso é seguro o ano todo).
const OFFSET_BRASILIA_HORAS = 3;

// Combina ano/mês/dia (em UTC, como dataEvento é sempre construída) com um
// horário de relógio de Brasília e devolve o instante absoluto (UTC) correto.
export function horaBrasiliaParaUTC(
  ano: number,
  mesIndex: number,
  dia: number,
  hora: number,
  minuto = 0
): Date {
  return new Date(
    Date.UTC(ano, mesIndex, dia, hora + OFFSET_BRASILIA_HORAS, minuto, 0)
  );
}

export function diasAntes(
  dataEvento: Date,
  dias: number,
  hora: number,
  minuto = 0
): Date {
  const d = new Date(dataEvento);
  d.setUTCDate(d.getUTCDate() - dias);
  return horaBrasiliaParaUTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    hora,
    minuto
  );
}

// Hora de Brasília "agora" como um Date cujos getFullYear/getMonth/getDate/
// getHours já refletem o relógio de Brasília — não dá pra usar os getters
// UTC direto porque o runtime serverless roda em UTC. Mesmo truque já usado
// em /api/cron/lembretes.
export function agoraBrasilia(): Date {
  return new Date(
    new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" })
  );
}

// "15, 10, 5 e 2 dias" — usado pra avisar o responsável do processo, logo no
// primeiro aviso de uma perícia/avaliação JUDICIAL, quantos avisos
// automáticos ainda vêm pela frente. Pedido do Orlando (2026-11-17): sem
// isso, quem recebe só o aviso de "faltam 30 dias" não sabe que o sistema já
// vai avisar de novo em 15/10/5/2 dias e acaba mandando áudio perguntando/
// pedindo pra configurar um lembrete que já existe.
export function formatarProximosAvisos(dias: number[]): string {
  if (dias.length === 0) return "";
  if (dias.length === 1) return `${dias[0]} dias`;
  return `${dias.slice(0, -1).join(", ")} e ${dias[dias.length - 1]} dias`;
}

const HORA_COMERCIAL_INICIO = 8;
const HORA_COMERCIAL_FIM = 20;

export function dentroHorarioComercial(): boolean {
  const h = agoraBrasilia().getHours();
  return h >= HORA_COMERCIAL_INICIO && h < HORA_COMERCIAL_FIM;
}

// Próximas 8h de Brasília — hoje se ainda não passou das 8h, senão amanhã.
// Usado pra nunca mandar uma notificação "imediata" de verdade fora do
// horário comercial (madrugada/noite): quem recebe pode estar dormindo e
// uma mensagem àquela hora passa impressão de urgência que não existe.
export function proximoHorarioComercial(): Date {
  const br = agoraBrasilia();
  const alvoHoje = horaBrasiliaParaUTC(
    br.getFullYear(),
    br.getMonth(),
    br.getDate(),
    HORA_COMERCIAL_INICIO
  );
  if (br.getHours() < HORA_COMERCIAL_INICIO) return alvoHoje;
  return new Date(alvoHoje.getTime() + 24 * 60 * 60 * 1000);
}

function mesmoDia(dataEvento: Date, hora: number, minuto = 0): Date {
  return horaBrasiliaParaUTC(
    dataEvento.getUTCFullYear(),
    dataEvento.getUTCMonth(),
    dataEvento.getUTCDate(),
    hora,
    minuto
  );
}

// Momento real do compromisso (data + horário marcado) menos N horas — usado
// pro lembrete de "poucas horas antes", que funciona mesmo quando o
// compromisso é criado no mesmo dia (os lembretes de véspera/dia fixos em
// 8h/7h já teriam passado e nenhum aviso seria agendado).
function horasAntesDoEvento(
  dataEvento: Date,
  horaStr: string | null,
  horasAntes: number
): Date | null {
  if (!horaStr || !/^\d{1,2}:\d{2}$/.test(horaStr)) return null;
  const [h, m] = horaStr.split(":").map(Number);
  const momento = horaBrasiliaParaUTC(
    dataEvento.getUTCFullYear(),
    dataEvento.getUTCMonth(),
    dataEvento.getUTCDate(),
    h,
    m
  );
  return new Date(momento.getTime() - horasAntes * 3_600_000);
}

// ── Formatadores ──────────────────────────────────────────────

function primeiroNome(nome: string): string {
  return nome.split(" ")[0];
}

// "Sr./Sra." na frente do primeiro nome conforme o campo `genero` do
// cadastro do cliente (GENEROS em new-client-form.tsx). Sem gênero
// cadastrado, ou "Não binário" (não há tratamento formal padrão pra esse
// caso), devolve só o primeiro nome — nunca chuta.
function tratamentoNome(nome: string, genero: string | null): string {
  const primeiro = primeiroNome(nome);
  const g = (genero ?? "").trim().toLowerCase();
  if (g === "masculino" || g === "homem trans") return `Sr. ${primeiro}`;
  if (g === "feminino" || g === "mulher trans") return `Sra. ${primeiro}`;
  return primeiro;
}

// Busca só pra decidir o tratamento (Sr./Sra.) — quem chama já tem
// clienteId em mãos em todos os 4 fluxos que usam isso, então não precisa
// propagar `genero` por toda a cadeia de chamadas; concentra aqui.
async function generoDoCliente(clienteId: string): Promise<string | null> {
  const rows =
    await sql`SELECT genero FROM clients WHERE id = ${clienteId}::uuid`;
  return (rows[0]?.genero as string | null | undefined) ?? null;
}

function formatarData(data: Date): string {
  return data.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatarDiaSemana(data: Date): string {
  const dias = [
    "domingo",
    "segunda-feira",
    "terça-feira",
    "quarta-feira",
    "quinta-feira",
    "sexta-feira",
    "sábado",
  ];
  return dias[data.getDay()];
}

function formatarMoeda(valor: number): string {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

// ── Templates de mensagem humanizados ────────────────────────

export function mensagemInss(opts: {
  tipo: "inss_15d" | "inss_5d" | "inss_2d" | "inss_1d_manha" | "inss_1d_tarde";
  nomeDestinatario: string;
  tipoServico: string;
  dataEvento: Date;
  hora: string;
  local: string;
  protocolo?: string;
  escritorio?: string;
}): string {
  const nome = primeiroNome(opts.nomeDestinatario);
  const data = formatarData(opts.dataEvento);
  const diaSemana = formatarDiaSemana(opts.dataEvento);
  const servico = opts.tipoServico || "atendimento no INSS";
  const escritorio = opts.escritorio || "nosso escritório";

  const mapas: Record<string, string> = {
    inss_15d: INSS_MENSAGENS.lembrete1(
      nome,
      escritorio,
      servico,
      diaSemana,
      data,
      opts.hora,
      opts.local
    ),
    inss_5d: INSS_MENSAGENS.lembrete2(
      nome,
      escritorio,
      servico,
      diaSemana,
      data,
      opts.hora,
      opts.local
    ),
    inss_2d: INSS_MENSAGENS.lembrete3(
      nome,
      escritorio,
      servico,
      diaSemana,
      data,
      opts.hora,
      opts.local
    ),
    inss_1d_manha: INSS_MENSAGENS.vespera_manha(
      nome,
      escritorio,
      servico,
      diaSemana,
      data,
      opts.hora,
      opts.local
    ),
    inss_1d_tarde: INSS_MENSAGENS.vespera_tarde(
      nome,
      escritorio,
      servico,
      diaSemana,
      data,
      opts.hora,
      opts.local
    ),
  };

  return mapas[opts.tipo] ?? "";
}

export function mensagemHonorario(opts: {
  tipo:
    | "honorario_10d"
    | "honorario_5d"
    | "honorario_1d"
    | "honorario_vence_hoje";
  nomeDestinatario: string;
  valor: number;
  dataVencimento: Date;
  descricao?: string;
  escritorio?: string;
}): string {
  const nome = primeiroNome(opts.nomeDestinatario);
  const data = formatarData(opts.dataVencimento);
  const valor = formatarMoeda(opts.valor);
  const escritorio = opts.escritorio || "nosso escritório";

  const mapas: Record<string, string> = {
    honorario_10d: HONORARIO_MENSAGENS.lembrete1(nome, escritorio, valor, data),
    honorario_5d: HONORARIO_MENSAGENS.lembrete2(nome, escritorio, valor, data),
    honorario_1d: HONORARIO_MENSAGENS.lembrete3(nome, escritorio, valor, data),
    honorario_vence_hoje: HONORARIO_MENSAGENS.vence_hoje(
      nome,
      escritorio,
      valor,
      data
    ),
  };

  return mapas[opts.tipo] ?? "";
}

export function mensagemPagamentoConfirmado(opts: {
  nomeDestinatario: string;
  valorPago: number;
  dataPagamento: Date;
  saldoRestante: number;
  escritorio?: string;
}): string {
  const nome = primeiroNome(opts.nomeDestinatario);
  const valorPago = formatarMoeda(opts.valorPago);
  const data = formatarData(opts.dataPagamento);

  if (opts.saldoRestante <= 0) {
    return HONORARIO_MENSAGENS.pagamento_quitado(nome, valorPago, data);
  }

  const saldo = formatarMoeda(opts.saldoRestante);
  return HONORARIO_MENSAGENS.pagamento_parcial(nome, valorPago, data, saldo);
}

// ── Agendamento de lembretes INSS ─────────────────────────────

export async function agendarLembretesInss(opts: {
  compromissoId: string;
  clienteId: string;
  clienteNome: string;
  telefoneCliente: string | null;
  telefoneResponsavel: string | null; // colaborador/staff responsável
  nomeResponsavel: string | null;
  // Responsável legal do cliente (menor/incapaz) — substitui contato do cliente
  guardian?: { nome: string; telefone: string } | null;
  dataEvento: Date;
  horaEvento: string;
  tipoServico: string;
  local: string;
  protocolo?: string;
  escritorio?: string;
}): Promise<void> {
  const cfg = await getMensagensConfig();
  const generoCliente = await generoDoCliente(opts.clienteId);
  const escritorio = opts.escritorio || (await nomeEscritorioFallback());

  const destinos: Array<{
    tipo: string;
    telefone: string;
    nome: string;
    prefixo: string;
  }> = [];

  if (opts.guardian?.telefone) {
    // Guardião legal: notifica o responsável legal em vez do cliente (menor)
    destinos.push({
      tipo: "responsavel",
      telefone: opts.guardian.telefone,
      nome: opts.guardian.nome,
      prefixo: `*Agendamento de: ${opts.clienteNome}*\n\n`,
    });
  } else if (opts.telefoneCliente) {
    destinos.push({
      tipo: "cliente",
      telefone: opts.telefoneCliente,
      nome: opts.clienteNome,
      prefixo: "",
    });
  }
  // Staff responsável sempre notificado (independente do guardião) — precisa
  // do prefixo com o nome do cliente igual ao guardião recebe, senão o
  // colaborador (que cuida de vários casos) recebe "amanhã é o grande dia!"
  // sem nenhuma pista de qual cliente é.
  if (opts.telefoneResponsavel && opts.nomeResponsavel) {
    destinos.push({
      tipo: "responsavel",
      telefone: opts.telefoneResponsavel,
      nome: opts.nomeResponsavel,
      prefixo: `*Agendamento de: ${opts.clienteNome}*\n\n`,
    });
  }

  const tiposLembrete: Array<{
    tipo:
      | "inss_15d"
      | "inss_5d"
      | "inss_2d"
      | "inss_1d_manha"
      | "inss_1d_tarde";
    template: string;
    enviarEm: Date;
  }> = [
    {
      tipo: "inss_15d",
      template: cfg.inss_lembrete1,
      enviarEm: diasAntes(opts.dataEvento, cfg.inss_lembrete1_dias, 8),
    },
    {
      tipo: "inss_5d",
      template: cfg.inss_lembrete2,
      enviarEm: diasAntes(opts.dataEvento, cfg.inss_lembrete2_dias, 8),
    },
    {
      tipo: "inss_2d",
      template: cfg.inss_lembrete3,
      enviarEm: diasAntes(opts.dataEvento, cfg.inss_lembrete3_dias, 8),
    },
    {
      tipo: "inss_1d_manha",
      template: cfg.inss_vespera_manha,
      enviarEm: diasAntes(opts.dataEvento, 1, cfg.inss_vespera_manha_hora),
    },
    {
      tipo: "inss_1d_tarde",
      template: cfg.inss_vespera_tarde,
      enviarEm: diasAntes(opts.dataEvento, 1, cfg.inss_vespera_tarde_hora),
    },
  ];

  for (const dest of destinos) {
    for (const lembrete of tiposLembrete) {
      if (lembrete.enviarEm <= new Date()) continue;

      const vars = {
        nome:
          dest.tipo === "cliente"
            ? tratamentoNome(dest.nome, generoCliente)
            : primeiroNome(dest.nome),
        atendente: cfg.atendente_nome,
        escritorio,
        servico: opts.tipoServico || "atendimento no INSS",
        diaSemana: formatarDiaSemana(opts.dataEvento),
        data: formatarData(opts.dataEvento),
        hora: opts.horaEvento,
        local: opts.local,
      };

      const mensagem = dest.prefixo + renderMensagem(lembrete.template, vars);

      await sql`
        INSERT INTO lembretes_agendados
          (tipo, referencia_tipo, referencia_id, cliente_id, cliente_nome,
           destinatario_tipo, destinatario_telefone, destinatario_nome,
           mensagem, enviar_em)
        VALUES
          (${lembrete.tipo}, 'compromisso', ${opts.compromissoId}::uuid,
           ${opts.clienteId}::uuid, ${opts.clienteNome},
           ${dest.tipo}, ${dest.telefone}, ${dest.nome},
           ${mensagem}, ${lembrete.enviarEm.toISOString()})
      `;
    }
  }
}

// ── Agendamento de lembretes de perícia/avaliação JUDICIAL ────
//
// Diferente de agendarLembretesInss (agendamento administrativo do INSS,
// cadência curta 15/5/2/véspera porque é marcado pelo próprio INSS com
// pouca antecedência): uma perícia JUDICIAL nasce de um despacho dentro de
// um processo, então usa a mesma cadência padrão de prazo processual já
// pedida pelo Orlando pra controle_fatal (30/15/10/5/2 dias, ver
// agendarLembretesResponsavelControleFatal) — e o texto nunca menciona
// "INSS"/"APS", só o processo e o perito, pra não confundir um
// agendamento administrativo com um judicial (bug real encontrado em
// teste: 2026-11-12, perícia judicial saiu rotulada "AVALIAÇÃO SOCIAL
// BPC/LOAS" e com local "APS vinculado ao processo X" — mistura dos dois
// mundos). Notifica cliente/responsável legal (quem precisa comparecer) E
// o responsável do processo no escritório, igual ao fluxo do INSS.
export async function agendarLembretesPericiaJudicial(opts: {
  compromissoId: string;
  clienteId: string;
  clienteNome: string;
  telefoneCliente: string | null;
  telefoneResponsavel: string | null;
  nomeResponsavel: string | null;
  guardian?: { nome: string; telefone: string } | null;
  dataEvento: Date;
  horaEvento: string;
  tipoServico: string;
  local: string;
  perito?: string | null;
  processoNumero?: string | null;
  escritorio?: string;
}): Promise<void> {
  const generoCliente = await generoDoCliente(opts.clienteId);
  const escritorio = opts.escritorio || (await nomeEscritorioFallback());

  const destinos: Array<{
    tipo: string;
    telefone: string;
    nome: string;
    prefixo: string;
  }> = [];

  if (opts.guardian?.telefone) {
    destinos.push({
      tipo: "responsavel",
      telefone: opts.guardian.telefone,
      nome: opts.guardian.nome,
      prefixo: `*Agendamento de: ${opts.clienteNome}*\n\n`,
    });
  } else if (opts.telefoneCliente) {
    destinos.push({
      tipo: "cliente",
      telefone: opts.telefoneCliente,
      nome: opts.clienteNome,
      prefixo: "",
    });
  }
  if (opts.telefoneResponsavel && opts.nomeResponsavel) {
    destinos.push({
      tipo: "responsavel",
      telefone: opts.telefoneResponsavel,
      nome: opts.nomeResponsavel,
      prefixo: `*Agendamento de: ${opts.clienteNome}*\n\n`,
    });
  }

  const avisos: Array<{ tipo: TipoLembrete; dias: number }> = [
    { tipo: "pericia_judicial_30d", dias: 30 },
    { tipo: "pericia_judicial_15d", dias: 15 },
    { tipo: "pericia_judicial_10d", dias: 10 },
    { tipo: "pericia_judicial_5d", dias: 5 },
    { tipo: "pericia_judicial_2d", dias: 2 },
  ];

  const linhaProcesso = opts.processoNumero
    ? `\n⚖️ Processo: ${opts.processoNumero}`
    : "";
  const linhaPerito = opts.perito ? `\n👤 Perito(a): ${opts.perito}` : "";

  for (const dest of destinos) {
    for (const aviso of avisos) {
      const enviarEm = diasAntes(opts.dataEvento, aviso.dias, 8);
      if (enviarEm <= new Date()) continue;

      const nome =
        dest.tipo === "cliente"
          ? tratamentoNome(dest.nome, generoCliente)
          : primeiroNome(dest.nome);
      const diaSemana = formatarDiaSemana(opts.dataEvento);
      const data = formatarData(opts.dataEvento);

      const proximosAvisos = avisos
        .filter((a) => a.dias < aviso.dias)
        .filter((a) => diasAntes(opts.dataEvento, a.dias, 8) > new Date())
        .map((a) => a.dias);
      const linhaProximos =
        dest.tipo === "responsavel" && proximosAvisos.length > 0
          ? `\n\nVocê também vai receber avisos automáticos com ${formatarProximosAvisos(proximosAvisos)} de antecedência.`
          : "";

      const mensagem =
        `${dest.prefixo}{{saudacao}}, ${nome}! Passando do escritório ${escritorio} pra lembrar: ` +
        `*${opts.tipoServico}* está marcada para ${diaSemana}, dia ${data} às ${opts.horaEvento}` +
        `${opts.local ? `, em ${opts.local}` : ""}.${linhaProcesso}${linhaPerito}\n\n` +
        `Faltam ${aviso.dias} dia${aviso.dias > 1 ? "s" : ""}. Qualquer dúvida, é só chamar.${linhaProximos}`;

      await sql`
        INSERT INTO lembretes_agendados
          (tipo, referencia_tipo, referencia_id, cliente_id, cliente_nome,
           destinatario_tipo, destinatario_telefone, destinatario_nome,
           mensagem, enviar_em)
        VALUES
          (${aviso.tipo}, 'compromisso', ${opts.compromissoId}::uuid,
           ${opts.clienteId}::uuid, ${opts.clienteNome},
           ${dest.tipo}, ${dest.telefone}, ${dest.nome},
           ${mensagem}, ${enviarEm.toISOString()})
      `;
    }
  }
}

// ── Agendamento de lembretes de honorário ─────────────────────

export async function agendarLembretesHonorario(opts: {
  lancamentoId: string;
  clienteId: string;
  clienteNome: string;
  telefone: string | null;
  // Quando o cliente é menor/incapaz, mensagens vão ao responsável legal
  responsavel?: { nome: string; telefone: string } | null;
  valor: number;
  dataVencimento: Date;
  descricao?: string;
  escritorio?: string;
}): Promise<void> {
  // Determina o destinatário efetivo: responsável legal tem prioridade sobre o cliente
  const destTelefone = opts.responsavel?.telefone ?? opts.telefone;
  const destNome = opts.responsavel?.nome ?? opts.clienteNome;
  const destTipo = opts.responsavel ? "responsavel" : "cliente";

  if (!destTelefone) return;

  const cfg = await getMensagensConfig();
  const generoCliente =
    destTipo === "cliente" ? await generoDoCliente(opts.clienteId) : null;
  const nomeFormatado =
    destTipo === "cliente"
      ? tratamentoNome(destNome, generoCliente)
      : primeiroNome(destNome);

  const tiposLembrete: Array<{
    tipo:
      | "honorario_10d"
      | "honorario_5d"
      | "honorario_1d"
      | "honorario_vence_hoje";
    template: string;
    enviarEm: Date;
  }> = [
    {
      tipo: "honorario_10d",
      template: cfg.honorario_lembrete1,
      enviarEm: diasAntes(opts.dataVencimento, cfg.honorario_lembrete1_dias, 8),
    },
    {
      tipo: "honorario_5d",
      template: cfg.honorario_lembrete2,
      enviarEm: diasAntes(opts.dataVencimento, cfg.honorario_lembrete2_dias, 8),
    },
    {
      tipo: "honorario_1d",
      template: cfg.honorario_lembrete3,
      enviarEm: diasAntes(opts.dataVencimento, cfg.honorario_lembrete3_dias, 8),
    },
    {
      tipo: "honorario_vence_hoje",
      template: cfg.honorario_vence_hoje,
      enviarEm: mesmoDia(
        opts.dataVencimento,
        cfg.honorario_vencimento_hoje_hora
      ),
    },
  ];

  const escritorio = opts.escritorio || (await nomeEscritorioFallback());
  const valor = formatarMoeda(opts.valor);
  // Quando responsável: prefixo identifica de quem é o honorário
  const prefixo = opts.responsavel
    ? `*Honorário referente a: ${opts.clienteNome}*\n\n`
    : "";

  let algumAgendado = false;

  for (const lembrete of tiposLembrete) {
    if (lembrete.enviarEm <= new Date()) continue;
    algumAgendado = true;

    const mensagem =
      prefixo +
      renderMensagem(lembrete.template, {
        nome: nomeFormatado,
        atendente: cfg.atendente_nome,
        escritorio,
        valor,
        data: formatarData(opts.dataVencimento),
      });

    await sql`
      INSERT INTO lembretes_agendados
        (tipo, referencia_tipo, referencia_id, cliente_id, cliente_nome,
         destinatario_tipo, destinatario_telefone, destinatario_nome,
         mensagem, enviar_em)
      VALUES
        (${lembrete.tipo}, 'lancamento', ${opts.lancamentoId}::uuid,
         ${opts.clienteId}::uuid, ${opts.clienteNome},
         ${destTipo}, ${destTelefone}, ${destNome},
         ${mensagem}, ${lembrete.enviarEm.toISOString()})
    `;
  }

  // Lançamento criado (ou editado) com vencimento já hoje/passado: todos os
  // horários calculados (10d/5d/1d/vence-hoje antes) já ficaram no passado e
  // nenhum lembrete seria agendado — sem isso, o cliente nunca recebe
  // cobrança nenhuma. Agenda um aviso imediato em vez de deixar passar em branco.
  if (!algumAgendado) {
    const mensagem =
      prefixo +
      renderMensagem(cfg.honorario_vence_hoje, {
        nome: nomeFormatado,
        atendente: cfg.atendente_nome,
        escritorio,
        valor,
        data: formatarData(opts.dataVencimento),
      });

    await sql`
      INSERT INTO lembretes_agendados
        (tipo, referencia_tipo, referencia_id, cliente_id, cliente_nome,
         destinatario_tipo, destinatario_telefone, destinatario_nome,
         mensagem, enviar_em)
      VALUES
        ('honorario_vence_hoje', 'lancamento', ${opts.lancamentoId}::uuid,
         ${opts.clienteId}::uuid, ${opts.clienteNome},
         ${destTipo}, ${destTelefone}, ${destNome},
         ${mensagem}, ${new Date().toISOString()})
    `;
  }
}

// ── Videochamada — convite imediato + lembretes ───────────────────────────────

export async function agendarVideochamadaWhatsApp(opts: {
  compromissoId: string;
  clienteId: string;
  clienteNome: string;
  telefone: string | null;
  dataEvento: Date;
  horaEvento: string;
  link?: string;
  tipoReuniao?: "meet" | "whatsapp";
  escritorio?: string;
  responsavel?: { telefone: string; nome: string }; // colaborador/staff
  // Responsável legal do cliente (menor/incapaz) — substitui contato do cliente
  clienteResponsavel?: { nome: string; telefone: string } | null;
}): Promise<void> {
  const cfg = await getMensagensConfig();
  const isMeet = (opts.tipoReuniao ?? "meet") === "meet";
  const escritorio = opts.escritorio || (await nomeEscritorioFallback());

  const agora = new Date();

  const lembretes: Array<{ tipo: string; template: string; enviarEm: Date }> = [
    {
      tipo: isMeet ? "videochamada_convite" : "wpp_call_convite",
      template: isMeet ? cfg.videochamada_convite : cfg.wpp_call_convite,
      enviarEm: new Date(agora.getTime() + 60_000),
    },
    {
      tipo: isMeet ? "videochamada_vespera" : "wpp_call_vespera",
      template: isMeet ? cfg.videochamada_vespera : cfg.wpp_call_vespera,
      enviarEm: diasAntes(opts.dataEvento, 1, cfg.videochamada_vespera_hora),
    },
    {
      tipo: isMeet ? "videochamada_dia" : "wpp_call_dia",
      template: isMeet ? cfg.videochamada_dia : cfg.wpp_call_dia,
      enviarEm: mesmoDia(opts.dataEvento, cfg.videochamada_dia_hora),
    },
  ];

  // Notifica o cliente — ou o responsável legal quando cliente é menor/incapaz
  const destClienteTelefone =
    opts.clienteResponsavel?.telefone ?? opts.telefone;
  const destClienteNome = opts.clienteResponsavel?.nome ?? opts.clienteNome;
  const destClienteTipo = opts.clienteResponsavel ? "responsavel" : "cliente";
  const prefixoCliente = opts.clienteResponsavel
    ? `*Reunião de: ${opts.clienteNome}*\n\n`
    : "";

  if (destClienteTelefone) {
    const generoCliente =
      destClienteTipo === "cliente"
        ? await generoDoCliente(opts.clienteId)
        : null;
    const varsCliente = {
      nome:
        destClienteTipo === "cliente"
          ? tratamentoNome(destClienteNome, generoCliente)
          : primeiroNome(destClienteNome),
      atendente: cfg.atendente_nome,
      escritorio,
      diaSemana: formatarDiaSemana(opts.dataEvento),
      data: formatarData(opts.dataEvento),
      hora: opts.horaEvento,
      link: opts.link ?? "",
    };

    for (const lembrete of lembretes) {
      if (lembrete.enviarEm <= agora) continue;
      const mensagem =
        prefixoCliente + renderMensagem(lembrete.template, varsCliente);
      await sql`
        INSERT INTO lembretes_agendados
          (tipo, referencia_tipo, referencia_id, cliente_id, cliente_nome,
           destinatario_tipo, destinatario_telefone, destinatario_nome,
           mensagem, enviar_em)
        VALUES
          (${lembrete.tipo}, 'compromisso', ${opts.compromissoId}::uuid,
           ${opts.clienteId}::uuid, ${opts.clienteNome},
           ${destClienteTipo}, ${destClienteTelefone}, ${destClienteNome},
           ${mensagem}, ${lembrete.enviarEm.toISOString()})
      `;
    }
  }

  // Notifica o responsável (colaborador) com lembretes D-1 e no dia
  if (opts.responsavel?.telefone) {
    const diaSemana = formatarDiaSemana(opts.dataEvento);
    const data = formatarData(opts.dataEvento);
    const tipoLabel = isMeet ? "Videochamada" : "Ligação WhatsApp";
    const linkStr = opts.link ? `\n🔗 ${opts.link}` : "";

    const lembretesResp: Array<{
      tipo: string;
      enviarEm: Date;
      mensagem: string;
    }> = [
      {
        tipo: "compromisso_1d",
        enviarEm: diasAntes(opts.dataEvento, 1, 8),
        mensagem:
          `📅 *Lembrete para amanhã!*\n\n` +
          `*${tipoLabel} com ${opts.clienteNome}*\n` +
          `🗓️ ${diaSemana}, ${data} às ${opts.horaEvento}${linkStr}\n\n` +
          `_Acesse a Agenda no LiderAdv para mais detalhes._`,
      },
      {
        tipo: "compromisso_dia",
        enviarEm: mesmoDia(opts.dataEvento, 7),
        mensagem:
          `⏰ *${tipoLabel} hoje!*\n\n` +
          `*Com ${opts.clienteNome}*\n` +
          `🗓️ ${diaSemana}, ${data} às ${opts.horaEvento}${linkStr}\n\n` +
          `_Boa reunião! 💼_`,
      },
    ];

    for (const lembrete of lembretesResp) {
      if (lembrete.enviarEm <= agora) continue;
      await sql`
        INSERT INTO lembretes_agendados
          (tipo, referencia_tipo, referencia_id, cliente_id, cliente_nome,
           destinatario_tipo, destinatario_telefone, destinatario_nome,
           mensagem, enviar_em)
        VALUES
          (${lembrete.tipo}, 'compromisso', ${opts.compromissoId}::uuid,
           ${opts.clienteId}::uuid, ${opts.clienteNome},
           'responsavel', ${opts.responsavel.telefone}, ${opts.responsavel.nome},
           ${lembrete.mensagem}, ${lembrete.enviarEm.toISOString()})
      `;
    }
  }
}

export async function cancelarLembretesLancamento(
  lancamentoId: string
): Promise<void> {
  await sql`
    UPDATE lembretes_agendados
    SET enviado = TRUE, enviado_em = NOW(), erro = 'cancelado_pagamento'
    WHERE referencia_tipo = 'lancamento'
      AND referencia_id = ${lancamentoId}::uuid
      AND NOT enviado
      AND tipo LIKE 'honorario_%'
      AND tipo != 'honorario_pago_confirmacao'
  `;
}

/**
 * Baixa os lembretes pendentes de um compromisso (avisos ao colaborador/
 * cliente e lembretes de agendamento INSS, que também usam referencia_tipo
 * 'compromisso'). Sem isso, remarcar um compromisso mandava o aviso com a
 * data/hora antigas, e excluí-lo não impedia o disparo do lembrete.
 */
export async function cancelarLembretesCompromisso(
  compromissoId: string,
  motivo: string
): Promise<void> {
  await sql`
    UPDATE lembretes_agendados
    SET enviado = TRUE, enviado_em = NOW(), erro = ${motivo}
    WHERE referencia_tipo = 'compromisso'
      AND referencia_id = ${compromissoId}::uuid
      AND NOT enviado
  `;
}

// ── Lembretes de compromisso para colaborador (criado via PrevBot) ────────────

export async function agendarLembretesCompromissoPrevBot(opts: {
  compromissoId: string;
  titulo: string;
  dataEvento: Date;
  hora: string | null;
  local: string | null;
  colaboradorTelefone: string;
  colaboradorNome: string;
  // Nome da pessoa/cliente envolvida, quando a IA identificou uma — sem
  // isso o lembrete só mostrava o título, e quando o título ficava genérico
  // (ex.: "Avaliação") o colaborador não tinha como saber de quem era.
  clienteNome?: string | null;
}): Promise<void> {
  const diaSemana = formatarDiaSemana(opts.dataEvento);
  const data = formatarData(opts.dataEvento);
  const horaStr = opts.hora ? ` às ${opts.hora}` : "";
  const localStr = opts.local ? `\n📍 ${opts.local}` : "";
  const clienteStr = opts.clienteNome ? `\n👤 ${opts.clienteNome}` : "";

  const lembretes: Array<{ tipo: string; enviarEm: Date; mensagem: string }> = [
    {
      tipo: "compromisso_1d",
      enviarEm: diasAntes(opts.dataEvento, 1, 8),
      mensagem:
        `📅 *Lembrete para amanhã!*\n\n` +
        `*${opts.titulo}*${clienteStr}\n` +
        `🗓️ ${diaSemana}, ${data}${horaStr}${localStr}\n\n` +
        `_Acesse a Agenda no LiderAdv para mais detalhes._`,
    },
    {
      tipo: "compromisso_dia",
      enviarEm: mesmoDia(opts.dataEvento, 7),
      mensagem:
        `⏰ *Compromisso hoje!*\n\n` +
        `*${opts.titulo}*${clienteStr}\n` +
        `🗓️ ${diaSemana}, ${data}${horaStr}${localStr}\n\n` +
        `_Boa sorte! 💼_`,
    },
  ];

  // Aviso poucas horas antes do horário real — cobre o caso comum de
  // compromisso marcado e avisado no mesmo dia (ex.: reunião das 15h
  // combinada às 9h da manhã), quando véspera/dia-fixo já passaram.
  const avisoHoras = horasAntesDoEvento(opts.dataEvento, opts.hora, 2);
  if (avisoHoras) {
    lembretes.push({
      tipo: "compromisso_2h",
      enviarEm: avisoHoras,
      mensagem:
        `⏰ *Está chegando a hora!*\n\n` +
        `*${opts.titulo}*${clienteStr}\n` +
        `🗓️ ${diaSemana}, ${data}${horaStr}${localStr}\n\n` +
        `_Faltam cerca de 2h._`,
    });
  }

  const agora = new Date();
  for (const lembrete of lembretes) {
    if (lembrete.enviarEm <= agora) continue;
    await sql`
      INSERT INTO lembretes_agendados
        (tipo, referencia_tipo, referencia_id, cliente_id, cliente_nome,
         destinatario_tipo, destinatario_telefone, destinatario_nome,
         mensagem, enviar_em)
      VALUES
        (${lembrete.tipo}, 'compromisso', ${opts.compromissoId}::uuid,
         NULL, ${opts.colaboradorNome},
         'colaborador', ${opts.colaboradorTelefone}, ${opts.colaboradorNome},
         ${lembrete.mensagem}, ${lembrete.enviarEm.toISOString()})
    `;
  }
}

// ── Notificações automáticas para compromissos criados no sistema ──────────────

const TIPO_LABEL_COMP: Record<string, string> = {
  videochamada: "Videochamada",
  reuniao: "Reunião",
  fechamento: "Fechamento de Contrato",
  consulta: "Consulta",
  outro: "Compromisso",
};
const TIPO_ICON_COMP: Record<string, string> = {
  videochamada: "📹",
  reuniao: "🤝",
  fechamento: "✍️",
  consulta: "👥",
  outro: "📅",
};
// Gênero gramatical do label — "Videochamada"/"Reunião"/"Consulta" são
// femininas ("a Consulta", "uma Consulta"); sem isso, o texto saía sempre
// no masculino ("confirmar o Consulta", "há um Consulta"), erro de
// concordância que pega justamente os tipos mais usados no dia a dia.
const TIPO_GENERO_COMP: Record<string, "m" | "f"> = {
  videochamada: "f",
  reuniao: "f",
  fechamento: "m",
  consulta: "f",
  outro: "m",
};
function artigos(tipo: string): { o: string; um: string } {
  const genero = TIPO_GENERO_COMP[tipo] ?? "m";
  return genero === "f" ? { o: "a", um: "uma" } : { o: "o", um: "um" };
}

export async function agendarNotificacoesCompromisso(opts: {
  compromissoId: string;
  titulo: string;
  tipo: string;
  dataEvento: Date;
  hora: string | null;
  local: string | null;
  link: string | null;
  colaborador: { telefone: string; nome: string } | null;
  cliente: { id: string; telefone: string; nome: string } | null;
  // Quando o cliente é menor/incapaz, mensagens vão ao responsável legal
  clienteResponsavel?: { nome: string; telefone: string } | null;
}): Promise<void> {
  const agora = new Date();
  const diaSemana = formatarDiaSemana(opts.dataEvento);
  const data = formatarData(opts.dataEvento);
  const horaStr = opts.hora ? ` às ${opts.hora}` : "";
  const localStr = opts.local ? `\n📍 ${opts.local}` : "";
  const linkStr = opts.link ? `\n🔗 ${opts.link}` : "";
  const label = TIPO_LABEL_COMP[opts.tipo] ?? "Compromisso";
  const icon = TIPO_ICON_COMP[opts.tipo] ?? "📅";
  const art = artigos(opts.tipo);

  // Helper para inserir lembrete com ou sem clienteId
  const inserirLembrete = async (row: {
    tipo: string;
    enviarEm: Date;
    mensagem: string;
    destinatarioTipo: string;
    destinatarioTelefone: string;
    destinatarioNome: string;
    clienteId: string | null;
    clienteNome: string;
  }) => {
    if (row.enviarEm <= agora) return;
    if (row.clienteId) {
      await sql`
        INSERT INTO lembretes_agendados
          (tipo, referencia_tipo, referencia_id, cliente_id, cliente_nome,
           destinatario_tipo, destinatario_telefone, destinatario_nome,
           mensagem, enviar_em)
        VALUES
          (${row.tipo}, 'compromisso', ${opts.compromissoId}::uuid,
           ${row.clienteId}::uuid, ${row.clienteNome},
           ${row.destinatarioTipo}, ${row.destinatarioTelefone}, ${row.destinatarioNome},
           ${row.mensagem}, ${row.enviarEm.toISOString()})
      `.catch((e) => {
        console.error("[lembretes] falha ao inserir lembrete agendado:", e);
        return null;
      });
    } else {
      await sql`
        INSERT INTO lembretes_agendados
          (tipo, referencia_tipo, referencia_id, cliente_id, cliente_nome,
           destinatario_tipo, destinatario_telefone, destinatario_nome,
           mensagem, enviar_em)
        VALUES
          (${row.tipo}, 'compromisso', ${opts.compromissoId}::uuid,
           NULL, ${row.clienteNome},
           ${row.destinatarioTipo}, ${row.destinatarioTelefone}, ${row.destinatarioNome},
           ${row.mensagem}, ${row.enviarEm.toISOString()})
      `.catch((e) => {
        console.error("[lembretes] falha ao inserir lembrete agendado:", e);
        return null;
      });
    }
  };

  // ── Notificações para o COLABORADOR ──
  if (opts.colaborador?.telefone) {
    const clienteNomeStr = opts.cliente?.nome
      ? `👤 ${opts.cliente.nome}\n`
      : "";

    // Confirmação imediata para o colaborador — todos os tipos
    {
      const localOuLink = opts.link
        ? `\n🔗 ${opts.link}`
        : opts.local
          ? `\n📍 ${opts.local}`
          : "";
      await inserirLembrete({
        tipo: "compromisso_convite",
        enviarEm: new Date(agora.getTime() + 60_000),
        mensagem:
          `${icon} *${label} agendado!*\n\n` +
          `📌 *${opts.titulo}*\n` +
          `${clienteNomeStr}` +
          `🗓️ ${diaSemana}, ${data}${horaStr}${localOuLink}\n\n` +
          `_Registrado na sua Agenda — LiderAdv._`,
        destinatarioTipo: "colaborador",
        destinatarioTelefone: opts.colaborador.telefone,
        destinatarioNome: opts.colaborador.nome,
        clienteId: null,
        clienteNome: opts.colaborador.nome,
      });
    }

    // D-1 às 8h
    await inserirLembrete({
      tipo: "compromisso_1d",
      enviarEm: diasAntes(opts.dataEvento, 1, 8),
      mensagem:
        `📅 *Lembrete para amanhã!*\n\n` +
        `${icon} *${opts.titulo}*\n` +
        `${clienteNomeStr}` +
        `🗓️ ${diaSemana}, ${data}${horaStr}${localStr}${linkStr}\n\n` +
        `_Acesse a Agenda no LiderAdv._`,
      destinatarioTipo: "colaborador",
      destinatarioTelefone: opts.colaborador.telefone,
      destinatarioNome: opts.colaborador.nome,
      clienteId: null,
      clienteNome: opts.colaborador.nome,
    });

    // No dia às 7h
    await inserirLembrete({
      tipo: "compromisso_dia",
      enviarEm: mesmoDia(opts.dataEvento, 7),
      mensagem:
        `⏰ *${label} hoje!*\n\n` +
        `${icon} *${opts.titulo}*\n` +
        `${clienteNomeStr}` +
        `🗓️ ${data}${horaStr}${localStr}${linkStr}\n\n` +
        `_Boa reunião! 💼_`,
      destinatarioTipo: "colaborador",
      destinatarioTelefone: opts.colaborador.telefone,
      destinatarioNome: opts.colaborador.nome,
      clienteId: null,
      clienteNome: opts.colaborador.nome,
    });
  }

  // ── Notificações para o CLIENTE (ou responsável legal se for menor/incapaz) ──
  if (opts.cliente?.telefone || opts.clienteResponsavel?.telefone) {
    // Responsável legal tem prioridade — mensagem não vai para o menor
    const resp = opts.clienteResponsavel;
    // Sem "!" — chamador pode legitimamente passar só clienteResponsavel
    // (ex.: sincronização de perícia remarcada, que não busca o cliente
    // inteiro) sem também preencher `cliente`; usar "!" aqui derrubava a
    // função inteira com "Cannot read properties of null" nesse caso.
    const destTelefone = resp?.telefone ?? opts.cliente?.telefone ?? "";
    const destNome = resp?.nome ?? opts.cliente?.nome ?? "";
    const destTipo = resp ? "responsavel" : "cliente";
    const primeiroNomeDest = primeiroNome(destNome);
    // Prefixo identifica de quem é o compromisso quando endereçado ao responsável
    const prefixoCliente =
      resp && opts.cliente?.nome
        ? `*Compromisso de: ${opts.cliente.nome}*\n\n`
        : "";

    // Confirmação imediata — com pedido de confirmação
    {
      const localOuLink = opts.link
        ? `\n🔗 ${opts.link}`
        : opts.local
          ? `\n📍 ${opts.local}`
          : "";
      await inserirLembrete({
        tipo: "compromisso_convite",
        enviarEm: new Date(agora.getTime() + 60_000),
        mensagem:
          prefixoCliente +
          `${icon} Olá, ${primeiroNomeDest}! 👋 Gostaríamos de confirmar ${art.o} *${label}* com o *Orlando Martins Advocacia*:\n\n` +
          `📌 *${opts.titulo}*\n` +
          `🗓️ ${diaSemana}, ${data}${horaStr}${localOuLink}\n\n` +
          `Por favor, *confirme respondendo SIM* se esse horário está bom pra você. Se precisar remarcar, é só nos chamar! 😊`,
        destinatarioTipo: destTipo,
        destinatarioTelefone: destTelefone,
        destinatarioNome: destNome,
        clienteId: opts.cliente?.id ?? null,
        clienteNome: opts.cliente?.nome ?? destNome,
      });
    }

    // D-1 às 8h
    await inserirLembrete({
      tipo: "compromisso_1d",
      enviarEm: diasAntes(opts.dataEvento, 1, 8),
      mensagem:
        prefixoCliente +
        `📅 *Lembrete para amanhã!*\n\n` +
        `${icon} Olá, ${primeiroNomeDest}! Passando pra lembrar que amanhã tem ${art.um} *${label}* marcad${art.o} com a gente:\n\n` +
        `🗓️ ${diaSemana}, ${data}${horaStr}${localStr}${linkStr}\n\n` +
        `_Qualquer imprevisto, nos avise com antecedência! 😊_`,
      destinatarioTipo: destTipo,
      destinatarioTelefone: destTelefone,
      destinatarioNome: destNome,
      clienteId: opts.cliente?.id ?? null,
      clienteNome: opts.cliente?.nome ?? destNome,
    });

    // No dia às 7h
    await inserirLembrete({
      tipo: "compromisso_dia",
      enviarEm: mesmoDia(opts.dataEvento, 7),
      mensagem:
        prefixoCliente +
        `⏰ *${label} hoje!*\n\n` +
        `${icon} Bom dia, ${primeiroNomeDest}! Lembrando que hoje tem ${art.um} *${label}* marcad${art.o} com a gente:\n\n` +
        `🗓️ ${data}${horaStr}${localStr}${linkStr}\n\n` +
        `_Até já! 😊_`,
      destinatarioTipo: destTipo,
      destinatarioTelefone: destTelefone,
      destinatarioNome: destNome,
      clienteId: opts.cliente?.id ?? null,
      clienteNome: opts.cliente?.nome ?? destNome,
    });
  }
}

// ── Lembretes de conta pendente para colaborador (criado via PrevBot) ─────────

export async function agendarLembretesContaPendente(opts: {
  lancamentoId: string;
  descricao: string;
  valor: number;
  dataVencimento: Date;
  colaboradorTelefone: string;
  colaboradorNome: string;
}): Promise<void> {
  const data = formatarData(opts.dataVencimento);
  const valor = formatarMoeda(opts.valor);

  const lembretes: Array<{ tipo: string; enviarEm: Date; mensagem: string }> = [
    {
      tipo: "conta_1d",
      enviarEm: diasAntes(opts.dataVencimento, 1, 8),
      mensagem:
        `💸 *Lembrete de vencimento*\n\n` +
        `*${opts.descricao}*\n` +
        `💵 ${valor}\n` +
        `📅 Vence amanhã (${data})\n\n` +
        `_Lembre de pagar e registrar no Meu Financeiro._`,
    },
    {
      tipo: "conta_vence_hoje",
      enviarEm: mesmoDia(opts.dataVencimento, 8),
      mensagem:
        `🔔 *Conta vence hoje!*\n\n` +
        `*${opts.descricao}*\n` +
        `💵 ${valor}\n` +
        `📅 Vencimento: ${data}\n\n` +
        `_Após pagar, registre no Meu Financeiro do LiderAdv._`,
    },
  ];

  const agora = new Date();
  for (const lembrete of lembretes) {
    if (lembrete.enviarEm <= agora) continue;
    await sql`
      INSERT INTO lembretes_agendados
        (tipo, referencia_tipo, referencia_id, cliente_id, cliente_nome,
         destinatario_tipo, destinatario_telefone, destinatario_nome,
         mensagem, enviar_em)
      VALUES
        (${lembrete.tipo}, 'lancamento', ${opts.lancamentoId}::uuid,
         NULL, ${opts.colaboradorNome},
         'colaborador', ${opts.colaboradorTelefone}, ${opts.colaboradorNome},
         ${lembrete.mensagem}, ${lembrete.enviarEm.toISOString()})
    `;
  }
}

// Pedido do Orlando (2026-10-12): prorrogação de benefício por incapacidade
// precisa de tempo pra reunir atestado/receitas/exames atualizados antes da
// data de cessação — um único aviso perto do prazo não dá margem. Três
// avisos escalonados pro escritório (30/15/5 dias antes da CESSAÇÃO real,
// não da data do controle "-15 dias" que só marca o prazo administrativo).
export async function agendarLembretesDcb(opts: {
  controleId: string;
  clienteId: string;
  clienteNome: string;
  dataCessacao: Date;
  colaboradorTelefone: string;
  colaboradorNome: string;
}): Promise<void> {
  const dataFormatada = formatarData(opts.dataCessacao);

  const lembretes: Array<{ tipo: TipoLembrete; enviarEm: Date; dias: number }> =
    [
      {
        tipo: "dcb_30d",
        enviarEm: diasAntes(opts.dataCessacao, 30, 8),
        dias: 30,
      },
      {
        tipo: "dcb_15d",
        enviarEm: diasAntes(opts.dataCessacao, 15, 8),
        dias: 15,
      },
      { tipo: "dcb_5d", enviarEm: diasAntes(opts.dataCessacao, 5, 8), dias: 5 },
    ];

  const agora = new Date();
  for (const lembrete of lembretes) {
    if (lembrete.enviarEm <= agora) continue;
    const mensagem =
      `⏰ *Prorrogação — ${opts.clienteNome}*\n\n` +
      `Faltam ${lembrete.dias} dias para a cessação do benefício (${dataFormatada}).\n\n` +
      `_Hora de providenciar atestado, receitas e exames atualizados para dar entrada no pedido de prorrogação._`;
    await sql`
      INSERT INTO lembretes_agendados
        (tipo, referencia_tipo, referencia_id, cliente_id, cliente_nome,
         destinatario_tipo, destinatario_telefone, destinatario_nome,
         mensagem, enviar_em)
      VALUES
        (${lembrete.tipo}, 'controle', ${opts.controleId}::uuid,
         ${opts.clienteId}::uuid, ${opts.clienteNome},
         'colaborador', ${opts.colaboradorTelefone}, ${opts.colaboradorNome},
         ${mensagem}, ${lembrete.enviarEm.toISOString()})
    `;
  }
}

// Pedido do Orlando (2026-11-05): qualquer controle marcado como "prazo
// fatal" (audiência, prazo, benefício, alvará etc — qualquer tipo, chamado
// de createControleAction pra todo mundo que cria um controle fatal, não
// só o fluxo de Processar Judicial onde isso começou) tem que SEMPRE
// avisar o responsável diretamente — não só o escritório — e NUNCA
// depender só do aviso em cima da hora/no dia do vencimento: por isso,
// além de um aviso quase-imediato (respeitando horário comercial — ver
// proximoHorarioComercial), agenda avisos de antecedência em 30/15/10/5
// dias, com o mais próximo ("fatal") a 2 dias do vencimento — cadência
// padrão pedida pelo Orlando (2026-11-12) pra qualquer prazo, pra sempre
// sobrar tempo hábil de agir mesmo no aviso mais em cima da hora. Sem
// isso, o responsável só ficava sabendo se abrisse o sistema e olhasse
// Controles/Agenda por conta própria.
export async function agendarLembretesResponsavelControleFatal(opts: {
  controleId: string;
  clienteId: string;
  clienteNome: string;
  descricao: string;
  dataEvento: Date;
  colaboradorTelefone: string;
  colaboradorNome: string;
}): Promise<void> {
  const dataFormatada = formatarData(opts.dataEvento);
  const agora = new Date();

  const imediatoEm = dentroHorarioComercial()
    ? agora
    : proximoHorarioComercial();
  const mensagemImediata =
    `🚨 *Novo prazo registrado — ${opts.clienteNome}*\n\n${opts.descricao}` +
    `\nVence em: ${dataFormatada}\n\n` +
    `_Você é o responsável por esse processo no LiderAdv._`;
  await sql`
    INSERT INTO lembretes_agendados
      (tipo, referencia_tipo, referencia_id, cliente_id, cliente_nome,
       destinatario_tipo, destinatario_telefone, destinatario_nome,
       mensagem, enviar_em)
    VALUES
      ('controle_fatal_imediato', 'controle', ${opts.controleId}::uuid,
       ${opts.clienteId}::uuid, ${opts.clienteNome},
       'colaborador', ${opts.colaboradorTelefone}, ${opts.colaboradorNome},
       ${mensagemImediata}, ${imediatoEm.toISOString()})
  `;

  const avisos: Array<{ tipo: TipoLembrete; enviarEm: Date; dias: number }> = [
    {
      tipo: "controle_fatal_30d",
      enviarEm: diasAntes(opts.dataEvento, 30, 8),
      dias: 30,
    },
    {
      tipo: "controle_fatal_15d",
      enviarEm: diasAntes(opts.dataEvento, 15, 8),
      dias: 15,
    },
    {
      tipo: "controle_fatal_10d",
      enviarEm: diasAntes(opts.dataEvento, 10, 8),
      dias: 10,
    },
    {
      tipo: "controle_fatal_5d",
      enviarEm: diasAntes(opts.dataEvento, 5, 8),
      dias: 5,
    },
    // O mais próximo do vencimento ("fatal") é a 2 dias, não 1 — pedido
    // explícito do Orlando (2026-11-12): com 1 dia de antecedência já não
    // sobra tempo hábil pra agir num prazo processual.
    {
      tipo: "controle_fatal_2d",
      enviarEm: diasAntes(opts.dataEvento, 2, 8),
      dias: 2,
    },
  ];
  for (const aviso of avisos) {
    if (aviso.enviarEm <= agora) continue;
    const mensagem =
      `⏰ *Prazo se aproximando — ${opts.clienteNome}*\n\n${opts.descricao}` +
      `\nFaltam ${aviso.dias} dia${aviso.dias > 1 ? "s" : ""} (${dataFormatada}).\n\n` +
      `_Você é o responsável por esse processo no LiderAdv._`;
    await sql`
      INSERT INTO lembretes_agendados
        (tipo, referencia_tipo, referencia_id, cliente_id, cliente_nome,
         destinatario_tipo, destinatario_telefone, destinatario_nome,
         mensagem, enviar_em)
      VALUES
        (${aviso.tipo}, 'controle', ${opts.controleId}::uuid,
         ${opts.clienteId}::uuid, ${opts.clienteNome},
         'colaborador', ${opts.colaboradorTelefone}, ${opts.colaboradorNome},
         ${mensagem}, ${aviso.enviarEm.toISOString()})
    `;
  }
}

export async function agendarConfirmacaoPagamento(opts: {
  lancamentoId: string;
  clienteId: string;
  clienteNome: string;
  telefone: string | null;
  // Quando o cliente é menor/incapaz, confirmação vai ao responsável legal
  responsavel?: { nome: string; telefone: string } | null;
  valorPago: number;
  dataPagamento: Date;
  saldoRestante: number;
  escritorio?: string;
}): Promise<void> {
  const destTelefone = opts.responsavel?.telefone ?? opts.telefone;
  const destNome = opts.responsavel?.nome ?? opts.clienteNome;
  const destTipo = opts.responsavel ? "responsavel" : "cliente";

  if (!destTelefone) return;

  const cfg = await getMensagensConfig();
  const generoCliente =
    destTipo === "cliente" ? await generoDoCliente(opts.clienteId) : null;
  const nome =
    destTipo === "cliente"
      ? tratamentoNome(destNome, generoCliente)
      : primeiroNome(destNome);
  const atendente = cfg.atendente_nome;
  const escritorio = opts.escritorio || (await nomeEscritorioFallback());
  const valor = formatarMoeda(opts.valorPago);
  const data = formatarData(opts.dataPagamento);

  const prefixo = opts.responsavel
    ? `*Pagamento referente a: ${opts.clienteNome}*\n\n`
    : "";

  const mensagem =
    prefixo +
    (opts.saldoRestante <= 0
      ? renderMensagem(cfg.honorario_pagamento_quitado, {
          nome,
          atendente,
          escritorio,
          valor,
          data,
        })
      : renderMensagem(cfg.honorario_pagamento_parcial, {
          nome,
          atendente,
          escritorio,
          valor,
          data,
          saldo: formatarMoeda(opts.saldoRestante),
        }));

  // Envia imediatamente (1 minuto no futuro para dar tempo ao DB commit)
  const enviarEm = new Date(Date.now() + 60_000);

  await sql`
    INSERT INTO lembretes_agendados
      (tipo, referencia_tipo, referencia_id, cliente_id, cliente_nome,
       destinatario_tipo, destinatario_telefone, destinatario_nome,
       mensagem, enviar_em)
    VALUES
      ('honorario_pago_confirmacao', 'lancamento', ${opts.lancamentoId}::uuid,
       ${opts.clienteId}::uuid, ${opts.clienteNome},
       ${destTipo}, ${destTelefone}, ${destNome},
       ${mensagem}, ${enviarEm.toISOString()})
  `;
}
