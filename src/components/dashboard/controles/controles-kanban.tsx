"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  updateStatusControleAction,
  adiarControleAction,
  reatribuirControleAction,
} from "@/lib/controles-actions";
import {
  urgenciaDoControle,
  faixaLabel,
  FAIXA_BADGE_CLASS,
} from "@/lib/controles-urgencia";
import type { Controle, UsuarioOption } from "@/lib/controles-types";

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

interface ColunaDef {
  key: string;
  titulo: string;
  corHeader: string;
}

const COLUNAS: ColunaDef[] = [
  { key: "vencidos", titulo: "Vencidos", corHeader: "bg-red-50 text-red-700" },
  {
    key: "exigencia",
    titulo: "Exigências",
    corHeader: "bg-amber-50 text-amber-700",
  },
  {
    key: "recurso",
    titulo: "Recursos",
    corHeader: "bg-blue-50 text-blue-700",
  },
  {
    key: "outros",
    titulo: "Outros / sem tipo",
    corHeader: "bg-slate-50 text-slate-600",
  },
];

function colunaDoControle(c: Controle): string {
  const urgencia = urgenciaDoControle(c.data_evento, c.status);
  if (urgencia && urgencia.dias < 0) return "vencidos";
  const tipoReq = (c.dados?.tipo_requerimento as string | null) ?? null;
  if (tipoReq === "exigencia") return "exigencia";
  if (tipoReq === "recurso") return "recurso";
  return "outros";
}

function AdiarPopover({
  controle,
  onClose,
}: {
  controle: Controle;
  onClose: () => void;
}) {
  const router = useRouter();
  const [data, setData] = useState(controle.data_evento ?? "");
  const [pending, startTransition] = useTransition();
  const [erro, setErro] = useState<string | null>(null);

  return (
    <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-border bg-slate-50 p-2">
      <input
        type="date"
        value={data}
        onChange={(e) => setData(e.target.value)}
        className="h-8 flex-1 rounded border border-border bg-white px-2 font-body text-xs text-fg outline-none focus:border-primary"
      />
      <button
        type="button"
        disabled={pending || !data}
        onClick={() =>
          startTransition(async () => {
            const res = await adiarControleAction(controle.id, data);
            if (res?.error) {
              setErro(res.error);
              return;
            }
            onClose();
            router.refresh();
          })
        }
        className="h-8 rounded bg-primary px-2.5 font-body text-xs font-semibold text-white disabled:opacity-50"
      >
        Aplicar
      </button>
      <button
        type="button"
        onClick={onClose}
        className="h-8 rounded border border-border px-2 font-body text-xs text-muted"
      >
        ✕
      </button>
      {erro && <p className="font-body text-xs text-red-600">{erro}</p>}
    </div>
  );
}

