"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import type { ClientFull } from "@/lib/clients-db";
import type { Processo } from "@/lib/processos-db";
import type { ClientDebito, ClientAguardandoItem } from "@/lib/lancamentos-db";
import type { Documento } from "@/lib/documents-db";
import type { ModeloDocumento } from "@/lib/modelos-db";
import { checklistStatus, type ChecklistItem } from "@/lib/checklist-types";
import ChecklistManager from "../controladoria/checklist-manager";
import {
  toggleChecklistItemClienteViaProcessosAction,
  marcarTodosChecklistAction,
} from "@/lib/checklist";
import ChecklistBadge from "../checklist-badge";
import type {
  InboundEmailAddress,
  InboundEmail,
} from "@/lib/inbound-emails-db";
import {
  FolderOpenIcon,
  BanknotesIcon,
  CalendarIcon,
  ClockIcon,
  DocumentTextIcon,
  UsersIcon,
  MailIcon,
  PhoneIcon,
  MapPinIcon,
  CheckCircleIcon,
  CheckIcon,
  AlertIcon,
  PlusIcon,
  ArrowRightIcon,
  InboxArrowDownIcon,
  ClipboardListIcon,
} from "@/components/icons";
import ClientDebitsSection from "./client-debits-section";
import ClientAguardandoSection from "./client-aguardando-section";
import DocumentsSection from "../documents/documents-section";
import GerarDocumentoButton from "./gerar-documento-button";
import InboundEmailTab from "./inbound-email-tab";
import InssProcessarModal from "./inss-processar-modal";
import JudicialProcessarModal from "./judicial-processar-modal";
import ClienteInssTab from "./cliente-inss-tab";
import DadoMascarado from "./dado-mascarado";
import CalculosSalvosSection from "./calculos-salvos-section";
import { toggleBloquearMensagensAction } from "@/lib/client-actions";
import type { Controle } from "@/lib/controles-types";
import type { HistoricoRegistro } from "@/lib/processo-full-db";
import type { Compromisso } from "@/lib/compromissos-db";
import type { CalculoFinanceiroSalvo } from "@/lib/calculos-financeiros-db";
import type { AvisoCliente } from "@/lib/avisos-cliente";
import { darBaixaCompromissoAction } from "@/lib/compromissos-actions";
import { updateStatusControleAction } from "@/lib/controles-actions";
import { darBaixaTarefaProcessoAction } from "@/lib/processo-full-actions";

// ── Helpers ──────────────────────────────────────────────────

