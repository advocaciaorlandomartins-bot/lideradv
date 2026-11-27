import { describe, it, expect } from "vitest";
import { calcularPrazosPublicacao } from "./publicacoes-prazos";

// Datas esperadas são ABSOLUTAS, conferidas à mão (dia da semana verificado
// com getUTCDay). Não recalcular a expectativa chamando calcularPrazo: a
// versão anterior deste teste fazia isso e por isso nunca pegou o off-by-one
// (motor conta `inicio` como dia 1, então dias=1 devolvia o próprio dia).
describe("calcularPrazosPublicacao", () => {
  const calendario = [{ data: "2027-05-01", nome: "Dia do Trabalho" }];

  it("disponibilização numa segunda útil: publicação na terça, início na quarta", () => {
    // 01/03/2027 = segunda (getUTCDay 1)
    const r = calcularPrazosPublicacao("01/03/2027", null, calendario);
    expect(r).not.toBeNull();
    expect(r!.disponibilizacao).toBe("01/03/2027");
    expect(r!.publicacao).toBe("02/03/2027"); // terça
    expect(r!.inicio_prazo).toBe("03/03/2027"); // quarta
    expect(r!.prazo_final).toBeNull();
  });

  it("disponibilização numa sexta: publicação pula o fim de semana pra segunda, início na terça", () => {
    // 05/03/2027 = sexta (5); 08/03 = segunda (1); 09/03 = terça (2)
    const r = calcularPrazosPublicacao("05/03/2027", null, calendario);
    expect(r!.publicacao).toBe("08/03/2027");
    expect(r!.inicio_prazo).toBe("09/03/2027");
  });

  it("prazo_final conta prazoDias úteis a partir do início (início = dia 1)", () => {
    // Início 03/03/2027 (qua) = dia 1. Úteis: 03,04,05 (3), 08-12 (8),
    // 15-19 (13), 22 (14), 23 (15) -> 23/03/2027 (terça, getUTCDay 2).
    // Antes da correção o resultado era 19/03/2027.
    const r = calcularPrazosPublicacao("01/03/2027", 15, calendario);
    expect(r!.inicio_prazo).toBe("03/03/2027");
    expect(r!.prazo_final).toBe("23/03/2027");
  });

  it("respeita feriado do calendário no passo +1 dia útil", () => {
    // 01/03/2027 = segunda; 02/03 (terça) marcado como feriado local.
    const cal = [...calendario, { data: "2027-03-02", nome: "Feriado local" }];
    const r = calcularPrazosPublicacao("01/03/2027", null, cal);
    expect(r!.publicacao).toBe("03/03/2027"); // pula terça (feriado)
    expect(r!.inicio_prazo).toBe("04/03/2027"); // quinta
  });

  it("respeita recesso forense (20/12-20/01) delegando ao motor", () => {
    // 24/12/2027 = sexta, dentro do recesso. Primeiro útil depois do recesso:
    // 21/01/2028 (sexta, getUTCDay 5) -> publicação. Início: 24/01/2028
    // (segunda, getUTCDay 1), pulando o fim de semana 22-23/01.
    const r = calcularPrazosPublicacao("24/12/2027", null, calendario);
    expect(r!.publicacao).toBe("21/01/2028");
    expect(r!.inicio_prazo).toBe("24/01/2028");
  });

  it("retorna null quando a disponibilização não é parseável", () => {
    expect(
      calcularPrazosPublicacao("data-invalida", 10, calendario)
    ).toBeNull();
  });
});
