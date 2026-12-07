"use client";

import { useActionState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  salvarConfigPrazoInssAction,
  type ConfigPrazoInssActionState,
} from "@/lib/prazos-inss-actions";
import type { ConfigPrazoInss } from "@/lib/prazos-inss-db";

const inputCls =
  "w-full h-10 rounded-lg border border-border bg-white px-3 font-body text-sm text-fg placeholder:text-slate-400 outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-blue-100";
const labelCls = "block font-body text-sm font-semibold text-fg mb-1.5";
const selectCls =
  "w-full h-10 cursor-pointer rounded-lg border border-border bg-white px-3 font-body text-sm text-fg outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-blue-100";

const TIPO_LABEL: Record<string, string> = {
  exigencia: "Exigência",
  recurso: "Recurso",
};

function ConfigForm({ config }: { config: ConfigPrazoInss }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<
    ConfigPrazoInssActionState,
    FormData
  >(salvarConfigPrazoInssAction, null);
  const justSubmitted = useRef(false);

  useEffect(() => {
    if (!justSubmitted.current) return;
    justSubmitted.current = false;
    if (!state?.error) router.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const configurado = config.dias != null && config.modo != null;

  return (
    <form
      action={formAction}
      onSubmit={() => {
        justSubmitted.current = true;
      }}
      className="rounded-xl border border-border bg-white p-5 space-y-4"
    >
      <input
        type="hidden"
        name="tipo_requerimento"
        value={config.tipo_requerimento}
      />
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-heading text-sm font-semibold text-fg">
          {TIPO_LABEL[config.tipo_requerimento] ?? config.tipo_requerimento}
        </h3>
        {configurado ? (
          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-body text-xs font-semibold text-emerald-700">
            Configurado
          </span>
        ) : (
          <span className="rounded-full bg-amber-50 px-2.5 py-0.5 font-body text-xs font-semibold text-amber-700">
            Não configurado — confira o prazo no INSS
          </span>
        )}
      </div>

      {state?.error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 font-body text-xs text-red-700">
          {state.error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Dias</label>
          <input
            type="number"
            name="dias"
            min={1}
            step={1}
            placeholder="Ex: 15"
            defaultValue={config.dias ?? ""}
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>Forma de contagem</label>
          <select
            name="modo"
            defaultValue={config.modo ?? ""}
            className={selectCls}
          >
            <option value="">— Selecione —</option>
            <option value="uteis">Dias úteis</option>
            <option value="corridos">Dias corridos</option>
          </select>
        </div>
      </div>

      <p className="font-body text-xs text-muted">
        Deixe os dois campos vazios e salve para remover o padrão — a
        calculadora volta a exigir digitar manualmente. Nenhum prazo é inventado
        aqui: confirme no INSS/CRPS antes de preencher.
      </p>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={pending}
          className="h-10 rounded-lg bg-primary px-6 font-body text-sm font-semibold text-white transition-colors hover:bg-primary/90 disabled:opacity-60 cursor-pointer"
        >
          {pending ? "Salvando…" : "Salvar"}
        </button>
      </div>
    </form>
  );
}

interface Props {
  config: ConfigPrazoInss[];
}

export default function PrazosInssTab({ config }: Props) {
  return (
    <div className="max-w-3xl space-y-4">
      <p className="font-body text-sm text-muted">
        Prazo padrão para novos requerimentos do INSS, usado para pré-preencher
        a calculadora de prazo fatal em Controles → Prazos do INSS. Confirme a
        base legal de cada prazo antes de preencher — a revisão humana é
        obrigatória.
      </p>
      {config.map((c) => (
        <ConfigForm key={c.tipo_requerimento} config={c} />
      ))}
    </div>
  );
}
