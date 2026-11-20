import { listarContasAtivas, type Conta } from "./contas-db";
import { comConta } from "./db";

export interface ResultadoPorConta<T> {
  conta: Conta;
  resultado?: T;
  erro?: string;
}

// Roda `fn` uma vez para cada conta ativa, SEQUENCIALMENTE (nunca
// Promise.all) — de propósito: mantém a carga sobre o banco de cada
// escritório previsível (uma conta por vez, nunca N contas simultâneas
// disputando o cold-start do Neon) e mantém a atribuição de erro
// inequívoca (se a conta 3 falhar, sabemos exatamente que foi a conta 3,
// sem precisar correlacionar timestamps de chamadas concorrentes).
//
// Cada iteração chama comConta(conta.id, ...) diretamente, uma única vez,
// de forma síncrona dentro desta própria chamada — exatamente o uso
// estreito e seguro de AsyncLocalStorage que comConta foi desenhado para
// cobrir (ver comentário em db.ts). Falha de uma conta é capturada aqui e
// nunca impede as próximas contas de rodar.
export async function paraCadaContaAtiva<T>(
  fn: (conta: Conta) => Promise<T>
): Promise<ResultadoPorConta<T>[]> {
  const contas = await listarContasAtivas();
  const resultados: ResultadoPorConta<T>[] = [];

  for (const conta of contas) {
    try {
      const resultado = await comConta(conta.id, () => fn(conta));
      resultados.push({ conta, resultado });
    } catch (err) {
      const erro = err instanceof Error ? err.message : String(err);
      resultados.push({ conta, erro });
    }
  }

  return resultados;
}
