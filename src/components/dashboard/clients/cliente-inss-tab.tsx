"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Processo } from "@/lib/processos-db";
import type { Controle } from "@/lib/controles-types";
import type { HistoricoRegistro } from "@/lib/processo-full-db";
import type { Compromisso } from "@/lib/compromissos-db";
import {
  montarTimelineInss,
  type CategoriaTimelineInss,
} from "@/lib/cliente-inss-timeline";
import { createHistoricoRegistroAction } from "@/lib/processo-full-actions";
import DadoMascarado from "./dado-mascarado";
import { ClipboardListIcon, PlusIcon } from "@/components/icons";

const ITENS_POR_PAGINA = 10;

/** Paginação simples do Histórico — sem seletor de tamanho de página (lista
 * já é só leitura, não precisa do controle completo de financeiro-content.tsx). */
function PaginacaoHistorico({
  pagina,
  total,
  onPagina,
}: {
  pagina: number;
  total: number;
  onPagina: (p: number) => void;
}) {
  const totalPaginas = Math.max(1, Math.ceil(total / ITENS_POR_PAGINA));
  if (totalPaginas <= 1) return null;

  function pageWindow(): (number | "…")[] {
    if (totalPaginas <= 7)
      return Array.from({ length: totalPaginas }, (_, i) => i + 1);
    const left = Math.max(2, pagina - 2);
    const right = Math.min(totalPaginas - 1, pagina + 2);
    const acc: (number | "…")[] = [1];
    if (left > 2) acc.push("…");
    for (let i = left; i <= right; i++) acc.push(i);
    if (right < totalPaginas - 1) acc.push("…");
    acc.push(totalPaginas);
    return acc;
  }

  return (
    <div className="flex items-center justify-center gap-1 pt-1">
      <button
        onClick={() => onPagina(Math.max(1, pagina - 1))}
        disabled={pagina === 1}
        className="flex h-7 w-7 items-center justify-center rounded border border-border font-body text-sm text-muted transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
      >
        ‹
      </button>
      {pageWindow().map((n, i) =>
        n === "…" ? (
          <span
            key={`ellipsis-${i}`}
            className="flex h-7 w-7 items-center justify-center font-body text-xs text-muted"
          >
            …
          </span>
        ) : (
          <button
            key={n}
            onClick={() => onPagina(n)}
            className={`flex h-7 w-7 items-center justify-center rounded font-body text-xs transition-colors ${
              pagina === n
                ? "bg-primary font-semibold text-white"
                : "border border-border text-muted hover:border-primary hover:text-primary"
            }`}
          >
            {n}
          </button>
        )
      )}
      <button
        onClick={() => onPagina(Math.min(totalPaginas, pagina + 1))}
        disabled={pagina === totalPaginas}
        className="flex h-7 w-7 items-center justify-center rounded border border-border font-body text-sm text-muted transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
      >
        ›
      </button>
    </div>
  );
}

const CATEGORIA_META: Record<
  CategoriaTimelineInss,
  { label: string; cls: string }
> = {
  processo: { label: "Processo", cls: "bg-primary/10 text-primary" },
  exigencia: { label: "Exigência", cls: "bg-amber-50 text-amber-700" },
  recurso: { label: "Recurso", cls: "bg-blue-50 text-blue-700" },
  controle: { label: "Controle", cls: "bg-slate-100 text-slate-600" },
  despacho: { label: "Despacho INSS", cls: "bg-indigo-50 text-indigo-700" },
  nota: { label: "Nota interna", cls: "bg-emerald-50 text-emerald-700" },
  compromisso: { label: "Agenda", cls: "bg-violet-50 text-violet-700" },
};

const inputCls =
  "w-full h-10 rounded-lg border border-border bg-white px-3 font-body text-sm text-fg placeholder:text-slate-400 outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-blue-100";
