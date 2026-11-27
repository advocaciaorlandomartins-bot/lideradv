export interface DiaCalculado {
  data: string; // yyyy-mm-dd
  numero?: number;
  tipo: "util" | "fimDeSemana" | "feriado" | "recesso" | "desconsiderado";
}

export interface ResultadoPrazo {
  dataFatal: string;
  motivoProrrogacao?: string;
  dias: DiaCalculado[];
  avisos: string[];
}

type Feriado = { data: string; nome: string };
type TipoDia = DiaCalculado["tipo"];

const AVISO_INSS_CRPS =
  "Prazo do INSS e do CRPS não suspende no recesso. Confira se este prazo é de processo judicial.";

// Datas são tratadas em UTC puro para não depender do fuso do servidor/navegador.
function parseData(iso: string): Date {
  const [ano, mes, dia] = iso.split("-").map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia));
}

function formatarIso(data: Date): string {
  return data.toISOString().slice(0, 10);
}

function adicionarDias(iso: string, n: number): string {
  const data = parseData(iso);
  data.setUTCDate(data.getUTCDate() + n);
  return formatarIso(data);
}

function formatarBr(iso: string): string {
  const [ano, mes, dia] = iso.split("-");
  return `${dia}/${mes}/${ano}`;
}

function ehFimDeSemana(iso: string): boolean {
  const diaSemana = parseData(iso).getUTCDay();
  return diaSemana === 0 || diaSemana === 6;
}

// Recesso forense: 20/12 a 20/01, atravessando o ano.
function ehRecesso(iso: string): boolean {
  const mesDia = iso.slice(5);
  return mesDia >= "12-20" || mesDia <= "01-20";
}

interface ContextoClassificacao {
  feriados: Map<string, string>;
  desconsiderados: Set<string>;
  suspenderRecesso: boolean;
}

// Precedência: desconsiderado > recesso > feriado > fim de semana > útil.
// Recesso vem antes de feriado para que um feriado dentro do recesso
// continue não contando em modo corridos.
function classificar(
  iso: string,
  ctx: ContextoClassificacao
): { tipo: TipoDia; motivo?: string } {
  if (ctx.desconsiderados.has(iso)) {
    return { tipo: "desconsiderado", motivo: "dia desconsiderado" };
  }
  if (ctx.suspenderRecesso && ehRecesso(iso)) {
    return { tipo: "recesso", motivo: "recesso forense (20/12 a 20/01)" };
  }
  const nomeFeriado = ctx.feriados.get(iso);
  if (nomeFeriado !== undefined) {
    return { tipo: "feriado", motivo: `feriado: ${nomeFeriado}` };
  }
  if (ehFimDeSemana(iso)) {
    return { tipo: "fimDeSemana", motivo: "fim de semana" };
  }
  return { tipo: "util" };
}

function semExpediente(tipo: TipoDia): boolean {
  return (
    tipo === "fimDeSemana" ||
    tipo === "feriado" ||
    tipo === "recesso" ||
    tipo === "desconsiderado"
  );
}

export function calcularPrazo(params: {
  inicio: string;
  dias: number;
  modo: "uteis" | "corridos";
  suspenderRecesso?: boolean;
  diasDesconsiderados?: string[];
  calendario: Feriado[];
}): ResultadoPrazo {
  const suspenderRecesso = params.suspenderRecesso !== false;
  const ctx: ContextoClassificacao = {
    feriados: new Map(params.calendario.map((f) => [f.data, f.nome])),
    desconsiderados: new Set(params.diasDesconsiderados ?? []),
    suspenderRecesso,
  };

  const avisos: string[] = [];
  if (params.modo === "corridos" && suspenderRecesso) {
    avisos.push(AVISO_INSS_CRPS);
  }

  if (params.dias <= 0) {
    return {
      dataFatal: params.inicio,
      dias: [
        { data: params.inicio, tipo: classificar(params.inicio, ctx).tipo },
      ],
      avisos,
    };
  }

  const dias: DiaCalculado[] = [];
  let contador = 0;
  let atual = params.inicio;

  // Conta até o dia que fecha o prazo (contador chega em `dias`).
  while (true) {
    const { tipo } = classificar(atual, ctx);
    const conta =
      params.modo === "uteis"
        ? tipo === "util"
        : tipo !== "recesso" && tipo !== "desconsiderado";
    if (conta) contador++;
    dias.push(
      conta ? { data: atual, tipo, numero: contador } : { data: atual, tipo }
    );
    if (conta && contador === params.dias) break;
    atual = adicionarDias(atual, 1);
  }

  // Prorrogação: avança enquanto o dia final cair sem expediente.
  const dataDoPrazo = atual;
  const pulados: string[] = [];
  let classificacao = classificar(atual, ctx);
  while (semExpediente(classificacao.tipo)) {
    pulados.push(`${formatarBr(atual)} (${classificacao.motivo})`);
    atual = adicionarDias(atual, 1);
    classificacao = classificar(atual, ctx);
    dias.push({ data: atual, tipo: classificacao.tipo });
  }

  const resultado: ResultadoPrazo = { dataFatal: atual, dias, avisos };
  if (pulados.length > 0) {
    resultado.motivoProrrogacao =
      `Prazo prorrogado de ${formatarBr(dataDoPrazo)} para ${formatarBr(atual)}: ` +
      `${pulados.join(", ")} sem expediente.`;
  }
  return resultado;
}

export function calcularLembrete(
  dataFatal: string,
  diasUteisAntes: number,
  hoje: string,
  calendario: Feriado[]
): { dataLembrete: string; aviso?: string } {
  const feriados = new Set(calendario.map((f) => f.data));
  let atual = dataFatal;
  let restantes = diasUteisAntes;

  while (restantes > 0) {
    atual = adicionarDias(atual, -1);
    if (!ehFimDeSemana(atual) && !feriados.has(atual)) {
      restantes--;
    }
  }

  if (atual < hoje) {
    return {
      dataLembrete: hoje,
      aviso: `O lembrete calculado (${formatarBr(atual)}) já passou; ajustado para hoje.`,
    };
  }
  return { dataLembrete: atual };
}

// Teto de `dias` aceito na borda (rota/ferramenta da Íris) antes de chamar o
// motor: 10 anos é muito acima de qualquer prazo processual real e evita
// que um valor absurdo faça o laço de contagem rodar por muito tempo.
export const DIAS_MAXIMOS_PRAZO = 3650;

// Valida yyyy-mm-dd E que a data existe no calendário: a regex sozinha
// aceita "2027-13-45" ou "2027-02-30".
export function ehDataIsoValida(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [ano, mes, dia] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return (
    d.getUTCFullYear() === ano &&
    d.getUTCMonth() === mes - 1 &&
    d.getUTCDate() === dia
  );
}