function ReatribuirPopover({
  controle,
  usuarios,
  onClose,
}: {
  controle: Controle;
  usuarios: UsuarioOption[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [valor, setValor] = useState(controle.responsavel_id ?? "");
  const [pending, startTransition] = useTransition();
  const [erro, setErro] = useState<string | null>(null);

  return (
    <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-border bg-slate-50 p-2">
      <select
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        className="h-8 flex-1 rounded border border-border bg-white px-2 font-body text-xs text-fg outline-none focus:border-primary"
      >
        <option value="">— Nenhum —</option>
        {usuarios.map((u) => (
          <option key={u.id} value={u.id}>
            {u.nome}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await reatribuirControleAction(
              controle.id,
              valor || null
            );
            if (res?.error) {
              setErro(res.error);
              return;
            }
            onClose();
            router.refresh();
          })
        }
        className="h-8 rounded bg-primary px-2.5 font-body text-xs font-semibold text-white disabled:opacity-50"
      >
        Aplicar
      </button>
      <button
        type="button"
        onClick={onClose}
        className="h-8 rounded border border-border px-2 font-body text-xs text-muted"
      >
        ✕
      </button>
      {erro && <p className="font-body text-xs text-red-600">{erro}</p>}
    </div>
  );
}

function Card({
  controle,
  usuarios,
  isAdmin,
}: {
  controle: Controle;
  usuarios: UsuarioOption[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [popover, setPopover] = useState<"adiar" | "reatribuir" | null>(null);
  const urgencia = urgenciaDoControle(controle.data_evento, controle.status);
  const tipoReq = (controle.dados?.tipo_requerimento as string | null) ?? null;
  const numero = (controle.dados?.numero_requerimento as string | null) ?? null;

  return (
    <div className="rounded-lg border border-border bg-white p-3 shadow-sm space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-body text-xs font-semibold text-fg">
          {formatDate(controle.data_evento)}
        </span>
        {urgencia && (
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 font-body text-[10px] font-bold ${FAIXA_BADGE_CLASS[urgencia.faixa]}`}
          >
            {faixaLabel(urgencia.dias, urgencia.faixa)}
          </span>
        )}
      </div>

      <Link
        href={`/dashboard/controles/${controle.id}/editar?tipo=prazos_inss`}
        className="block font-body text-sm text-fg hover:text-primary transition-colors line-clamp-2"
      >
        {controle.descricao}
      </Link>

      <div className="flex flex-wrap items-center gap-1 font-body text-xs text-muted">
        {controle.cliente_nome && (
          <span className="font-semibold text-primary">
            {controle.cliente_nome}
          </span>
        )}
        {numero && <span>Req. {numero}</span>}
        {tipoReq && tipoReq !== "outro" && (
          <span className="rounded bg-slate-100 px-1.5 py-0.5">
            {tipoReq === "exigencia" ? "Exigência" : "Recurso"}
          </span>
        )}
        {controle.responsavel_login && (
          <span>{controle.responsavel_login}</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              await updateStatusControleAction(controle.id, "concluido");
              router.refresh();
            })
          }
          className="h-7 rounded-md bg-emerald-50 border border-emerald-200 px-2 font-body text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
        >
          ✓ Concluir
        </button>
        <button
          type="button"
          onClick={() => setPopover(popover === "adiar" ? null : "adiar")}
          className="h-7 rounded-md border border-border bg-white px-2 font-body text-[11px] font-semibold text-fg hover:border-primary hover:text-primary"
        >
          Adiar
        </button>
        {isAdmin && (
          <button
            type="button"
            onClick={() =>
              setPopover(popover === "reatribuir" ? null : "reatribuir")
            }
            className="h-7 rounded-md border border-border bg-white px-2 font-body text-[11px] font-semibold text-fg hover:border-primary hover:text-primary"
          >
            Reatribuir
          </button>
        )}
      </div>

      {popover === "adiar" && (
        <AdiarPopover controle={controle} onClose={() => setPopover(null)} />
      )}
      {popover === "reatribuir" && (
        <ReatribuirPopover
          controle={controle}
          usuarios={usuarios}
          onClose={() => setPopover(null)}
        />
      )}
    </div>
  );
}

interface Props {
  controles: Controle[];
  usuarios: UsuarioOption[];
  isAdmin: boolean;
}

export default function ControlesKanban({
  controles,
  usuarios,
  isAdmin,
}: Props) {
  const pendentes = controles.filter((c) => c.status === "pendente");

  const porColuna = new Map<string, Controle[]>(
    COLUNAS.map((c) => [c.key, [] as Controle[]])
  );
  for (const c of pendentes) {
    porColuna.get(colunaDoControle(c))!.push(c);
  }
  for (const lista of porColuna.values()) {
    lista.sort((a, b) =>
      (a.data_evento ?? "9999").localeCompare(b.data_evento ?? "9999")
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
      {COLUNAS.map((coluna) => {
        const itens = porColuna.get(coluna.key) ?? [];
        return (
          <div key={coluna.key} className="flex flex-col gap-2">
            <div
              className={`flex items-center justify-between rounded-lg px-3 py-2 ${coluna.corHeader}`}
            >
              <span className="font-heading text-sm font-semibold">
                {coluna.titulo}
              </span>
              <span className="font-body text-xs font-bold">
                {itens.length}
              </span>
            </div>
            <div className="flex flex-col gap-2 min-h-[4rem]">
              {itens.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center font-body text-xs text-muted">
                  Nada aqui.
                </p>
              ) : (
                itens.map((c) => (
                  <Card
                    key={c.id}
                    controle={c}
                    usuarios={usuarios}
                    isAdmin={isAdmin}
                  />
                ))
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