const labelCls = "block font-body text-sm font-semibold text-fg mb-1.5";
const selectCls =
  "w-full h-10 cursor-pointer rounded-lg border border-border bg-white px-3 font-body text-sm text-fg outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-blue-100";

function NovoRegistroInss({
  clienteId,
  processos,
  onClose,
}: {
  clienteId: string;
  processos: Processo[];
  onClose: () => void;
}) {
  const [tipo, setTipo] = useState<"Despacho INSS" | "Nota interna">(
    "Despacho INSS"
  );
  const [texto, setTexto] = useState("");
  const [dataReferencia, setDataReferencia] = useState("");
  const [processoId, setProcessoId] = useState(
    processos.length === 1 ? processos[0].id : ""
  );
  const [erro, setErro] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  if (processos.length === 0) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
        <p className="font-body text-sm text-amber-800">
          Este cliente ainda não tem processo cadastrado. Cadastre um processo
          antes de adicionar despachos ou notas internas aqui.
        </p>
        <button
          onClick={onClose}
          className="mt-2 font-body text-sm font-semibold text-primary hover:underline"
        >
          Fechar
        </button>
      </div>
    );
  }

  function salvar() {
    setErro(null);
    if (!texto.trim()) {
      setErro("O texto é obrigatório.");
      return;
    }
    if (!processoId) {
      setErro("Selecione o processo.");
      return;
    }
    startTransition(async () => {
      const r = await createHistoricoRegistroAction({
        processoId,
        clientId: clienteId,
        texto: texto.trim(),
        tipo,
        dataReferencia: dataReferencia || null,
        situacao: null,
        destaque: false,
      });
      if (r.error) {
        setErro(r.error);
        return;
      }
      router.refresh();
      onClose();
    });
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-white p-4 shadow-sm">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Tipo</label>
          <select
            value={tipo}
            onChange={(e) => setTipo(e.target.value as typeof tipo)}
            className={selectCls}
          >
            <option value="Despacho INSS">Despacho INSS</option>
            <option value="Nota interna">Nota interna</option>
          </select>
        </div>
        {processos.length > 1 && (
          <div>
            <label className={labelCls}>Processo</label>
            <select
              value={processoId}
              onChange={(e) => setProcessoId(e.target.value)}
              className={selectCls}
            >
              <option value="">— Selecione —</option>
              {processos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.tipo_acao}
                  {p.numero ? ` — ${p.numero}` : ""}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className={labelCls}>Data (opcional)</label>
          <input
            type="date"
            value={dataReferencia}
            onChange={(e) => setDataReferencia(e.target.value)}
            className={inputCls}
          />
        </div>
      </div>
      <div>
        <label className={labelCls}>Texto *</label>
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={3}
          placeholder={
            tipo === "Despacho INSS"
              ? "Conteúdo do despacho do INSS…"
              : "Nota interna sobre o caso…"
          }
          className="w-full resize-none rounded-lg border border-border bg-white p-3 font-body text-sm text-fg placeholder:text-slate-400 outline-none focus:border-primary focus:ring-2 focus:ring-blue-100"
        />
      </div>
      {erro && <p className="font-body text-sm text-red-600">{erro}</p>}
      <div className="flex justify-end gap-3">
        <button
          onClick={onClose}
          className="rounded-lg border border-slate-200 px-4 py-2 font-body text-sm text-slate-600 transition-colors hover:bg-slate-50"
        >
          Cancelar
        </button>
        <button
          onClick={salvar}
          disabled={isPending}
          className="rounded-lg bg-primary px-5 py-2 font-body text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
        >
          {isPending ? "Salvando…" : "Salvar"}
        </button>
      </div>
    </div>
  );
}

export default function ClienteInssTab({
  clienteId,
  cpfMascarado,
  telefoneMascarado,
  emailMascarado,
  processos,
  controles,
  historico,
  compromissos,
}: {
  clienteId: string;
  cpfMascarado: string | null;
  telefoneMascarado: string | null;
  emailMascarado: string | null;
  processos: Processo[];
  controles: Controle[];
  historico: HistoricoRegistro[];
  compromissos: Compromisso[];
}) {
  const [mostrarForm, setMostrarForm] = useState(false);
  const [pagina, setPagina] = useState(1);
  const itens = useMemo(
    () => montarTimelineInss({ processos, controles, historico, compromissos }),
    [processos, controles, historico, compromissos]
  );
  const totalPaginas = Math.max(1, Math.ceil(itens.length / ITENS_POR_PAGINA));
  // Clampa direto no render (sem efeito) — se a lista encolher (ex.: filtro
  // futuro) e a página guardada não existir mais, cai na última válida.
  const paginaAtual = Math.min(pagina, totalPaginas);
  const itensPagina = itens.slice(
    (paginaAtual - 1) * ITENS_POR_PAGINA,
    paginaAtual * ITENS_POR_PAGINA
  );

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-5">
        <div className="mb-3 flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-white font-body text-[10px] font-bold">
            INSS
          </span>
          <h3 className="font-heading text-sm font-bold text-fg">
            Linha do tempo previdenciária
          </h3>
        </div>
        <p className="font-body text-xs text-muted mb-3">
          Tudo agrupado pelo CPF deste cliente: processos/requerimentos,
          exigências, despachos do INSS, notas internas e compromissos da
          agenda. CPF, telefone e e-mail aparecem mascarados por padrão —
          revelar registra quem viu e quando.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 font-body text-sm">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">
              CPF/CNPJ
            </p>
            <DadoMascarado
              clienteId={clienteId}
              campo="doc"
              valorMascarado={cpfMascarado}
            />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">
              Telefone
            </p>
            <DadoMascarado
              clienteId={clienteId}
              campo="phone"
              valorMascarado={telefoneMascarado}
            />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">
              E-mail
            </p>
            <DadoMascarado
              clienteId={clienteId}
              campo="email"
              valorMascarado={emailMascarado}
            />
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <h3 className="font-heading text-sm font-bold text-fg">
          Histórico ({itens.length})
        </h3>
        {!mostrarForm && (
          <button
            onClick={() => setMostrarForm(true)}
            className="flex items-center gap-1.5 rounded-lg bg-cta px-3 py-1.5 font-body text-xs font-semibold text-white hover:bg-cta-hover"
          >
            <PlusIcon className="h-3.5 w-3.5" />
            Adicionar manualmente
          </button>
        )}
      </div>

      {mostrarForm && (
        <NovoRegistroInss
          clienteId={clienteId}
          processos={processos}
          onClose={() => setMostrarForm(false)}
        />
      )}

      {itens.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-white py-12 text-center">
          <ClipboardListIcon className="h-8 w-8 text-slate-300" />
          <p className="font-body text-sm text-muted">
            Nenhum registro ainda neste cliente.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {itensPagina.map((item) => {
            const meta = CATEGORIA_META[item.categoria];
            const conteudo = (
              <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-white p-3 transition-colors hover:bg-slate-50">
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 font-body text-[11px] font-semibold ${meta.cls}`}
                    >
                      {meta.label}
                    </span>
                    {item.dataLabel && (
                      <span className="font-body text-xs text-muted">
                        {item.dataLabel}
                      </span>
                    )}
                  </div>
                  <p className="font-body text-sm font-semibold text-fg truncate">
                    {item.titulo}
                  </p>
                  {item.descricao && (
                    <p className="font-body text-xs text-muted">
                      {item.descricao}
                    </p>
                  )}
                </div>
              </div>
            );
            return (
              <li key={item.id}>
                {item.href ? (
                  <Link href={item.href}>{conteudo}</Link>
                ) : (
                  conteudo
                )}
              </li>
            );
          })}
        </ul>
      )}

      <PaginacaoHistorico
        pagina={paginaAtual}
        total={itens.length}
        onPagina={setPagina}
      />
    </div>
  );
}