function formatCurrency(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function BloquearMensagensToggle({
  clientId,
  inicial,
  temTelefone,
}: {
  clientId: string;
  inicial: boolean;
  /** Nem o telefone do próprio cliente nem (se menor/incapaz) o do
   * responsável estão preenchidos — "Ativo" nesse estado é enganoso,
   * não existe número nenhum pra mandar mensagem. Achado real do
   * Orlando: achou que o toggle tinha ligado sozinho "pra todos", mas o
   * padrão é mesmo ativo por padrão (só bloqueia quem o escritório
   * decide bloquear) — o problema de verdade era a falta do telefone do
   * responsável cadastrado. */
  temTelefone: boolean;
}) {
  const [bloqueado, setBloqueado] = useState(inicial);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function toggle() {
    setCarregando(true);
    setErro(null);
    const novoValor = !bloqueado;
    const res = await toggleBloquearMensagensAction(clientId, novoValor);
    if (res.error) setErro(res.error);
    else setBloqueado(novoValor);
    setCarregando(false);
  }

  const semTelefone = !bloqueado && !temTelefone;

  return (
    <div>
      <div
        className={`flex items-center justify-between rounded-xl border px-4 py-3 ${
          bloqueado
            ? "border-amber-200 bg-amber-50"
            : semTelefone
              ? "border-red-200 bg-red-50"
              : "border-slate-100 bg-slate-50"
        }`}
      >
        <div className="min-w-0">
          <p className="font-body text-sm font-medium text-slate-800">
            Mensagens automáticas por WhatsApp
          </p>
          <p className="font-body text-xs text-muted">
            {bloqueado
              ? "Bloqueado — nenhuma mensagem será enviada a este cliente"
              : semTelefone
                ? "Ativo, mas sem telefone cadastrado — nenhuma mensagem vai sair até preencher o telefone (do cliente ou, se menor/incapaz, do responsável)"
                : "Ativo — lembretes de cobrança e INSS serão enviados normalmente"}
          </p>
        </div>
        <button
          onClick={toggle}
          disabled={carregando}
          className={`relative ml-4 inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-60 ${bloqueado ? "bg-amber-400" : "bg-emerald-500"}`}
          role="switch"
          aria-checked={!bloqueado}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ${bloqueado ? "translate-x-0" : "translate-x-5"}`}
          />
        </button>
      </div>
      {erro && (
        <p className="mt-1.5 font-body text-xs font-semibold text-red-600">
          {erro}
        </p>
      )}
    </div>
  );
}

/**
 * Aviso unificado de perícia/compromisso/controle/tarefa pendente — a Visão
 * Geral não mostrava nada disso antes (só apareciam, parcialmente, dentro da
 * aba INSS), e uma perícia marcada passou despercebida ao abrir a ficha do
 * cliente (achado do Orlando em 20/12/2026). Some sozinho quando não há
 * nada pendente.
 */
function AvisosClienteBanner({
  avisos,
  onAbrirInss,
}: {
  avisos: AvisoCliente[];
  onAbrirInss: () => void;
}) {
  const [itens, setItens] = useState(avisos);
  const [processandoId, setProcessandoId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  if (itens.length === 0) return null;

  function formatarData(a: AvisoCliente) {
    if (!a.dataIso) return null;
    const dataFmt = new Date(a.dataIso + "T12:00:00").toLocaleDateString(
      "pt-BR"
    );
    return a.hora ? `${dataFmt} às ${a.hora}` : dataFmt;
  }

  // "Dar baixa" chama a action certa pra cada tipo — cada um vive numa
  // tabela diferente, sem uma action genérica em comum (controle já tinha
  // updateStatusControleAction, tarefa já tinha darBaixaTarefaProcessoAction;
  // só faltava um equivalente pra compromisso).
  async function darBaixa(a: AvisoCliente) {
    setErro(null);
    setProcessandoId(a.id);
    const res =
      a.tipo === "compromisso"
        ? await darBaixaCompromissoAction(a.entidadeId)
        : a.tipo === "controle"
          ? await updateStatusControleAction(a.entidadeId, "concluido")
          : a.processoId
            ? await darBaixaTarefaProcessoAction(a.entidadeId, a.processoId)
            : { error: "Tarefa sem processo vinculado." };
    setProcessandoId(null);
    if (res.error) {
      setErro(res.error);
      return;
    }
    setItens((prev) => prev.filter((x) => x.id !== a.id));
  }

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
      <div className="mb-3 flex items-center gap-2">
        <AlertIcon className="h-4 w-4 text-amber-700" />
        <p className="font-heading text-sm font-semibold text-amber-800">
          Pendências deste cliente ({itens.length})
        </p>
      </div>
      <ul className="space-y-2">
        {itens.map((a) => {
          const dataFmt = formatarData(a);
          const classeBase =
            "block flex-1 min-w-0 rounded-lg border px-3 py-2 text-left transition-colors hover:bg-white";
          const classeStatus = a.atrasado
            ? "border-red-200 bg-red-50"
            : "border-amber-200/70 bg-white/60";
          const conteudo = (
            <>
              <p className="font-body text-sm font-semibold text-fg">
                {a.titulo}
                {a.atrasado && (
                  <span className="ml-2 rounded-full bg-red-100 px-1.5 py-0.5 font-body text-[10px] font-bold text-red-700">
                    Atrasado
                  </span>
                )}
              </p>
              <p className="font-body text-xs text-muted">
                {a.categoria}
                {dataFmt ? ` · ${dataFmt}` : ""}
              </p>
            </>
          );
          return (
            <li key={a.id} className="flex items-stretch gap-2">
              {a.tipo === "tarefa" && a.processoId ? (
                <Link
                  href={`/dashboard/processos/${a.processoId}`}
                  className={`${classeBase} ${classeStatus}`}
                >
                  {conteudo}
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={onAbrirInss}
                  className={`${classeBase} ${classeStatus}`}
                >
                  {conteudo}
                </button>
              )}
              <button
                type="button"
                onClick={() => darBaixa(a)}
                disabled={processandoId === a.id}
                title="Marcar como resolvido"
                className="flex-shrink-0 rounded-lg border border-emerald-200 bg-white px-3 py-2 font-body text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 disabled:opacity-50"
              >
                {processandoId === a.id ? "..." : "Dar baixa"}
              </button>
            </li>
          );
        })}
      </ul>
      {erro && (
        <p className="mt-2 font-body text-xs font-semibold text-red-600">
          {erro}
        </p>
      )}
    </div>
  );
}

/**
 * Checklist "efetivo" do cliente (derivado dos processos — ver
 * checklistEfetivoCliente em clients-db.ts): marcar/desmarcar aqui escreve
 * direto no(s) processo(s) que têm aquele mesmo item, já que não existe
 * mais uma cópia separada em clients.checklist pra editar quando o
 * cliente já tem processo.
 *
 * `readOnly`: usado quando o cliente tem MAIS DE UM processo — nesse caso
 * a ação de marcar por texto (toggleChecklistItemClienteViaProcessosAction)
 * aplicaria o mesmo valor em TODOS os processos que têm um item com aquele
 * texto (ex: "CNIS atualizado" existe em dois processos de benefícios
 * diferentes do mesmo cliente), podendo marcar como entregue num processo
 * um documento que só foi conferido no outro. Com um processo só isso não
 * é ambíguo, então só fica clicável nesse caso — com mais de um, cada item
 * é editado direto no processo correspondente (links abaixo).
 */
function ChecklistClienteDerivado({
  clientId,
  processoId,
  itensIniciais,
  readOnly = false,
}: {
  clientId: string;
  /** Único processo do cliente — presente só quando !readOnly, pra permitir "Marcar todos" direto nele. */
  processoId?: string;
  itensIniciais: ChecklistItem[];
  readOnly?: boolean;
}) {
  const [itens, setItens] = useState(itensIniciais);
  const [isPending, startTransition] = useTransition();
  const [erro, setErro] = useState<string | null>(null);

  function toggle(item: ChecklistItem) {
    const novoFeito = !item.feito;
    setErro(null);
    setItens((prev) =>
      prev.map((i) => (i.texto === item.texto ? { ...i, feito: novoFeito } : i))
    );
    startTransition(async () => {
      const r = await toggleChecklistItemClienteViaProcessosAction(
        clientId,
        item.texto,
        novoFeito
      );
      if (r.error) {
        setErro(r.error);
        setItens((prev) =>
          prev.map((i) =>
            i.texto === item.texto ? { ...i, feito: !novoFeito } : i
          )
        );
      }
    });
  }

  function marcarTodos(feito: boolean) {
    if (!processoId) return;
    setErro(null);
    startTransition(async () => {
      const r = await marcarTodosChecklistAction("processo", processoId, feito);
      if (r.error) {
        setErro(r.error);
        return;
      }
      if (r.checklist) setItens(r.checklist);
    });
  }

  const todosFeitos = itens.length > 0 && itens.every((i) => i.feito);

  return (
    <div>
      {!readOnly && processoId && itens.length > 1 && (
        <div className="flex justify-end pb-1.5">
          <button
            type="button"
            onClick={() => marcarTodos(!todosFeitos)}
            disabled={isPending}
            className="font-body text-xs font-medium text-primary hover:underline disabled:opacity-40 cursor-pointer"
          >
            {todosFeitos ? "Desmarcar todos" : "Marcar todos"}
          </button>
        </div>
      )}
      <div className={`space-y-1.5 ${isPending ? "opacity-60" : ""}`}>
        {itens.map((item, idx) => {
          const checkbox = (
            <span
              className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border transition-colors ${
                item.feito
                  ? "border-emerald-500 bg-emerald-500 text-white"
                  : "border-border bg-white"
              }`}
            >
              {item.feito && <CheckIcon className="h-3 w-3" />}
            </span>
          );
          const label = (
            <span
              className={`flex-1 font-body text-xs ${item.feito ? "text-muted line-through" : "text-fg"}`}
            >
              {item.texto}
            </span>
          );
          if (readOnly) {
            return (
              <div key={idx} className="flex w-full items-center gap-2">
                {checkbox}
                {label}
              </div>
            );
          }
          return (
            <button
              key={idx}
              type="button"
              onClick={() => toggle(item)}
              disabled={isPending}
              className="flex w-full items-center gap-2 text-left cursor-pointer"
            >
              {checkbox}
              {label}
            </button>
          );
        })}
      </div>
      {erro && (
        <p className="mt-1.5 font-body text-xs font-semibold text-red-600">
          {erro}
        </p>
      )}
    </div>
  );
}

