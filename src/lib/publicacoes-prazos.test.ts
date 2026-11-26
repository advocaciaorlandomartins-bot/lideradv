import { describe, it, expect } from "vitest";
import { calcularPrazo } from "./prazos/calcular-prazo";
import { calcularPrazosPublicacao } from "./publicacoes-prazos";

// Converte dd/mm/yyyy -> yyyy-mm-dd só para montar a expectativa do teste
// (o helper em si recebe/devolve dd/mm/yyyy, igual ao motor antigo).
function brParaIso(br: string): string {
  const [dd, mm, yyyy] = br.split("/");
  return `${yyyy}-${mm}-${dd}`;
}
function isoParaBr(iso: string): string {
  const [yyyy, mm, dd] = iso.split("-");
  return `${dd}/${mm}/${yyyy}`;
}

describe("calcularPrazosPublicacao", () => {
  // 2027-03-01 é segunda-feira — mesma data-base usada nos testes do motor
  // (Task 1), sem feriado nem recesso no meio, pra manter o teste simples.
  const disponibilizacaoBr = "01/03/2027";
  const calendario = [{ data: "2027-05-01", nome: "Dia do Trabalho" }];

  it("delega ao motor calcularPrazo para publicacao e inicio_prazo (não reimplementa a regra)", () => {
    const resultado = calcularPrazosPublicacao(
      disponibilizacaoBr,
      null,
      calendario
    );
    expect(resultado).not.toBeNull();

    // Replica a composição esperada encadeando calcularPrazo diretamente,
    // em vez de hardcodar uma data copiada do comportamento do motor antigo.
    const publicacaoEsperada = calcularPrazo({
      inicio: brParaIso(disponibilizacaoBr),
      dias: 1,
      modo: "uteis",
      suspenderRecesso: true,
      calendario,
    }).dataFatal;
    const inicioPrazoEsperado = calcularPrazo({
      inicio: publicacaoEsperada,
      dias: 1,
      modo: "uteis",
      suspenderRecesso: true,
      calendario,
    }).dataFatal;

    expect(resultado!.disponibilizacao).toBe(disponibilizacaoBr);
    expect(resultado!.publicacao).toBe(isoParaBr(publicacaoEsperada));
    expect(resultado!.inicio_prazo).toBe(isoParaBr(inicioPrazoEsperado));
    expect(resultado!.prazo_final).toBeNull();
  });

  it("delega ao motor calcularPrazo para prazo_final a partir do inicio_prazo, com prazoDias dias úteis", () => {
    const prazoDias = 15;
    const resultado = calcularPrazosPublicacao(
      disponibilizacaoBr,
      prazoDias,
      calendario
    );
    expect(resultado).not.toBeNull();

    const publicacaoEsperada = calcularPrazo({
      inicio: brParaIso(disponibilizacaoBr),
      dias: 1,
      modo: "uteis",
      suspenderRecesso: true,
      calendario,
    }).dataFatal;
    const inicioPrazoEsperado = calcularPrazo({
      inicio: publicacaoEsperada,
      dias: 1,
      modo: "uteis",
      suspenderRecesso: true,
      calendario,
    }).dataFatal;
    const prazoFinalEsperado = calcularPrazo({
      inicio: inicioPrazoEsperado,
      dias: prazoDias,
      modo: "uteis",
      suspenderRecesso: true,
      calendario,
    }).dataFatal;

    expect(resultado!.prazo_final).toBe(isoParaBr(prazoFinalEsperado));
  });

  it("respeita recesso forense (20/12-20/01) por delegar ao motor, não a um cálculo local de dia útil", () => {
    // Disponibilização em 15/12 (quarta) — publicação (+1 útil) cairia em
    // 16/12, início (+1 útil) em 17/12, mas qualquer expansão pro período de
    // recesso deve vir do motor (Task 1), não de uma regra reimplementada
    // aqui. Usamos uma disponibilização dentro do recesso para evidenciar
    // a delegação: se o helper reimplementasse a regra (dias úteis simples,
    // sem recesso), o resultado destoaria do motor chamado diretamente.
    const dispRecesso = "24/12/2027"; // sexta-feira, dentro do recesso
    const resultado = calcularPrazosPublicacao(dispRecesso, null, calendario);
    expect(resultado).not.toBeNull();

    const publicacaoEsperada = calcularPrazo({
      inicio: brParaIso(dispRecesso),
      dias: 1,
      modo: "uteis",
      suspenderRecesso: true,
      calendario,
    }).dataFatal;
    const inicioPrazoEsperado = calcularPrazo({
      inicio: publicacaoEsperada,
      dias: 1,
      modo: "uteis",
      suspenderRecesso: true,
      calendario,
    }).dataFatal;

    expect(resultado!.publicacao).toBe(isoParaBr(publicacaoEsperada));
    expect(resultado!.inicio_prazo).toBe(isoParaBr(inicioPrazoEsperado));
    // Sanity extra: nenhuma das datas resultantes deve cair dentro do
    // recesso (20/12 a 20/01) — se a delegação estivesse quebrada e o
    // helper reimplementasse dias úteis ignorando recesso, isso falharia.
    const dentroDoRecesso = (br: string) => {
      const iso = brParaIso(br);
      const mesDia = iso.slice(5);
      return mesDia >= "12-20" || mesDia <= "01-20";
    };
    expect(dentroDoRecesso(resultado!.publicacao)).toBe(false);
    expect(dentroDoRecesso(resultado!.inicio_prazo)).toBe(false);
  });

  it("retorna null quando a disponibilização não é parseável", () => {
    expect(
      calcularPrazosPublicacao("data-invalida", 10, calendario)
    ).toBeNull();
  });
});
