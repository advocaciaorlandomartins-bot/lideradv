"use client";

import { useMemo, useState, useTransition } from "react";
import type { ClienteOption } from "@/lib/controles-types";
import {
  calcularJurosSimples,
  calcularJurosCompostos,
  calcularHonorarioPercentual,
  calcularHonorarioFixo,
  calcularHonorarioExito,
  type HonorarioResultado,
  type JurosResultado,
} from "@/lib/calculos-financeiros";
import { salvarCalculoFinanceiroAction } from "@/lib/calculos-financeiros-actions";
import type { TipoCalculoFinanceiro } from "@/lib/calculos-financeiros-db";
import { CalculatorIcon } from "@/components/icons";

const inputCls =
  "w-full h-10 rounded-lg border border-border bg-white px-3 font-body text-sm text-fg placeholder:text-slate-400 outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-blue-100";
const labelCls = "block font-body text-sm font-semibold text-fg mb-1.5";
const selectCls =
  "w-full h-10 cursor-pointer rounded-lg border border-border bg-white px-3 font-body text-sm text-fg outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-blue-100";

function num(v: string): number {
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function formatarBRL(v: number): string {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function ResultadoBox({
  formula,
  passos,
  resultado,
  parcelas,
}: {
  formula: string;
  passos: string[];
  resultado: number;
  parcelas?: { numero: number; valor: number }[];
}) {
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-3">
      <div>
        <p className="font-body text-xs font-semibold uppercase tracking-wide text-emerald-700">
          Fórmula
        </p>
        <p className="font-mono text-sm text-emerald-900">{formula}</p>
      </div>
      <div>
        <p className="font-body text-xs font-semibold uppercase tracking-wide text-emerald-700">
          Passo a passo
        </p>
        <ul className="mt-1 space-y-0.5 font-body text-sm text-emerald-900">
          {passos.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      </div>
      <div>
        <p className="font-body text-xs font-semibold uppercase tracking-wide text-emerald-700">
          Resultado
        </p>
        <p className="font-heading text-2xl font-bold text-emerald-800">
          {formatarBRL(resultado)}
        </p>
      </div>
      {parcelas && parcelas.length > 1 && (
        <div>
          <p className="font-body text-xs font-semibold uppercase tracking-wide text-emerald-700">
            Parcelas
          </p>
          <ul className="mt-1 grid grid-cols-2 gap-1 font-body text-sm text-emerald-900 sm:grid-cols-4">
            {parcelas.map((p) => (
              <li key={p.numero}>
                {p.numero}ª: {formatarBRL(p.valor)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function SalvarCalculo({
  clientes,
  podeSalvarNoCliente,
  tipo,
  entrada,
  resultado,
}: {
  clientes: ClienteOption[];
  podeSalvarNoCliente: boolean;
  tipo: TipoCalculoFinanceiro;
  entrada: Record<string, unknown>;
  resultado: Record<string, unknown>;
}) {
  const [clienteNome, setClienteNome] = useState("");
  const [clienteId, setClienteId] = useState("");
  const [showDrop, setShowDrop] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const matches = useMemo(() => {
    if (!clienteNome.trim() || clienteId) return [];
    const termo = clienteNome.trim().toLowerCase();
    return clientes
      .filter(
        (c) => c.nome.toLowerCase().includes(termo) || c.doc?.includes(termo)
      )
      .slice(0, 8);
  }, [clienteNome, clienteId, clientes]);

  function salvar(comCliente: boolean) {
    setErro(null);
    setFeedback(null);
    startTransition(async () => {
      const r = await salvarCalculoFinanceiroAction({
        clienteId: comCliente ? clienteId || null : null,
        tipo,
        entrada,
        resultado,
      });
      if (r.error) {
        setErro(r.error);
        return;
      }
      setFeedback(
        comCliente && clienteNome
          ? `Cálculo salvo na ficha de ${clienteNome}.`
          : "Cálculo salvo."
      );
    });
  }

  return (
    <div className="rounded-xl border border-border bg-white p-4 space-y-3">
      <p className="font-body text-sm font-semibold text-fg">
        Salvar este cálculo
      </p>
      {podeSalvarNoCliente && (
        <div className="relative">
          <label className={labelCls}>Na ficha do cliente (opcional)</label>
          <input
            type="text"
            value={clienteNome}
            onChange={(e) => {
              setClienteNome(e.target.value);
              if (clienteId) setClienteId("");
              setShowDrop(true);
            }}
            onFocus={() => setShowDrop(true)}
            onBlur={() => setTimeout(() => setShowDrop(false), 150)}
            placeholder="Pesquisar cliente por nome ou CPF/CNPJ..."
            autoComplete="off"
            className={inputCls}
          />
          {showDrop && matches.length > 0 && (
            <div className="absolute z-20 left-0 right-0 mt-1 max-h-52 overflow-y-auto rounded-lg border border-border bg-white shadow-lg">
              {matches.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onMouseDown={() => {
                    setClienteId(c.id);
                    setClienteNome(c.nome);
                    setShowDrop(false);
                  }}
                  className="w-full text-left px-3 py-2 font-body text-sm text-fg hover:bg-slate-50 border-b border-border/50 last:border-0"
                >
                  <span className="font-medium">{c.nome}</span>
                  {c.doc && (
                    <span className="ml-2 text-muted text-xs">{c.doc}</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {podeSalvarNoCliente && (
          <button
            type="button"
            onClick={() => salvar(true)}
            disabled={isPending || !clienteId}
            className="rounded-lg bg-primary px-4 py-2 font-body text-sm font-semibold text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
          >
            {isPending ? "Salvando…" : "Salvar na ficha do cliente"}
          </button>
        )}
        <button
          type="button"
          onClick={() => salvar(false)}
          disabled={isPending}
          className="rounded-lg border border-border px-4 py-2 font-body text-sm font-semibold text-fg transition-colors hover:bg-slate-50 disabled:opacity-50"
        >
          Salvar sem vincular a um cliente
        </button>
      </div>
      {feedback && (
        <p className="font-body text-sm text-emerald-700">{feedback}</p>
      )}
      {erro && <p className="font-body text-sm text-red-600">{erro}</p>}
    </div>
  );
}

function JurosCalculadora({
  clientes,
  podeSalvarNoCliente,
}: {
  clientes: ClienteOption[];
  podeSalvarNoCliente: boolean;
}) {
  const [modo, setModo] = useState<"simples" | "compostos">("simples");
  const [capital, setCapital] = useState("1000");
  const [taxa, setTaxa] = useState("2");
  const [periodos, setPeriodos] = useState("5");

  const resultado: JurosResultado = useMemo(() => {
    const input = {
      capital: num(capital),
      taxaPercentual: num(taxa),
      periodos: num(periodos),
    };
    return modo === "simples"
      ? calcularJurosSimples(input)
      : calcularJurosCompostos(input);
  }, [modo, capital, taxa, periodos]);

  return (
    <div className="space-y-4">
      <div>
        <label className={labelCls}>Tipo de juros</label>
        <select
          value={modo}
          onChange={(e) => setModo(e.target.value as typeof modo)}
          className={selectCls}
        >
          <option value="simples">Juros simples</option>
          <option value="compostos">Juros compostos</option>
        </select>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className={labelCls}>Capital (R$)</label>
          <input
            type="text"
            value={capital}
            onChange={(e) => setCapital(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>Taxa por período (%)</label>
          <input
            type="text"
            value={taxa}
            onChange={(e) => setTaxa(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>Número de períodos</label>
          <input
            type="text"
            value={periodos}
            onChange={(e) => setPeriodos(e.target.value)}
            className={inputCls}
          />
        </div>
      </div>

      <ResultadoBox
        formula={resultado.formula}
        passos={resultado.passos}
        resultado={resultado.resultado}
      />

      <SalvarCalculo
        clientes={clientes}
        podeSalvarNoCliente={podeSalvarNoCliente}
        tipo={modo === "simples" ? "juros_simples" : "juros_compostos"}
        entrada={{
          capital: num(capital),
          taxaPercentual: num(taxa),
          periodos: num(periodos),
        }}
        resultado={{ ...resultado }}
      />
    </div>
  );
}

function HonorariosCalculadora({
  clientes,
  podeSalvarNoCliente,
}: {
  clientes: ClienteOption[];
  podeSalvarNoCliente: boolean;
}) {
  const [tipoHonorario, setTipoHonorario] = useState<
    "percentual" | "fixo" | "exito"
  >("percentual");
  const [valor, setValor] = useState("50000");
  const [percentual, setPercentual] = useState("30");
  const [numParcelas, setNumParcelas] = useState("1");

  const resultado: HonorarioResultado = useMemo(() => {
    const parcelas = Math.max(1, Math.round(num(numParcelas)) || 1);
    if (tipoHonorario === "percentual")
      return calcularHonorarioPercentual({
        valorBase: num(valor),
        percentual: num(percentual),
        numParcelas: parcelas,
      });
    if (tipoHonorario === "fixo")
      return calcularHonorarioFixo({
        valorFixo: num(valor),
        numParcelas: parcelas,
      });
    return calcularHonorarioExito({
      valorExito: num(valor),
      percentual: num(percentual),
      numParcelas: parcelas,
    });
  }, [tipoHonorario, valor, percentual, numParcelas]);

  const tipoCalculo: TipoCalculoFinanceiro =
    tipoHonorario === "percentual"
      ? "honorario_percentual"
      : tipoHonorario === "fixo"
        ? "honorario_fixo"
        : "honorario_exito";

  return (
    <div className="space-y-4">
      <div>
        <label className={labelCls}>Tipo de honorário</label>
        <select
          value={tipoHonorario}
          onChange={(e) =>
            setTipoHonorario(e.target.value as typeof tipoHonorario)
          }
          className={selectCls}
        >
          <option value="percentual">Percentual sobre valor</option>
          <option value="fixo">Valor fixo</option>
          <option value="exito">Êxito (percentual sobre valor obtido)</option>
        </select>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className={labelCls}>
            {tipoHonorario === "fixo"
              ? "Valor fixo (R$)"
              : tipoHonorario === "exito"
                ? "Valor obtido/êxito (R$)"
                : "Valor base (R$)"}
          </label>
          <input
            type="text"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            className={inputCls}
          />
        </div>
        {tipoHonorario !== "fixo" && (
          <div>
            <label className={labelCls}>Percentual (%)</label>
            <input
              type="text"
              value={percentual}
              onChange={(e) => setPercentual(e.target.value)}
              className={inputCls}
            />
          </div>
        )}
        <div>
          <label className={labelCls}>Número de parcelas</label>
          <input
            type="text"
            value={numParcelas}
            onChange={(e) => setNumParcelas(e.target.value)}
            className={inputCls}
          />
        </div>
      </div>

      <ResultadoBox
        formula={resultado.formula}
        passos={resultado.passos}
        resultado={resultado.resultado}
        parcelas={resultado.parcelas}
      />

      <SalvarCalculo
        clientes={clientes}
        podeSalvarNoCliente={podeSalvarNoCliente}
        tipo={tipoCalculo}
        entrada={{
          tipoHonorario,
          valor: num(valor),
          percentual: tipoHonorario !== "fixo" ? num(percentual) : null,
          numParcelas: Math.max(1, Math.round(num(numParcelas)) || 1),
        }}
        resultado={{ ...resultado }}
      />
    </div>
  );
}

export default function CalculadorasContent({
  clientes,
  podeSalvarNoCliente,
}: {
  clientes: ClienteOption[];
  podeSalvarNoCliente: boolean;
}) {
  const [grupo, setGrupo] = useState<"juros" | "honorarios">("juros");

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center gap-2">
          <CalculatorIcon className="h-6 w-6 text-primary" />
          <h1 className="font-heading text-2xl font-semibold text-fg">
            Calculadoras
          </h1>
        </div>
        <p className="mt-1 font-body text-sm text-muted">
          Juros simples e compostos, honorários (percentual, valor fixo e êxito,
          com parcelas).
        </p>
      </div>

      <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 font-body text-sm text-amber-800">
        Resultado de apoio — confira antes de usar. Não inclui cálculo
        previdenciário (CNIS, RMI, tempo de contribuição).
      </div>

      <div className="flex gap-1 rounded-xl border border-border bg-white p-1 shadow-sm w-fit">
        {(
          [
            { key: "juros", label: "Juros" },
            { key: "honorarios", label: "Honorários" },
          ] as const
        ).map((g) => (
          <button
            key={g.key}
            onClick={() => setGrupo(g.key)}
            className={`rounded-lg px-4 py-2 font-body text-sm font-semibold transition-all duration-150 ${
              grupo === g.key
                ? "bg-primary text-white shadow-sm"
                : "text-muted hover:bg-slate-50 hover:text-fg"
            }`}
          >
            {g.label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-border bg-white p-5 shadow-sm">
        {grupo === "juros" ? (
          <JurosCalculadora
            clientes={clientes}
            podeSalvarNoCliente={podeSalvarNoCliente}
          />
        ) : (
          <HonorariosCalculadora
            clientes={clientes}
            podeSalvarNoCliente={podeSalvarNoCliente}
          />
        )}
      </div>
    </div>
  );
}
