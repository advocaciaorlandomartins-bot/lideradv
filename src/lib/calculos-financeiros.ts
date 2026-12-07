/**
 * Módulo "Calculadoras" (PrazoPREV comando 3) — juros simples/compostos e
 * honorários (percentual, fixo, êxito), com parcelas. Cálculos puros, sem
 * acesso a banco — cada função devolve o resultado, a fórmula usada e o
 * passo a passo, pra exibir na tela junto com o aviso de que é um
 * resultado de apoio. Não inclui nada previdenciário (CNIS/RMI/tempo de
 * contribuição) — isso é um módulo à parte, de propósito.
 */

export interface ResultadoCalculo {
  resultado: number;
  formula: string;
  passos: string[];
}

export interface Parcela {
  numero: number;
  valor: number;
}

function arredondar(valor: number): number {
  return Math.round(valor * 100) / 100;
}

function formatarBRL(valor: number): string {
  return valor.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

/** Divide um total em N parcelas iguais, com a última absorvendo o
 * resto de centavos — a soma das parcelas sempre fecha com o total. */
export function distribuirParcelas(
  total: number,
  numParcelas: number
): Parcela[] {
  if (numParcelas <= 0) return [];
  const totalCentavos = Math.round(total * 100);
  const base = Math.floor(totalCentavos / numParcelas);
  const resto = totalCentavos - base * numParcelas;
  return Array.from({ length: numParcelas }, (_, i) => ({
    numero: i + 1,
    valor: (base + (i === numParcelas - 1 ? resto : 0)) / 100,
  }));
}

export interface JurosInput {
  capital: number;
  taxaPercentual: number;
  periodos: number;
}

export interface JurosResultado extends ResultadoCalculo {
  juros: number;
  montante: number;
}

export function calcularJurosSimples({
  capital,
  taxaPercentual,
  periodos,
}: JurosInput): JurosResultado {
  const i = taxaPercentual / 100;
  const juros = arredondar(capital * i * periodos);
  const montante = arredondar(capital + juros);
  return {
    resultado: montante,
    juros,
    montante,
    formula: "M = C × (1 + i × n)",
    passos: [
      `C (capital) = ${formatarBRL(capital)}`,
      `i (taxa por período) = ${taxaPercentual}% = ${i}`,
      `n (número de períodos) = ${periodos}`,
      `Juros = C × i × n = ${formatarBRL(capital)} × ${i} × ${periodos} = ${formatarBRL(juros)}`,
      `Montante = C + Juros = ${formatarBRL(capital)} + ${formatarBRL(juros)} = ${formatarBRL(montante)}`,
    ],
  };
}

export function calcularJurosCompostos({
  capital,
  taxaPercentual,
  periodos,
}: JurosInput): JurosResultado {
  const i = taxaPercentual / 100;
  const montante = arredondar(capital * Math.pow(1 + i, periodos));
  const juros = arredondar(montante - capital);
  return {
    resultado: montante,
    juros,
    montante,
    formula: "M = C × (1 + i)ⁿ",
    passos: [
      `C (capital) = ${formatarBRL(capital)}`,
      `i (taxa por período) = ${taxaPercentual}% = ${i}`,
      `n (número de períodos) = ${periodos}`,
      `Montante = C × (1 + i)ⁿ = ${formatarBRL(capital)} × (1 + ${i})^${periodos} = ${formatarBRL(montante)}`,
      `Juros = Montante − C = ${formatarBRL(montante)} − ${formatarBRL(capital)} = ${formatarBRL(juros)}`,
    ],
  };
}

export interface HonorarioResultado extends ResultadoCalculo {
  parcelas: Parcela[];
}

export function calcularHonorarioPercentual({
  valorBase,
  percentual,
  numParcelas = 1,
}: {
  valorBase: number;
  percentual: number;
  numParcelas?: number;
}): HonorarioResultado {
  const honorario = arredondar(valorBase * (percentual / 100));
  const parcelas = distribuirParcelas(honorario, numParcelas);
  return {
    resultado: honorario,
    parcelas,
    formula: "Honorário = Valor base × (percentual / 100)",
    passos: [
      `Valor base = ${formatarBRL(valorBase)}`,
      `Percentual = ${percentual}%`,
      `Honorário = ${formatarBRL(valorBase)} × ${percentual}% = ${formatarBRL(honorario)}`,
      ...(numParcelas > 1
        ? [
            `Dividido em ${numParcelas} parcelas de aprox. ${formatarBRL(parcelas[0]?.valor ?? 0)}`,
          ]
        : []),
    ],
  };
}

export function calcularHonorarioFixo({
  valorFixo,
  numParcelas = 1,
}: {
  valorFixo: number;
  numParcelas?: number;
}): HonorarioResultado {
  const parcelas = distribuirParcelas(valorFixo, numParcelas);
  return {
    resultado: arredondar(valorFixo),
    parcelas,
    formula: "Honorário = valor fixo acordado",
    passos: [
      `Valor fixo = ${formatarBRL(valorFixo)}`,
      ...(numParcelas > 1
        ? [
            `Dividido em ${numParcelas} parcelas de aprox. ${formatarBRL(parcelas[0]?.valor ?? 0)}`,
          ]
        : [`Pagamento em ${numParcelas} parcela única`]),
    ],
  };
}

export function calcularHonorarioExito({
  valorExito,
  percentual,
  numParcelas = 1,
}: {
  valorExito: number;
  percentual: number;
  numParcelas?: number;
}): HonorarioResultado {
  const honorario = arredondar(valorExito * (percentual / 100));
  const parcelas = distribuirParcelas(honorario, numParcelas);
  return {
    resultado: honorario,
    parcelas,
    formula: "Honorário de êxito = Valor obtido × (percentual / 100)",
    passos: [
      `Valor obtido (êxito) = ${formatarBRL(valorExito)}`,
      `Percentual acordado = ${percentual}%`,
      `Honorário = ${formatarBRL(valorExito)} × ${percentual}% = ${formatarBRL(honorario)}`,
      ...(numParcelas > 1
        ? [
            `Dividido em ${numParcelas} parcelas de aprox. ${formatarBRL(parcelas[0]?.valor ?? 0)}`,
          ]
        : []),
    ],
  };
}
