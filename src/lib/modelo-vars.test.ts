import { describe, it, expect } from "vitest";
import { montarQualificacaoCliente } from "./modelo-vars";

function cliente(
  over: Partial<Parameters<typeof montarQualificacaoCliente>[0]> = {}
) {
  return {
    name: "Abraão Ferreira da Silva",
    doc: "121.843.114-80",
    rg: "45200478",
    menor_incapaz: false,
    responsavel_nome: null,
    responsavel_cpf: null,
    responsavel_rg: null,
    responsavel_parentesco: null,
    ...over,
  };
}

describe("montarQualificacaoCliente", () => {
  it("cliente capaz: só os próprios dados", () => {
    expect(montarQualificacaoCliente(cliente())).toBe(
      "Abraão Ferreira da Silva, portador(a) do CPF nº 121.843.114-80, portador(a) do RG nº 45200478"
    );
  });

  it("cliente incapaz com responsável: acrescenta nome/CPF/RG do responsável", () => {
    const texto = montarQualificacaoCliente(
      cliente({
        menor_incapaz: true,
        responsavel_nome: "José Ferreira da Silva",
        responsavel_cpf: "999.888.777-66",
        responsavel_rg: "123456",
        responsavel_parentesco: "pai",
      })
    );
    expect(texto).toBe(
      "Abraão Ferreira da Silva, portador(a) do CPF nº 121.843.114-80, portador(a) do RG nº 45200478, neste ato representado(a) por seu(sua) pai, José Ferreira da Silva, portador(a) do CPF nº 999.888.777-66, portador(a) do RG nº 123456"
    );
  });

  it("incapaz sem responsável cadastrado: não acrescenta nada (não tem o que mostrar)", () => {
    const texto = montarQualificacaoCliente(
      cliente({ menor_incapaz: true, responsavel_nome: null })
    );
    expect(texto).toBe(
      "Abraão Ferreira da Silva, portador(a) do CPF nº 121.843.114-80, portador(a) do RG nº 45200478"
    );
  });

  it("parentesco ausente cai no rótulo genérico 'responsável legal'", () => {
    const texto = montarQualificacaoCliente(
      cliente({
        menor_incapaz: true,
        responsavel_nome: "Maria",
        responsavel_parentesco: null,
      })
    );
    expect(texto).toContain(
      "representado(a) por seu(sua) responsável legal, Maria"
    );
  });

  it("responsável sem CPF/RG cadastrado: só o nome, sem vírgulas soltas", () => {
    const texto = montarQualificacaoCliente(
      cliente({
        menor_incapaz: true,
        responsavel_nome: "Maria",
        responsavel_cpf: null,
        responsavel_rg: null,
      })
    );
    expect(texto).toBe(
      "Abraão Ferreira da Silva, portador(a) do CPF nº 121.843.114-80, portador(a) do RG nº 45200478, neste ato representado(a) por seu(sua) responsável legal, Maria"
    );
  });

  it("cliente sem RG próprio: omite a cláusula de RG sem deixar lacuna", () => {
    const texto = montarQualificacaoCliente(cliente({ rg: null }));
    expect(texto).toBe(
      "Abraão Ferreira da Silva, portador(a) do CPF nº 121.843.114-80"
    );
  });
});