type Tab =
  | "geral"
  | "processos"
  | "financeiro"
  | "documentos"
  | "email"
  | "inss";

const TABS: {
  key: Tab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { key: "geral", label: "Visão Geral", icon: UsersIcon },
  { key: "processos", label: "Processos", icon: FolderOpenIcon },
  { key: "financeiro", label: "Financeiro", icon: BanknotesIcon },
  { key: "documentos", label: "Documentos", icon: DocumentTextIcon },
  { key: "inss", label: "INSS e JF", icon: ClipboardListIcon },
  { key: "email", label: "E-mail Exclusivo", icon: InboxArrowDownIcon },
];

// ── Process status badge ──────────────────────────────────────

function ProcessStatusBadge({ status }: { status: Processo["status"] }) {
  const map: Record<string, string> = {
    ativo: "bg-emerald-50 text-emerald-700",
    em_andamento: "bg-blue-50 text-blue-700",
    arquivado: "bg-amber-50 text-amber-700",
    encerrado: "bg-slate-100 text-slate-500",
  };
  const labels: Record<string, string> = {
    ativo: "Ativo",
    em_andamento: "Em andamento",
    arquivado: "Arquivado",
    encerrado: "Encerrado",
  };
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 font-body text-xs font-semibold ${map[status] ?? "bg-slate-100 text-slate-500"}`}
    >
      {labels[status] ?? status}
    </span>
  );
}

// ── CopyButton ────────────────────────────────────────────────

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  if (!value || value === "—") return null;
  function handleCopy() {
    navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }
  return (
    <button
      onClick={handleCopy}
      title="Copiar"
      className="ml-1 flex-shrink-0 rounded p-0.5 text-muted transition-colors hover:bg-slate-100 hover:text-primary"
    >
      {copied ? (
        <svg
          className="h-3.5 w-3.5 text-emerald-500"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M2 8l4 4 8-8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg
          className="h-3.5 w-3.5"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <rect x="5" y="5" width="9" height="9" rx="1.5" />
          <path
            d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"
            strokeLinecap="round"
          />
        </svg>
      )}
    </button>
  );
}

// ── InfoRow ───────────────────────────────────────────────────

function InfoRow({
  icon: Icon,
  label,
  value,
  suffix,
  valueNode,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  /** Texto curto exibido ao lado do valor (ex: idade) — não entra no
      que o botão de copiar copia, só o valor principal copia limpo. */
  suffix?: string;
  /** Substitui a exibição de `value` (ex: dado mascarado com botão de
      revelar) — some o botão de copiar, que só faz sentido pro texto puro. */
  valueNode?: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      {Icon && <Icon className="h-4 w-4 flex-shrink-0 text-muted mt-3.5" />}
      <div className="min-w-0 flex-1">
        <p className="font-body text-xs font-semibold uppercase tracking-wide text-muted">
          {label}
        </p>
        <div className="mt-0.5 flex items-center gap-1">
          <p className="font-body text-sm text-fg break-words flex-1">
            {valueNode ?? (value || "—")}
            {suffix && (
              <span className="ml-1.5 font-body text-xs font-semibold text-muted">
                ({suffix})
              </span>
            )}
          </p>
          {!valueNode && <CopyButton value={value} />}
        </div>
      </div>
    </div>
  );
}

/** Idade em anos completos na data de hoje — usada pra sinalizar quando
    o cliente está perto de virar maior de idade ou de completar 65
    (marcos relevantes pra BPC/representação legal). */
function calcularIdade(birthDate: string): number {
  const nascimento = new Date(birthDate + "T12:00:00");
  const hoje = new Date();
  let idade = hoje.getFullYear() - nascimento.getFullYear();
  const aindaNaoFezAniversarioEsteAno =
    hoje.getMonth() < nascimento.getMonth() ||
    (hoje.getMonth() === nascimento.getMonth() &&
      hoje.getDate() < nascimento.getDate());
  if (aindaNaoFezAniversarioEsteAno) idade--;
  return idade;
}

// ── SectionCard ───────────────────────────────────────────────

function SectionCard({
  title,
  children,
  cols = 2,
}: {
  title: string;
  children: React.ReactNode;
  cols?: number;
}) {
  return (
    <div className="rounded-xl border border-border bg-white p-5 shadow-sm">
      <h3 className="font-heading text-sm font-bold text-fg mb-4">{title}</h3>
      <div className={`grid gap-x-6 gap-y-4 grid-cols-1 sm:grid-cols-${cols}`}>
        {children}
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────

interface Props {
  client: ClientFull;
  processes: Processo[];
  debito: ClientDebito;
  aguardando: ClientAguardandoItem[];
  documentos: Documento[];
  inboundAddress: InboundEmailAddress | null;
  inboundEmails: InboundEmail[];
  initialTab?: Tab;
  podeVerFinanceiro?: boolean;
  modelos: ModeloDocumento[];
  /** Veio de "Financeiro" na ficha de um processo — pré-seleciona esse processo ao criar nova Receita/Despesa daqui. */
  processoIdFiltro?: string | null;
  /** Dados da aba "INSS" (PrazoPREV comando 2) — já vêm agregados do servidor, sem telas duplicadas. */
  controlesInss?: Controle[];
  historicoInss?: HistoricoRegistro[];
  compromissosInss?: Compromisso[];
  cpfMascarado?: string | null;
  telefoneMascarado?: string | null;
  emailMascarado?: string | null;
  calculosSalvos?: CalculoFinanceiroSalvo[];
  /** Perícia/compromisso/controle/tarefa pendente, já unificado no servidor —
   * mostrado como aviso no topo da Visão Geral. */
  avisos?: AvisoCliente[];
}

export default function ClienteDetailTabs({
  client,
  processes,
  debito,
  aguardando,
  documentos,
  inboundAddress,
  inboundEmails,
  initialTab,
  podeVerFinanceiro = true,
  modelos,
  processoIdFiltro = null,
  controlesInss = [],
  historicoInss = [],
  compromissosInss = [],
  cpfMascarado = null,
  telefoneMascarado = null,
  emailMascarado = null,
  calculosSalvos = [],
  avisos = [],
}: Props) {
  const [tab, setTab] = useState<Tab>(initialTab ?? "geral");
  const tabsVisiveis = podeVerFinanceiro
    ? TABS
    : TABS.filter((t) => t.key !== "financeiro");
  const [inssModalAberto, setInssModalAberto] = useState(false);
  const [judicialModalAberto, setJudicialModalAberto] = useState(false);
  const naoLidos = inboundEmails.filter((e) => !e.lida).length;
  const temTelefone = Boolean(
    client.phone || (client.menor_incapaz && client.responsavel_telefone)
  );

  const activeProcesses = processes.filter(
    (p) => p.status === "ativo" || p.status === "em_andamento"
  );
  const valorTotal = processes.reduce((s, p) => s + (p.valor_causa ?? 0), 0);
  const checklistStatusClient = checklistStatus(client.checklist);

  return (
    <div className="space-y-4">
      {/* Tab bar */}
      <div className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-white p-1 shadow-sm">
        {tabsVisiveis.map(({ key, label, icon: Icon }) => {
          const active = tab === key;
          let badge = 0;
          if (key === "processos") badge = processes.length;
          if (key === "documentos") badge = documentos.length;

          const emailBadge = key === "email" && naoLidos > 0 ? naoLidos : 0;

          return (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 font-body text-sm font-semibold transition-all duration-150 ${
                active
                  ? "bg-primary text-white shadow-sm"
                  : "text-muted hover:bg-slate-50 hover:text-fg"
              }`}
            >
              <Icon className="h-4 w-4 flex-shrink-0" />
              {label}
              {(badge > 0 || emailBadge > 0) && (
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${active ? "bg-white/20" : emailBadge > 0 ? "bg-primary text-white" : "bg-slate-100 text-slate-500"}`}
                >
                  {badge > 0 ? badge : emailBadge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab content */}
      {tab === "geral" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {avisos.length > 0 && (
            <div className="lg:col-span-3">
              <AvisosClienteBanner
                avisos={avisos}
                onAbrirInss={() => setTab("inss")}
              />
            </div>
          )}

          {/* KPI cards */}
          <div className="lg:col-span-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                {
                  icon: FolderOpenIcon,
                  label: "Processos",
                  value: String(processes.length),
                  sub: `${activeProcesses.length} ativos`,
                  color: "text-primary",
                  bg: "bg-primary/5",
                  tab: "processos",
                },
                {
                  icon: BanknotesIcon,
                  label: "Valor total em causa",
                  value: valorTotal > 0 ? formatCurrency(valorTotal) : "—",
                  sub: `${processes.filter((p) => p.valor_causa).length} com valor`,
                  color: "text-emerald-600",
                  bg: "bg-emerald-50",
                  tab: "processos",
                },
                ...(podeVerFinanceiro
                  ? [
                      {
                        icon: AlertIcon,
                        label: "Débito pendente",
                        value:
                          debito.totalPendente > 0
                            ? formatCurrency(debito.totalPendente)
                            : debito.totalPago > 0
                              ? "Quitado"
                              : "Sem lançamentos",
                        sub:
                          debito.totalPendente > 0
                            ? "Em aberto"
                            : debito.totalPago > 0
                              ? "Sem pendências"
                              : "Nenhuma cobrança registrada",
                        color:
                          debito.totalPendente > 0
                            ? "text-red-600"
                            : debito.totalPago > 0
                              ? "text-emerald-600"
                              : "text-muted",
                        bg:
                          debito.totalPendente > 0
                            ? "bg-red-50"
                            : debito.totalPago > 0
                              ? "bg-emerald-50"
                              : "bg-slate-50",
                        tab: "financeiro" as const,
                      },
                    ]
                  : []),
                {
                  icon: DocumentTextIcon,
                  label: "Documentos",
                  value: String(documentos.length),
                  sub: "arquivos",
                  color: "text-indigo-600",
                  bg: "bg-indigo-50",
                  tab: "documentos",
                },
              ].map(
                ({
                  icon: Icon,
                  label,
                  value,
                  sub,
                  color,
                  bg,
                  tab: targetTab,
                }) => (
                  <button
                    key={label}
                    onClick={() => setTab(targetTab as Tab)}
                    className={`rounded-xl border border-border ${bg} px-4 py-4 text-left w-full transition-all hover:shadow-md hover:scale-[1.02] active:scale-[0.98] cursor-pointer`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <Icon className={`h-4 w-4 ${color}`} />
                      <p className="font-body text-xs font-semibold uppercase tracking-wide text-muted">
                        {label}
                      </p>
                    </div>
                    <p className={`font-heading text-xl font-bold ${color}`}>
                      {value}
                    </p>
                    <p className="font-body text-xs text-muted">{sub}</p>
                  </button>
                )
              )}
              {/* Selo de "pode dar entrada" — cor sólida (não o mesmo
                  pastel dos outros cards) de propósito, pra chamar atenção
                  antes de qualquer outro número da Visão Geral. */}
              <button
                onClick={() => setTab("documentos")}
                className={`rounded-xl px-4 py-4 text-left w-full shadow-sm transition-all hover:shadow-md hover:scale-[1.02] active:scale-[0.98] cursor-pointer ${
                  checklistStatusClient.completo
                    ? "bg-emerald-600"
                    : "bg-red-600"
                }`}
              >
                <div className="flex items-center gap-2 mb-2">
                  {checklistStatusClient.completo ? (
                    <CheckCircleIcon className="h-4 w-4 text-white" />
                  ) : (
                    <AlertIcon className="h-4 w-4 text-white" />
                  )}
                  <p className="font-body text-xs font-semibold uppercase tracking-wide text-white/90">
                    P/ dar entrada
                  </p>
                </div>
                <p className="font-heading text-xl font-bold text-white">
                  {checklistStatusClient.completo
                    ? "Completo"
                    : `Faltam ${checklistStatusClient.pendentes}`}
                </p>
                <p className="font-body text-xs text-white/80">
                  documentos necessários
                </p>
              </button>
            </div>
          </div>

          {/* Toggle mensagens WhatsApp — topo da Visão Geral */}
          <div className="lg:col-span-3">
            <BloquearMensagensToggle
              clientId={client.id}
              inicial={client.bloquear_mensagens ?? false}
              temTelefone={temTelefone}
            />
          </div>

          {/* Contato + Endereço + Dados pessoais */}
          <div className="lg:col-span-3 grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Contato */}
            <SectionCard title="Contato" cols={1}>
              <InfoRow
                icon={MailIcon}
                label="E-mail"
                value={client.email}
                valueNode={
                  <DadoMascarado
                    clienteId={client.id}
                    campo="email"
                    valorMascarado={emailMascarado}
                  />
                }
              />
              <InfoRow
                icon={PhoneIcon}
                label="Telefone"
                value={client.phone}
                valueNode={
                  <DadoMascarado
                    clienteId={client.id}
                    campo="phone"
                    valorMascarado={telefoneMascarado}
                  />
                }
              />
              <InfoRow
                icon={UsersIcon}
                label={client.type === "PJ" ? "CNPJ" : "CPF"}
                value={client.doc}
                valueNode={
                  <DadoMascarado
                    clienteId={client.id}
                    campo="doc"
                    valorMascarado={cpfMascarado}
                  />
                }
              />
              {client.rg && (
                <InfoRow
                  label="RG"
                  value={
                    client.rg + (client.rg_orgao ? ` — ${client.rg_orgao}` : "")
                  }
                />
              )}
              {client.birth_date && (
                <InfoRow
                  icon={CalendarIcon}
                  label="Data de nascimento"
                  value={new Date(
                    client.birth_date + "T12:00:00"
                  ).toLocaleDateString("pt-BR")}
                  suffix={`${calcularIdade(client.birth_date)} anos`}
                />
              )}
              {client.estado_civil && (
                <InfoRow label="Estado civil" value={client.estado_civil} />
              )}
              {client.genero && (
                <InfoRow label="Gênero" value={client.genero} />
              )}
              {client.profissao && (
                <InfoRow label="Profissão" value={client.profissao} />
              )}
              {client.nacionalidade && (
                <InfoRow label="Nacionalidade" value={client.nacionalidade} />
              )}
              {client.senha_inss && (
                <InfoRow label="Senha INSS" value={client.senha_inss} />
              )}
              {/* Quick actions */}
              <div className="flex flex-col gap-2 pt-2 border-t border-border">
                <a
                  href={`mailto:${client.email}`}
                  className="flex h-9 items-center gap-2 rounded-lg border border-border px-3 font-body text-sm font-semibold text-fg transition-colors hover:border-primary hover:text-primary"
                >
                  <MailIcon className="h-4 w-4" />
                  Enviar e-mail
                </a>
                <a
                  href={`tel:${client.phone.replace(/\D/g, "")}`}
                  className="flex h-9 items-center gap-2 rounded-lg border border-border px-3 font-body text-sm font-semibold text-fg transition-colors hover:border-primary hover:text-primary"
                >
                  <PhoneIcon className="h-4 w-4" />
                  Ligar
                </a>
              </div>
            </SectionCard>

            {/* Endereço */}
            <SectionCard title="Endereço" cols={1}>
              <InfoRow icon={MapPinIcon} label="CEP" value={client.cep} />
              <InfoRow label="Logradouro" value={client.street} />
              <InfoRow label="Número" value={client.addr_number} />
              {client.complement && (
                <InfoRow label="Complemento" value={client.complement} />
              )}
              <InfoRow label="Bairro" value={client.neighborhood} />
              <InfoRow label="Cidade" value={client.city} />
              <InfoRow label="Estado" value={client.state} />
              {/* Endereço completo para copiar de uma vez */}
              {client.street && (
                <div className="pt-2 border-t border-border">
                  <p className="font-body text-xs font-semibold uppercase tracking-wide text-muted mb-1">
                    Endereço completo
                  </p>
                  <div className="flex items-start gap-1">
                    <p className="font-body text-sm text-fg flex-1 break-words">
                      {[
                        client.street,
                        client.addr_number,
                        client.complement,
                        client.neighborhood,
                        client.city,
                        client.state,
                        client.cep,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                    <CopyButton
                      value={[
                        client.street,
                        client.addr_number,
                        client.complement,
                        client.neighborhood,
                        client.city,
                        client.state,
                        client.cep,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    />
                  </div>
                </div>
              )}
            </SectionCard>

            {/* Responsável legal (se for menor/incapaz) */}
            {client.menor_incapaz && client.responsavel_nome ? (
              <SectionCard title="Responsável Legal" cols={1}>
                <InfoRow
                  icon={UsersIcon}
                  label="Nome"
                  value={client.responsavel_nome}
                />
                {client.responsavel_cpf && (
                  <InfoRow label="CPF" value={client.responsavel_cpf} />
                )}
                {client.responsavel_rg && (
                  <InfoRow
                    label="RG"
                    value={
                      client.responsavel_rg +
                      (client.responsavel_rg_orgao
                        ? ` — ${client.responsavel_rg_orgao}`
                        : "")
                    }
                  />
                )}
                {client.responsavel_parentesco && (
                  <InfoRow
                    label="Parentesco"
                    value={client.responsavel_parentesco}
                  />
                )}
                {client.responsavel_telefone && (
                  <InfoRow
                    icon={PhoneIcon}
                    label="Telefone"
                    value={client.responsavel_telefone}
                  />
                )}
                {client.responsavel_email && (
                  <InfoRow
                    icon={MailIcon}
                    label="E-mail"
                    value={client.responsavel_email}
                  />
                )}
              </SectionCard>
            ) : (
              /* Naturalidade + Filiação (INSS) */
              <SectionCard title="Filiação e Naturalidade" cols={1}>
                {client.filiacao_mae && (
                  <InfoRow label="Nome da mãe" value={client.filiacao_mae} />
                )}
                {client.filiacao_pai && (
                  <InfoRow label="Nome do pai" value={client.filiacao_pai} />
                )}
                {client.naturalidade_cidade && (
                  <InfoRow
                    label="Naturalidade"
                    value={`${client.naturalidade_cidade}${client.naturalidade_estado ? ` / ${client.naturalidade_estado}` : ""}`}
                  />
                )}
                {!client.filiacao_mae &&
                  !client.filiacao_pai &&
                  !client.naturalidade_cidade && (
                    <p className="font-body text-sm text-muted">
                      Nenhum dado cadastrado
                    </p>
                  )}
              </SectionCard>
            )}
          </div>

          {/* Recent processes preview */}
          <div className="rounded-xl border border-border bg-white p-6 shadow-sm lg:col-span-2">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-heading text-sm font-bold text-fg">
                Processos recentes
              </h3>
              <button
                onClick={() => setTab("processos")}
                className="flex items-center gap-1 font-body text-sm font-semibold text-primary hover:underline"
              >
                Ver todos
                <ArrowRightIcon className="h-3.5 w-3.5" />
              </button>
            </div>

            {processes.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-8 text-center">
                <FolderOpenIcon className="h-8 w-8 text-slate-300" />
                <p className="font-body text-sm text-muted">Nenhum processo</p>
                <Link
                  href={`/dashboard/processos/novo?cliente=${client.id}&back=${encodeURIComponent(`/dashboard/clientes/${client.id}?tab=processos`)}`}
                  className="mt-1 flex items-center gap-1.5 rounded-lg bg-cta px-3 py-1.5 font-body text-xs font-semibold text-white hover:bg-cta-hover"
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                  Adicionar
                </Link>
              </div>
            ) : (
              <ul className="space-y-2">
                {processes.slice(0, 4).map((p) => (
                  <li key={p.id}>
                    <Link
                      href={`/dashboard/processos/${p.id}`}
                      className="flex items-start justify-between gap-3 rounded-lg border border-border p-3 transition-colors hover:bg-slate-50"
                    >
                      <div className="min-w-0 flex-1">
                        {p.numero && (
                          <p className="font-mono text-xs text-muted">
                            {p.numero}
                          </p>
                        )}
                        <p className="font-body text-sm font-semibold text-fg truncate">
                          {p.tipo_acao}
                        </p>
                        <p className="font-body text-xs text-muted">{p.area}</p>
                      </div>
                      <div className="flex-shrink-0 text-right">
                        <ProcessStatusBadge status={p.status} />
                        {p.valor_causa && (
                          <p className="mt-1 font-body text-xs text-muted">
                            {formatCurrency(p.valor_causa)}
                          </p>
                        )}
                      </div>
                    </Link>
                  </li>
                ))}
                {processes.length > 4 && (
                  <button
                    onClick={() => setTab("processos")}
                    className="w-full cursor-pointer rounded-lg border border-dashed border-border py-2 font-body text-xs font-semibold text-muted transition-colors hover:border-primary hover:text-primary"
                  >
                    +{processes.length - 4} mais processos
                  </button>
                )}
              </ul>
            )}
          </div>

          {/* Card previdenciário — só aparece se houver dados */}
          {client.type === "PF" &&
            (client.nis ||
              client.num_beneficio ||
              client.status_beneficio ||
              client.cid_principal ||
              client.data_diagnostico ||
              client.data_afastamento) && (
              <div className="lg:col-span-3 rounded-xl border border-blue-100 bg-blue-50/40 p-6">
                <div className="flex items-center gap-2 mb-4">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-white font-body text-[10px] font-bold">
                    INSS
                  </span>
                  <h3 className="font-heading text-sm font-bold text-fg">
                    Dados Previdenciários
                  </h3>
                </div>
                <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-4">
                  {client.nis && (
                    <InfoRow label="NIS / PIS" value={client.nis} />
                  )}
                  {client.num_beneficio && (
                    <InfoRow
                      label="Nº Benefício"
                      value={client.num_beneficio}
                    />
                  )}
                  {client.status_beneficio && (
                    <InfoRow
                      label="Status benefício"
                      value={
                        {
                          ativo: "Ativo",
                          suspenso: "Suspenso",
                          cessado: "Cessado",
                          nao_recebe: "Não recebe",
                        }[client.status_beneficio] ?? client.status_beneficio
                      }
                    />
                  )}
                  {client.tipo_beneficio && (
                    <InfoRow
                      label="Tipo de benefício"
                      value={client.tipo_beneficio}
                    />
                  )}
                  {client.data_inicio_beneficio && (
                    <InfoRow
                      label="Início benefício"
                      value={new Date(
                        client.data_inicio_beneficio + "T12:00:00"
                      ).toLocaleDateString("pt-BR")}
                    />
                  )}
                  {client.valor_beneficio != null && (
                    <InfoRow
                      label="Valor benefício"
                      value={client.valor_beneficio.toLocaleString("pt-BR", {
                        style: "currency",
                        currency: "BRL",
                      })}
                    />
                  )}
                  {client.categoria_contribuinte && (
                    <InfoRow
                      label="Categoria contribuinte"
                      value={
                        {
                          empregado: "Empregado",
                          individual: "Contribuinte individual",
                          especial: "Segurado especial",
                          avulso: "Trabalhador avulso",
                          facultativo: "Facultativo",
                        }[client.categoria_contribuinte] ??
                        client.categoria_contribuinte
                      }
                    />
                  )}
                  {client.carencia_atingida != null && (
                    <InfoRow
                      label="Carência atingida"
                      value={client.carencia_atingida ? "Sim" : "Não"}
                    />
                  )}
                  {client.num_contribuicoes != null && (
                    <InfoRow
                      label="Nº contribuições"
                      value={String(client.num_contribuicoes)}
                    />
                  )}
                  {client.cid_principal && (
                    <InfoRow
                      label="CID principal"
                      value={client.cid_principal}
                    />
                  )}
                  {client.tipo_incapacidade && (
                    <InfoRow
                      label="Incapacidade"
                      value={
                        {
                          permanente: "Permanente",
                          temporaria: "Temporária",
                          nao_se_aplica: "Não se aplica",
                        }[client.tipo_incapacidade] ?? client.tipo_incapacidade
                      }
                    />
                  )}
                  {client.data_diagnostico && (
                    <InfoRow
                      label="Data diagnóstico"
                      value={new Date(
                        client.data_diagnostico + "T12:00:00"
                      ).toLocaleDateString("pt-BR")}
                    />
                  )}
                  {client.data_afastamento && (
                    <InfoRow
                      label="Data afastamento"
                      value={new Date(
                        client.data_afastamento + "T12:00:00"
                      ).toLocaleDateString("pt-BR")}
                    />
                  )}
                  {client.atividade_anterior && (
                    <InfoRow
                      label="Atividade anterior"
                      value={client.atividade_anterior}
                    />
                  )}
                </div>
              </div>
            )}

          {/* CIDs identificados — movido pro resumo compacto junto do nome,
              no card do topo da página (pedido do Orlando: ficava lá
              embaixo nesta aba, obrigando rolar a tela). Removido daqui
              pra não duplicar a mesma lista em dois lugares. */}

          {/* Triagens do PrevBot (WhatsApp) — contexto da conversa antes do
              cliente chegar ao escritório, mais recente primeiro. */}
          {client.prevbot_triagens && client.prevbot_triagens.length > 0 && (
            <div className="lg:col-span-3 rounded-xl border border-emerald-100 bg-emerald-50/40 p-6">
              <div className="flex items-center gap-2 mb-4">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-white font-body text-[10px] font-bold">
                  BOT
                </span>
                <h3 className="font-heading text-sm font-bold text-fg">
                  Triagem PrevBot (WhatsApp)
                </h3>
              </div>
              <div className="space-y-3">
                {[...client.prevbot_triagens]
                  .sort((a, b) => (a.data < b.data ? 1 : -1))
                  .map((t, i) => (
                    <div
                      key={i}
                      className="rounded-lg border border-emerald-100 bg-white p-3"
                    >
                      <p className="font-body text-xs text-muted">
                        {new Date(t.data).toLocaleString("pt-BR")}
                        {t.tipoDocumento && ` · ${t.tipoDocumento}`}
                        {t.cid && ` · CID ${t.cid}`}
                      </p>
                      {t.doencaResumo && (
                        <p className="mt-1 font-body text-sm font-semibold text-fg">
                          {t.doencaResumo}
                        </p>
                      )}
                      {t.resumoConversa && (
                        <p className="mt-1 font-body text-sm text-fg">
                          {t.resumoConversa}
                        </p>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "processos" && (
        <div className="rounded-xl border border-border bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-border px-6 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10">
                <FolderOpenIcon className="h-5 w-5 text-primary" />
              </div>
              <div>
                <h3 className="font-heading text-sm font-bold text-fg">
                  Processos ({processes.length})
                </h3>
                <p className="font-body text-xs text-muted">
                  {activeProcesses.length} ativos
                  {valorTotal > 0 &&
                    ` · ${formatCurrency(valorTotal)} em causa`}
                </p>
              </div>
            </div>
            <Link
              href={`/dashboard/processos/novo?cliente=${client.id}&back=${encodeURIComponent(`/dashboard/clientes/${client.id}?tab=processos`)}`}
              className="flex h-9 items-center gap-1.5 rounded-lg bg-cta px-4 font-body text-sm font-semibold text-white transition-colors hover:bg-cta-hover"
            >
              <PlusIcon className="h-4 w-4" />
              Novo processo
            </Link>
          </div>

          {processes.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <FolderOpenIcon className="h-10 w-10 text-slate-300" />
              <p className="font-body text-sm font-semibold text-muted">
                Nenhum processo cadastrado
              </p>
              <Link
                href={`/dashboard/processos/novo?cliente=${client.id}&back=${encodeURIComponent(`/dashboard/clientes/${client.id}?tab=processos`)}`}
                className="flex items-center gap-2 rounded-lg bg-cta px-4 py-2 font-body text-sm font-semibold text-white hover:bg-cta-hover"
              >
                <PlusIcon className="h-4 w-4" />
                Cadastrar primeiro processo
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {processes.map((p) => (
                <li key={p.id}>
                  <Link
                    href={`/dashboard/processos/${p.id}`}
                    className="flex items-start justify-between gap-4 px-6 py-4 transition-colors hover:bg-primary/5"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-primary/10 mt-0.5">
                        <FolderOpenIcon className="h-4 w-4 text-primary" />
                      </div>
                      <div className="min-w-0">
                        {p.numero && (
                          <p className="font-mono text-xs text-muted">
                            {p.numero}
                          </p>
                        )}
                        <p className="font-body text-sm font-semibold text-fg">
                          {p.tipo_acao}
                        </p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="font-body text-xs text-muted">
                            {p.area}
                          </span>
                          {p.vara && (
                            <span className="font-body text-xs text-muted">
                              · {p.vara}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex-shrink-0 text-right">
                      <ProcessStatusBadge status={p.status} />
                      {p.valor_causa && (
                        <p className="mt-1 font-body text-xs text-muted">
                          {formatCurrency(p.valor_causa)}
                        </p>
                      )}
                      {p.data_distribuicao && (
                        <p className="mt-0.5 flex items-center gap-1 justify-end font-body text-xs text-muted">
                          <ClockIcon className="h-3 w-3" />
                          {p.data_distribuicao}
                        </p>
                      )}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "financeiro" && (
        <div className="space-y-4">
          {/* Summary */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              {
                label: "Total pago",
                value: formatCurrency(debito.totalPago),
                icon: CheckCircleIcon,
                color: "text-emerald-600",
                bg: "bg-emerald-50",
              },
              {
                label: "Pendente",
                value:
                  debito.totalPendente > 0
                    ? formatCurrency(debito.totalPendente)
                    : debito.totalPago > 0
                      ? "Quitado"
                      : "Sem lançamentos",
                icon: AlertIcon,
                color:
                  debito.totalPendente > 0
                    ? "text-red-600"
                    : debito.totalPago > 0
                      ? "text-emerald-600"
                      : "text-muted",
                bg:
                  debito.totalPendente > 0
                    ? "bg-red-50"
                    : debito.totalPago > 0
                      ? "bg-emerald-50"
                      : "bg-slate-50",
              },
              {
                label: "Total geral",
                value: formatCurrency(debito.totalPago + debito.totalPendente),
                icon: BanknotesIcon,
                color: "text-primary",
                bg: "bg-primary/5",
              },
            ].map(({ label, value, icon: Icon, color, bg }) => (
              <div
                key={label}
                className={`rounded-xl border border-border ${bg} px-4 py-4`}
              >
                <div className="flex items-center gap-2 mb-2">
                  <Icon className={`h-4 w-4 ${color}`} />
                  <p className="font-body text-xs font-semibold uppercase tracking-wide text-muted">
                    {label}
                  </p>
                </div>
                <p className={`font-heading text-xl font-bold ${color}`}>
                  {value}
                </p>
              </div>
            ))}
          </div>
          <ClientDebitsSection
            clientId={client.id}
            debito={debito}
            processoId={processoIdFiltro}
          />
          <ClientAguardandoSection clientId={client.id} items={aguardando} />
          <CalculosSalvosSection calculos={calculosSalvos} />
          <BloquearMensagensToggle
            clientId={client.id}
            inicial={client.bloquear_mensagens ?? false}
            temTelefone={temTelefone}
          />
        </div>
      )}

      {tab === "documentos" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-heading text-sm font-bold text-fg">
                Documentos necessários pra dar entrada
              </h3>
              <ChecklistBadge checklist={client.checklist} />
            </div>
            {processes.length > 0 ? (
              <div className="space-y-2">
                <p className="font-body text-xs text-muted">
                  {processes.length === 1
                    ? "Reflete o checklist do processo — marcar/desmarcar aqui já atualiza ele."
                    : "Reflete o checklist de cada processo — como são vários, edite direto no processo correspondente."}
                </p>
                <ChecklistClienteDerivado
                  clientId={client.id}
                  processoId={
                    processes.length === 1 ? processes[0].id : undefined
                  }
                  itensIniciais={client.checklist}
                  readOnly={processes.length > 1}
                />
                <div className="flex flex-wrap gap-2 pt-1">
                  {processes.map((p) => (
                    <Link
                      key={p.id}
                      href={`/dashboard/processos/${p.id}`}
                      className="font-body text-xs text-primary hover:underline"
                    >
                      Editar no processo {p.tipo_acao} →
                    </Link>
                  ))}
                </div>
              </div>
            ) : (
              <ChecklistManager
                origemTipo="cliente"
                origemId={client.id}
                itensIniciais={client.checklist}
              />
            )}
          </div>
          <div className="flex items-center justify-between">
            <p className="font-body text-sm text-muted">
              {documentos.length}{" "}
              {documentos.length === 1 ? "documento" : "documentos"} arquivado
              {documentos.length !== 1 ? "s" : ""}
            </p>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setInssModalAberto(true)}
                className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 font-body text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100"
              >
                <svg
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="h-3.5 w-3.5"
                >
                  <path
                    fillRule="evenodd"
                    d="M11.3 1.046A1 1 0 0112 2v5h4a1 1 0 01.82 1.573l-7 10A1 1 0 018 18v-5H4a1 1 0 01-.82-1.573l7-10a1 1 0 011.12-.38z"
                    clipRule="evenodd"
                  />
                </svg>
                Processar INSS
              </button>
              <button
                onClick={() => setJudicialModalAberto(true)}
                className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 font-body text-xs font-medium text-blue-700 transition-colors hover:bg-blue-100"
              >
                <svg
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="h-3.5 w-3.5"
                >
                  <path
                    fillRule="evenodd"
                    d="M10 2a8 8 0 100 16A8 8 0 0010 2zm1 11H9v-2h2v2zm0-4H9V5h2v4z"
                    clipRule="evenodd"
                  />
                </svg>
                Processar Judicial
              </button>
              <GerarDocumentoButton
                clientId={client.id}
                clientName={client.name}
                modelos={modelos}
                respostasSalvas={client.respostas_extras}
              />
            </div>
          </div>
          <DocumentsSection
            entityType="cliente"
            entityId={client.id}
            documents={documentos}
          />
        </div>
      )}

      {tab === "inss" && (
        <ClienteInssTab
          clienteId={client.id}
          cpfMascarado={cpfMascarado}
          telefoneMascarado={telefoneMascarado}
          emailMascarado={emailMascarado}
          processos={processes}
          controles={controlesInss}
          historico={historicoInss}
          compromissos={compromissosInss}
        />
      )}

      {inssModalAberto && (
        <InssProcessarModal
          clienteId={client.id}
          clienteNome={client.name}
          telefoneCliente={client.phone ?? null}
          responsavelNome={client.responsavel_nome ?? null}
          responsavelTelefone={client.responsavel_telefone ?? null}
          processos={processes}
          onClose={() => setInssModalAberto(false)}
        />
      )}

      {judicialModalAberto && (
        <JudicialProcessarModal
          clienteId={client.id}
          clienteNome={client.name}
          processos={processes}
          onClose={() => setJudicialModalAberto(false)}
        />
      )}

      {tab === "email" && (
        <InboundEmailTab
          clientId={client.id}
          clientName={client.name}
          address={inboundAddress}
          emails={inboundEmails}
        />
      )}
    </div>
  );
}
