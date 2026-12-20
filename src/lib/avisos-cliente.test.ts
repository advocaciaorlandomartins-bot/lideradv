import { describe, it, expect } from "vitest";
import { montarAvisosCliente } from "./avisos-cliente";
import type { Compromisso } from "./compromissos-db";
import type { Controle } from "./controles-types";
import type { TarefaAbertaCliente } from "./processo-full-db";

const HOJE = "2026-12-20";

function compromisso(over: Partial<Compromisso> = {}): Compromisso {
  return {
    id: "c1",
    titulo: "Perícia Médica",
    tipo: "consulta",
    data_inicio: "2026-12-25",
    hora_inicio: "09:00",
    hora_fim: null,
    local_link: null,
    descricao: null,
    cor: "#0ea5e9",
    status: "pendente",
    criado_por: "orlando",
    criado_em: "2026-12-01",
    cliente_nome: "Tiago",
    cliente_id: "cliente-1",
    ...over,
  };
}

function controle(over: Partial<Controle> = {}): Controle {
  return {
    id: "ctl1",
    tipo: "prazos",
    data_evento: "2026-12-22",
    descricao: "Recurso administrativo",
    status: "pendente",
    prioridade: "media",
    fatal: true,
    pontos: 1,
    publicacao_id: null,
    cliente_id: "cliente-1",
    cliente_nome: "Tiago",
    processo_id: null,
    processo_numero: null,
    responsavel_id: null,
    responsavel_login: null,
    tipo_demanda: null,
    observacoes: null,
    prazo_interno: null,
    dados: null,
    checklist: [],
    created_at: "2026-12-01",
    ...over,
  };
}

function tarefa(over: Partial<TarefaAbertaCliente> = {}): TarefaAbertaCliente {
  return {
    id: "t1",
    titulo: "Protocolar petição",
    prazoIso: "2026-12-24",
    status: "Pendente",
    processo_id: "processo-1",
    processo_numero: "0001234-56.2026.8.02.0001",
    ...over,
  };
}

describe("montarAvisosCliente", () => {
  it("inclui compromisso pendente e ignora concluído", () => {
    const avisos = montarAvisosCliente(
      [compromisso(), compromisso({ id: "c2", status: "concluido" })],
      [],
      [],
      HOJE
    );
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({
      tipo: "compromisso",
      titulo: "Perícia Médica",
      dataIso: "2026-12-25",
      atrasado: false,
    });
  });

  it("inclui controle pendente e ignora concluído/cancelado", () => {
    const avisos = montarAvisosCliente(
      [],
      [
        controle(),
        controle({ id: "ctl2", status: "concluido" }),
        controle({ id: "ctl3", status: "cancelado" }),
      ],
      [],
      HOJE
    );
    expect(avisos).toHaveLength(1);
    expect(avisos[0].titulo).toBe("Recurso administrativo");
  });

  it("prioriza prazo_interno sobre data_evento no controle", () => {
    const avisos = montarAvisosCliente(
      [],
      [controle({ prazo_interno: "2026-12-30" })],
      [],
      HOJE
    );
    expect(avisos[0].dataIso).toBe("2026-12-30");
  });

  it("inclui tarefa pendente/em andamento e ignora concluída/cancelada", () => {
    const avisos = montarAvisosCliente(
      [],
      [],
      [
        tarefa(),
        tarefa({ id: "t2", status: "Em andamento" }),
        tarefa({ id: "t3", status: "Concluída" }),
        tarefa({ id: "t4", status: "Cancelada" }),
      ],
      HOJE
    );
    expect(avisos).toHaveLength(2);
    expect(avisos.every((a) => a.tipo === "tarefa")).toBe(true);
    expect(avisos[0].processoId).toBe("processo-1");
  });

  it("marca atrasado quando a data já passou", () => {
    const avisos = montarAvisosCliente(
      [compromisso({ data_inicio: "2026-12-01" })],
      [],
      [],
      HOJE
    );
    expect(avisos[0].atrasado).toBe(true);
  });

  it("ordena por data crescente, sem data por último", () => {
    const avisos = montarAvisosCliente(
      [compromisso({ id: "c1", data_inicio: "2026-12-28" })],
      [controle({ id: "ctl1", data_evento: null, prazo_interno: null })],
      [tarefa({ id: "t1", prazoIso: "2026-12-22" })],
      HOJE
    );
    expect(avisos.map((a) => a.id)).toEqual([
      "tarefa-t1",
      "compromisso-c1",
      "controle-ctl1",
    ]);
  });

  it("retorna lista vazia quando não há nada pendente", () => {
    expect(montarAvisosCliente([], [], [], HOJE)).toEqual([]);
  });
});
