"use client";

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import {
  criarFeriadoLocalAction,
  removerFeriadoAction,
  type FeriadoActionState,
} from "@/lib/feriados-actions";
import type { Feriado } from "@/lib/feriados-db";

const inputCls =
  "w-full h-10 rounded-lg border border-border bg-white px-3 font-body text-sm text-fg placeholder:text-slate-400 outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-blue-100";
const labelCls = "block font-body text-sm font-semibold text-fg mb-1.5";
const selectCls =
  "w-full h-10 cursor-pointer rounded-lg border border-border bg-white px-3 font-body text-sm text-fg outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-blue-100";

const ABRANGENCIA_LABEL: Record<Feriado["abrangencia"], string> = {
  nacional: "Nacional",
  federal: "Federal",
  estadual: "Estadual",
  municipal: "Municipal",
};

const ABRANGENCIA_BADGE_CLS: Record<Feriado["abrangencia"], string> = {
  nacional: "bg-blue-50 text-blue-700",
  federal: "bg-indigo-50 text-indigo-700",
  estadual: "bg-amber-50 text-amber-700",
  municipal: "bg-emerald-50 text-emerald-700",
};

function formatDataBr(iso: string) {
  const [ano, mes, dia] = iso.split("-");
  if (!ano || !mes || !dia) return iso;
  return `${dia}/${mes}/${ano}`;
}

interface Props {
  feriados: Feriado[];
}

export default function FeriadosTab({ feriados }: Props) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const justSubmitted = useRef(false);

  const [state, formAction, pending] = useActionState<
    FeriadoActionState,
    FormData
  >(criarFeriadoLocalAction, null);

  const [removerErro, setRemoverErro] = useState<string | null>(null);
  const [removendoId, setRemovendoId] = useState<string | null>(null);
  const [isPendingRemover, startTransition] = useTransition();

  // useActionState já retorna `null` na primeira renderização (antes de
  // qualquer submit), igual a um submit bem-sucedido (a action também
  // devolve `null` no sucesso) — por isso o reset/refresh só roda quando
  // `justSubmitted` confirma que uma submissão de fato aconteceu.
  useEffect(() => {
    if (!justSubmitted.current) return;
    justSubmitted.current = false;
    if (!state?.error) {
      formRef.current?.reset();
      router.refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  function handleRemover(feriado: Feriado) {
    if (
      !confirm(
        `Remover o feriado "${feriado.nome}" (${formatDataBr(feriado.data)})?`
      )
    )
      return;
    setRemoverErro(null);
    setRemovendoId(feriado.id);
    startTransition(async () => {
      const res = await removerFeriadoAction(feriado.id);
      setRemovendoId(null);
      if (res?.error) {
        setRemoverErro(res.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="max-w-3xl space-y-4">
      {/* ── Lista ── */}
      <div className="rounded-xl border border-border bg-white p-5">
        <h2 className="font-heading text-sm font-semibold text-fg mb-1">
          Feriados cadastrados
        </h2>
        <p className="font-body text-xs text-muted mb-4">
          Feriados nacionais vêm de uma base padrão e não podem ser removidos
          por aqui. Cadastre abaixo os feriados estaduais/municipais do seu
          escritório — eles entram automaticamente no cálculo de prazos.
        </p>

        {removerErro && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 font-body text-sm text-red-700">
            {removerErro}
          </div>
        )}

        {feriados.length === 0 ? (
          <p className="font-body text-sm text-muted">
            Nenhum feriado cadastrado.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {feriados.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-body text-sm font-semibold text-fg whitespace-nowrap">
                    {formatDataBr(f.data)}
                  </span>
                  <span className="font-body text-sm text-fg truncate">
                    {f.nome}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-body text-xs font-semibold whitespace-nowrap ${ABRANGENCIA_BADGE_CLS[f.abrangencia]}`}
                  >
                    {ABRANGENCIA_LABEL[f.abrangencia]}
                    {f.uf ? ` · ${f.uf}` : ""}
                    {f.municipio ? ` · ${f.municipio}` : ""}
                  </span>
                </div>

                {f.origem === "manual" ? (
                  <button
                    type="button"
                    onClick={() => handleRemover(f)}
                    disabled={isPendingRemover && removendoId === f.id}
                    className="flex-shrink-0 rounded-lg border border-red-100 bg-red-50 px-2.5 py-1 font-body text-xs font-semibold text-red-600 transition-colors hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                  >
                    Remover
                  </button>
                ) : (
                  <span className="flex-shrink-0 font-body text-xs text-muted">
                    Padrão
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Novo feriado local ── */}
      <form
        ref={formRef}
        action={formAction}
        onSubmit={() => {
          justSubmitted.current = true;
        }}
        className="rounded-xl border border-border bg-white p-5 space-y-4"
      >
        <h2 className="font-heading text-sm font-semibold text-fg">
          Novo feriado local
        </h2>

        {state?.error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 font-body text-sm text-red-700">
            {state.error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls}>
              Data <span className="text-red-500">*</span>
            </label>
            <input type="date" name="data" required className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>
              Nome <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              name="nome"
              required
              placeholder="Ex: Aniversário da cidade"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>
              Abrangência <span className="text-red-500">*</span>
            </label>
            <select
              name="abrangencia"
              required
              defaultValue=""
              className={selectCls}
            >
              <option value="" disabled>
                — Selecione —
              </option>
              <option value="estadual">Estadual</option>
              <option value="municipal">Municipal</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>UF</label>
            <input
              type="text"
              name="uf"
              onChange={(e) => {
                e.target.value = e.target.value.toUpperCase().slice(0, 2);
              }}
              maxLength={2}
              placeholder="AL"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Município</label>
            <input
              type="text"
              name="municipio"
              placeholder="Maceió"
              className={inputCls}
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={pending}
            className="h-10 rounded-lg bg-primary px-6 font-body text-sm font-semibold text-white transition-colors hover:bg-primary/90 disabled:opacity-60 cursor-pointer"
          >
            {pending ? "Adicionando…" : "Adicionar feriado"}
          </button>
        </div>
      </form>
    </div>
  );
}
