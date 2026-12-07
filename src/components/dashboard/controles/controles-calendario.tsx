"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  urgenciaDoControle,
  FAIXA_BADGE_CLASS,
} from "@/lib/controles-urgencia";
import type { Controle } from "@/lib/controles-types";

const MESES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const DIAS_SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];

function todayISO(): string {
  return new Date().toLocaleDateString("sv-SE", {
    timeZone: "America/Sao_Paulo",
  });
}

interface Props {
  controles: Controle[];
}

export default function ControlesCalendario({ controles }: Props) {
  const hoje = todayISO();
  const [ano, setAno] = useState(Number(hoje.slice(0, 4)));
  const [mes, setMes] = useState(Number(hoje.slice(5, 7)) - 1); // 0-indexado

  const porDia = useMemo(() => {
    const mapa = new Map<string, Controle[]>();
    for (const c of controles) {
      if (!c.data_evento) continue;
      const lista = mapa.get(c.data_evento) ?? [];
      lista.push(c);
      mapa.set(c.data_evento, lista);
    }
    return mapa;
  }, [controles]);

  const primeiroDiaSemana = new Date(ano, mes, 1).getDay();
  const diasNoMes = new Date(ano, mes + 1, 0).getDate();

  const celulas: (number | null)[] = [
    ...Array(primeiroDiaSemana).fill(null),
    ...Array.from({ length: diasNoMes }, (_, i) => i + 1),
  ];
  while (celulas.length % 7 !== 0) celulas.push(null);

  function mudarMes(delta: number) {
    let novoMes = mes + delta;
    let novoAno = ano;
    if (novoMes < 0) {
      novoMes = 11;
      novoAno -= 1;
    } else if (novoMes > 11) {
      novoMes = 0;
      novoAno += 1;
    }
    setMes(novoMes);
    setAno(novoAno);
  }

  return (
    <div className="rounded-xl border border-border bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => mudarMes(-1)}
          className="h-8 rounded-lg border border-border px-3 font-body text-sm text-fg hover:border-primary hover:text-primary"
        >
          ‹
        </button>
        <h3 className="font-heading text-sm font-semibold text-fg">
          {MESES[mes]} {ano}
        </h3>
        <button
          type="button"
          onClick={() => mudarMes(1)}
          className="h-8 rounded-lg border border-border px-3 font-body text-sm text-fg hover:border-primary hover:text-primary"
        >
          ›
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1">
        {DIAS_SEMANA.map((d, i) => (
          <div
            key={i}
            className="py-1 text-center font-body text-[11px] font-semibold uppercase text-muted"
          >
            {d}
          </div>
        ))}
        {celulas.map((dia, i) => {
          if (dia === null) return <div key={i} className="min-h-[5.5rem]" />;
          const iso = `${ano}-${String(mes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
          const itens = porDia.get(iso) ?? [];
          const ehHoje = iso === hoje;
          return (
            <div
              key={i}
              className={`min-h-[5.5rem] rounded-lg border p-1 ${ehHoje ? "border-primary bg-primary/5" : "border-border/60"}`}
            >
              <p
                className={`mb-1 font-body text-[11px] font-semibold ${ehHoje ? "text-primary" : "text-muted"}`}
              >
                {dia}
              </p>
              <div className="flex flex-col gap-0.5">
                {itens.slice(0, 3).map((c) => {
                  const urgencia = urgenciaDoControle(c.data_evento, c.status);
                  const cls = urgencia
                    ? FAIXA_BADGE_CLASS[urgencia.faixa]
                    : "bg-slate-100 text-slate-600 border-slate-300";
                  return (
                    <Link
                      key={c.id}
                      href={`/dashboard/controles/${c.id}/editar?tipo=prazos_inss`}
                      title={c.descricao}
                      className={`truncate rounded border px-1 font-body text-[10px] font-medium ${cls}`}
                    >
                      {c.cliente_nome ?? c.descricao}
                    </Link>
                  );
                })}
                {itens.length > 3 && (
                  <p className="font-body text-[10px] text-muted">
                    +{itens.length - 3} mais
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
