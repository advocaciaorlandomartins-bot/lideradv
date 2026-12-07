"use client";

import { useState } from "react";
import type { ResultadoPrazo, DiaCalculado } from "@/lib/prazos/calcular-prazo";

const inputCls =
  "w-full h-10 rounded-lg border border-border bg-white px-3 font-body text-sm text-fg outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-blue-100";
const labelCls = "block font-body text-sm font-semibold text-fg mb-1.5";
const selectCls =
  "w-full h-10 cursor-pointer rounded-lg border border-border bg-white px-3 font-body text-sm text-fg outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-blue-100";

const CHIP_COLORS: Record<DiaCalculado["tipo"], string> = {
  util: "bg-emerald-50 border-emerald-200 text-emerald-700",
  fimDeSemana: "bg-slate-100 border-slate-200 text-slate-500",
  feriado: "bg-amber-50 border-amber-300 text-amber-700",
  recesso: "bg-indigo-50 border-indigo-200 text-indigo-700",
  desconsiderado: "bg-red-50 border-red-300 text-red-700 line-through",
};

function formatarCurto(iso: string): string {
  const [, mes, dia] = iso.split("-");
  return `${dia}/${mes}`;
}

interface Props {
  // Escreve o dataFatal calculado direto no estado de Data (data_evento) do
  // formulário pai (setDataEvento) — em tipo='prazos', data_evento é a
  // data-limite; prazo_interno é só uma meta interna separada. Ver
  // controle-form.tsx.
  onAplicar: (dataFatal: string) => void;
  // Pré-preenche dias/modo a partir da config de Configurações → Prazos do
  // INSS (ver prazos-inss-db.ts) — null quando o escritório ainda não
  // configurou esse tipo de requerimento, caso em que o usuário digita na
  // mão, igual já funcionava antes desta config existir.
  diasPadrao?: number | null;
  modoPadrao?: "uteis" | "corridos" | null;
  avisoSemConfig?: string | null;
}

/**
 * Painel "Calcular prazo fatal" — fica dentro do bloco Data de
 * ControleForm, quando tipo === "prazos" ou "prazos_inss". Chama a API
 * server-side (/api/prazos/calcular) em vez de importar
 * calcularPrazo/getCalendario direto porque este é um client component e
 * getCalendario lê o banco.
 */
export default function CalcularPrazoPanel({
  onAplicar,
  diasPadrao,
  modoPadrao,
  avisoSemConfig,
}: Props) {
  const [inicio, setInicio] = useState("");
  const [dias, setDias] = useState(
    diasPadrao != null ? String(diasPadrao) : ""
  );
  const [modo, setModo] = useState<"uteis" | "corridos">(modoPadrao ?? "uteis");
  const [suspenderRecesso, setSuspenderRecesso] = useState(true);
  const [diasDesconsiderados, setDiasDesconsiderados] = useState<string[]>([]);
  const [resultado, setResultado] = useState<ResultadoPrazo | null>(null);
  const [verContagem, setVerContagem] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function calcular(desconsiderados: string[] = diasDesconsiderados) {
    const diasNum = Number(dias);
    if (!inicio || !Number.isInteger(diasNum) || diasNum < 0) {
      setErro("Informe início e dias (número inteiro ≥ 0).");
      return;
    }
    setCarregando(true);
    setErro(null);
    try {
      const res = await fetch("/api/prazos/calcular", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inicio,
          dias: diasNum,
          modo,
          suspenderRecesso,
          diasDesconsiderados: desconsiderados,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setErro(data?.erro ?? "Erro ao calcular o prazo.");
        setResultado(null);
        return;
      }
      const data: ResultadoPrazo = await res.json();
      setResultado(data);
      setDiasDesconsiderados(desconsiderados);
    } catch {
      setErro("Erro ao calcular o prazo.");
      setResultado(null);
    } finally {
      setCarregando(false);
    }
  }

  // "Ver contagem": clicar num dia alterna ele em diasDesconsiderados e
  // recalcula ao vivo, chamando a API de novo com a lista atualizada.
  function toggleDia(data: string) {
    const novos = diasDesconsiderados.includes(data)
      ? diasDesconsiderados.filter((d) => d !== data)
      : [...diasDesconsiderados, data];
    calcular(novos);
  }

  return (
    <div className="rounded-lg border border-border bg-slate-50 p-4 space-y-3">
      {avisoSemConfig && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 font-body text-xs text-amber-800">
          {avisoSemConfig}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Início da contagem</label>
          <input
            type="date"
            value={inicio}
            onChange={(e) => setInicio(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>Dias</label>
          <input
            type="number"
            min={0}
            value={dias}
            onChange={(e) => setDias(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>Modo</label>
          <select
            value={modo}
            onChange={(e) => setModo(e.target.value as "uteis" | "corridos")}
            className={selectCls}
          >
            <option value="uteis">Dias úteis</option>
            <option value="corridos">Dias corridos</option>
          </select>
        </div>
        <div className="flex items-end pb-1.5">
          <label className="flex items-center gap-2 font-body text-sm text-fg">
            <input
              type="checkbox"
              checked={suspenderRecesso}
              onChange={(e) => setSuspenderRecesso(e.target.checked)}
              className="h-4 w-4 rounded border-border"
            />
            Suspender no recesso forense (20/12–20/01)
          </label>
        </div>
      </div>

      {erro && (
        <p className="font-body text-xs font-semibold text-red-600">{erro}</p>
      )}

      <button
        type="button"
        onClick={() => calcular()}
        disabled={carregando}
        className="h-9 rounded-lg bg-primary px-4 font-body text-xs font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {carregando ? "Calculando..." : "Calcular"}
      </button>

      {resultado && (
        <div className="space-y-2 rounded-lg border border-border bg-white p-3">
          <p className="font-body text-sm text-fg">
            Prazo fatal:{" "}
            <strong className="text-primary">{resultado.dataFatal}</strong>
          </p>
          {resultado.motivoProrrogacao && (
            <p className="font-body text-xs text-amber-700">
              {resultado.motivoProrrogacao}
            </p>
          )}
          {resultado.avisos.length > 0 && (
            <ul className="space-y-1">
              {resultado.avisos.map((a, i) => (
                <li key={i} className="font-body text-xs text-amber-700">
                  ⚠ {a}
                </li>
              ))}
            </ul>
          )}

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onAplicar(resultado.dataFatal)}
              className="h-8 rounded-lg border border-primary px-3 font-body text-xs font-semibold text-primary hover:bg-primary/10"
            >
              Aplicar como data do prazo
            </button>
            <button
              type="button"
              onClick={() => setVerContagem((v) => !v)}
              className="font-body text-xs font-semibold text-muted underline"
            >
              {verContagem ? "Ocultar contagem" : "Ver contagem"}
            </button>
          </div>

          {verContagem && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {resultado.dias.map((d) => (
                <button
                  key={d.data}
                  type="button"
                  title={`${d.data} — ${d.tipo}${d.numero ? ` (dia ${d.numero})` : ""}`}
                  onClick={() => toggleDia(d.data)}
                  className={`rounded border px-1.5 py-1 font-body text-[10px] font-semibold ${CHIP_COLORS[d.tipo]}`}
                >
                  {formatarCurto(d.data)}
                  {d.numero ? ` (${d.numero})` : ""}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
