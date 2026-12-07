import { describe, it, expect } from "vitest";
import { montarTimelineInss } from "./cliente-inss-timeline";
import type { Processo } from "./processos-db";
import type { Controle } from "./controles-types";
import type { HistoricoRegistro } from "./processo-full-db";
import type { Compromisso } from "./compromissos-db";

function processo(over: Partial<Processo>): Processo {
  return {
    id: "p1",
    client_id: "c1",
    client_name: "Cliente",
    numero: "123",
    tipo_acao: "Aposentadoria",
    area: "Previdenciário",
    fase: null,
    vara: null,
    comarca: null,
    parte_contraria: null,
    parte_contraria_doc: null,
    valor_causa: null,
    status: "ativo",
    data_distribuicao: null,
    data_distribuicao_iso: null,
    notas: null,
    carteira: null,
    created_at_formatted: "01/01/2026",
    ...over,
  } as Processo;
}

function controle(over: Partial<Controle>): Controle {
  return {
    id: "ctl1",
    tipo: "prazos_inss",
    data_evento: null,
    descricao: "Exigência",
    status: "pendente",
    prioridade: "media",
    fatal: false,
    pontos: 1,
    publicacao_id: null,
    cliente_id: "c1",
    cliente_nome: "Cliente",
    processo_id: null,
    processo_numero: null,
    responsavel_id: null,
    responsavel_login: null,
    tipo_demanda: null,
    observacoes: null,
    prazo_interno: null,
    dados: null,
    checklist: [],
    created_at: "2026-01-01T00:00:00.000Z",
    ...over,
  } as Controle;
}

function historico(over: Partial<HistoricoRegistro>): HistoricoRegistro {
  return {
    id: "h1",
    processo_id: "p1",
    client_id: "c1",
    texto: "texto",
    tipo: "Despacho INSS",
    data_referencia: null,
    situacao: null,
    destaque: false,
    created_at_formatted: "01/01/2026",
    ...over,
  };
}

function compromisso(over: Partial<Compromisso>): Compromisso {
  return {
    id: "comp1",
    titulo: "Perícia",
    tipo: "consulta",
    data_inicio: "2026-02-01",
    hora_inicio: null,
    hora_fim: null,
    local_link: null,
    descricao: null,
    cor: "#000",
    status: "pendente",
    criado_por: "orlando",
    criado_em: "2026-01-01T00:00:00.000Z",
    cliente_nome: "Cliente",
    cliente_id: "c1",
    ...over,
  };
}

describe("montarTimelineInss", () => {
  it("ordena do mais recente pro mais antigo", () => {
    const itens = montarTimelineInss({
      processos: [processo({ data_distribuicao_iso: "2025-01-01" })],
      controles: [controle({ data_evento: "2026-06-01" })],
      historico: [],
      compromissos: [compromisso({ data_inicio: "2026-03-01" })],
    });
    expect(itens.map((i) => i.id)).toEqual([
      "controle-ctl1",
      "compromisso-comp1",
      "processo-p1",
    ]);
  });

  it("classifica prazos_inss como exigência ou recurso pelo dados.tipo_requerimento", () => {
    const itens = montarTimelineInss({
      processos: [],
      controles: [
        controle({ id: "a", dados: { tipo_requerimento: "recurso" } }),
        controle({ id: "b", dados: { tipo_requerimento: "exigencia" } }),
        controle({ id: "c", dados: null }),
      ],
      historico: [],
      compromissos: [],
    });
    const porId = Object.fromEntries(itens.map((i) => [i.id, i.categoria]));
    expect(porId["controle-a"]).toBe("recurso");
    expect(porId["controle-b"]).toBe("exigencia");
    expect(porId["controle-c"]).toBe("exigencia");
  });

  it("controle de tipo diferente de prazos_inss cai em 'controle'", () => {
    const itens = montarTimelineInss({
      processos: [],
      controles: [controle({ tipo: "pericias" })],
      historico: [],
      compromissos: [],
    });
    expect(itens[0].categoria).toBe("controle");
  });

  it("historico usa data_referencia quando presente, senão created_at_formatted", () => {
    const itens = montarTimelineInss({
      processos: [],
      controles: [],
      historico: [
        historico({
          id: "x",
          data_referencia: "15/05/2026",
          created_at_formatted: "01/01/2026",
        }),
      ],
      compromissos: [],
    });
    expect(itens[0].sortKey).toBe("2026-05-15");
  });

  it("historico tipo 'Despacho INSS' categoriza como despacho, outros como nota", () => {
    const itens = montarTimelineInss({
      processos: [],
      controles: [],
      historico: [
        historico({ id: "d", tipo: "Despacho INSS" }),
        historico({ id: "n", tipo: "Nota interna" }),
      ],
      compromissos: [],
    });
    const porId = Object.fromEntries(itens.map((i) => [i.id, i.categoria]));
    expect(porId["historico-d"]).toBe("despacho");
    expect(porId["historico-n"]).toBe("nota");
  });

  it("sem nenhuma fonte devolve lista vazia", () => {
    expect(
      montarTimelineInss({
        processos: [],
        controles: [],
        historico: [],
        compromissos: [],
      })
    ).toEqual([]);
  });
});
