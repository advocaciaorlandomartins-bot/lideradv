import { notFound } from "next/navigation";
import Link from "next/link";
import { getClientFull, getCidsByCliente } from "@/lib/clients-db";
import { getModelosAtivos } from "@/lib/modelos-db";
import { getControlesByCliente } from "@/lib/controles-db";
import { getHistoricoByCliente } from "@/lib/processo-full-db";
import { getCompromissosByCliente } from "@/lib/compromissos-db";
import { getCalculosByCliente } from "@/lib/calculos-financeiros-db";
import { getTarefasAbertasByCliente } from "@/lib/processo-full-db";
import { montarAvisosCliente } from "@/lib/avisos-cliente";
import { mascararCpf, mascararTelefone, mascararEmail } from "@/lib/mascarar";

export const metadata = { title: "Cliente — LiderAdv" };
import { getSession } from "@/lib/session";
import { hasPermission } from "@/lib/permissoes";
import { podeAcessarCliente } from "@/lib/acesso";
import { getProcessosByClientId } from "@/lib/processos-db";
import { getDocumentosAllByClientId } from "@/lib/documents-db";
import {
  getClientDebito,
  getClientAguardandoResultado,
} from "@/lib/lancamentos-db";
import {
  getAddressByClientId,
  getEmailsByClientId,
  setupInboundEmailTables,
} from "@/lib/inbound-emails-db";
import {
  getEtiquetasDeCliente,
  getCatalogoEtiquetas,
} from "@/lib/etiquetas-db";
import DeleteClientButton from "@/components/dashboard/clients/delete-client-button";
import EtiquetaPicker from "@/components/dashboard/etiquetas/etiqueta-picker";
import ClienteDetailTabs from "@/components/dashboard/clients/cliente-detail-tabs";
import LgpdActions from "@/components/dashboard/clients/lgpd-actions";
import AgendarVideochamadaButton from "@/components/dashboard/clients/agendar-videochamada-button";
import { ChevronRightIcon } from "@/components/icons";

export const dynamic = "force-dynamic";

const AVATAR_COLORS = [
  "bg-blue-100 text-blue-700",
  "bg-emerald-100 text-emerald-700",
  "bg-violet-100 text-violet-700",
  "bg-amber-100 text-amber-700",
  "bg-rose-100 text-rose-700",
  "bg-cyan-100 text-cyan-700",
];

function avatarColor(name: string) {
  return AVATAR_COLORS[name.charCodeAt(0) % AVATAR_COLORS.length];
}

function initials(name: string) {
  const parts = name.split(" ").filter(Boolean);
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default async function ClienteDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; processo_id?: string }>;
}) {
  const session = await getSession();
  if (!session || !hasPermission(session, "clientes", "ver")) notFound();

  const { id } = await params;
  if (!(await podeAcessarCliente(session, id))) notFound();

  const podeVerFinanceiro = hasPermission(session, "financeiro", "ver");
  const { tab: tabParam, processo_id: processoIdFiltro } = await searchParams;
  const validTabs = [
    "geral",
    "processos",
    "financeiro",
    "documentos",
    "email",
    "inss",
  ] as const;
  type Tab = (typeof validTabs)[number];
  const tabPedida = validTabs.includes(tabParam as Tab)
    ? (tabParam as Tab)
    : "geral";
  // Aba Financeiro dentro do cliente ignorava a permissão de Financeiro —
  // quem tinha "financeiro" desmarcado ainda via débito/valor em causa de
  // qualquer cliente só indo direto pra ?tab=financeiro.
  const initialTab: Tab =
    tabPedida === "financeiro" && !podeVerFinanceiro ? "geral" : tabPedida;
  // Garantir que as tabelas de inbound email existam (idempotente)
  await setupInboundEmailTables().catch(() => null);

  const [
    client,
    processes,
    documentos,
    debito,
    aguardando,
    inboundAddress,
    etiquetas,
    catalogoEtiquetas,
    modelos,
    cids,
    controlesInss,
    historicoInss,
    compromissosInss,
    calculosSalvos,
    tarefasAbertas,
  ] = await Promise.all([
    getClientFull(id),
    getProcessosByClientId(id),
    getDocumentosAllByClientId(id),
    // Sem permissão de Financeiro, nem busca o valor real — passar pra um
    // Client Component e só esconder na UI ainda vaza o dado no payload.
    podeVerFinanceiro
      ? getClientDebito(id)
      : Promise.resolve({ totalPendente: 0, totalPago: 0, items: [] }),
    podeVerFinanceiro ? getClientAguardandoResultado(id) : Promise.resolve([]),
    getAddressByClientId(id).catch(() => null),
    getEtiquetasDeCliente(id),
    getCatalogoEtiquetas(),
    getModelosAtivos(),
    getCidsByCliente(id),
    getControlesByCliente(id),
    getHistoricoByCliente(id),
    getCompromissosByCliente(id),
    getCalculosByCliente(id),
    getTarefasAbertasByCliente(id),
  ]);
  if (!client) notFound();

  // Visão Geral — aviso unificado de perícia/compromisso/controle/tarefa
  // pendente (PrazoPREV comando — pedido do Orlando em 20/12/2026, caso
  // real de uma perícia marcada que não aparecia em lugar nenhum da ficha).
  const avisos = montarAvisosCliente(
    compromissosInss,
    controlesInss,
    tarefasAbertas
  );

  const podeEditarEtiquetas = hasPermission(session, "clientes", "editar");
  const podeCriarCategoriaNova = hasPermission(
    session,
    "configuracoes",
    "editar"
  );

  const inboundEmails = inboundAddress
    ? await getEmailsByClientId(id).catch(() => [])
    : [];

  return (
    <div className="space-y-5">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1.5 font-body text-sm text-muted">
        <Link
          href="/dashboard/clientes"
          className="hover:text-primary transition-colors duration-150"
        >
          Clientes
        </Link>
        <ChevronRightIcon className="h-3.5 w-3.5" />
        <span className="truncate max-w-xs font-semibold text-fg">
          {client.name}
        </span>
      </nav>

      {/* Header card */}
      <div className="rounded-xl border border-border bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-center gap-4">
            <div
              className={`flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-full font-heading text-xl font-semibold ${avatarColor(client.name)}`}
            >
              {initials(client.name)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-heading text-2xl font-semibold text-fg">
                  {client.name}
                </h1>
                <span
                  className={`rounded px-1.5 py-0.5 font-body text-[11px] font-bold tracking-wide ${
                    client.type === "PF"
                      ? "bg-blue-50 text-blue-600"
                      : "bg-violet-50 text-violet-600"
                  }`}
                >
                  {client.type}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-body text-xs font-semibold ${
                    client.status === "ativo"
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      client.status === "ativo"
                        ? "bg-emerald-500"
                        : "bg-slate-400"
                    }`}
                  />
                  {client.status === "ativo" ? "Ativo" : "Inativo"}
                </span>
              </div>
              <p className="mt-0.5 font-body text-sm text-muted">
                {client.doc} · Cliente desde {client.since}
              </p>
              {/* CIDs identificados — resumo compacto junto do nome, pedido
                  do Orlando: antes só aparecia lá embaixo na aba Visão
                  Geral, obrigando rolar a tela pra tirar a dúvida sobre o
                  diagnóstico. Detalhe (médico/data) no hover; clique abre
                  o documento de origem quando existe. */}
              {cids.length > 0 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {cids.map((c) => {
                    const doc = c.documentoId
                      ? documentos.find((d) => d.id === c.documentoId)
                      : null;
                    const tooltip = [
                      c.descricao,
                      c.medicoNome &&
                        `Dr(a). ${c.medicoNome}${c.medicoCrm ? ` (${c.medicoCrm})` : ""}`,
                      c.dataDocumento &&
                        new Date(
                          c.dataDocumento + "T12:00:00"
                        ).toLocaleDateString("pt-BR"),
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    const chipCls =
                      "inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 font-body text-xs font-semibold text-violet-700 transition-colors";
                    return doc ? (
                      <a
                        key={c.id}
                        href={`/api/documentos/download?id=${doc.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={tooltip || undefined}
                        className={`${chipCls} hover:bg-violet-100`}
                      >
                        {c.cid}
                        {c.descricao ? ` — ${c.descricao}` : ""}
                      </a>
                    ) : (
                      <span
                        key={c.id}
                        title={tooltip || undefined}
                        className={chipCls}
                      >
                        {c.cid}
                        {c.descricao ? ` — ${c.descricao}` : ""}
                      </span>
                    );
                  })}
                </div>
              )}
              <div className="mt-2">
                <EtiquetaPicker
                  entidade="cliente"
                  entidadeId={client.id}
                  etiquetas={etiquetas}
                  catalogo={catalogoEtiquetas}
                  podeEditar={podeEditarEtiquetas}
                  podeCriarCategoriaNova={podeCriarCategoriaNova}
                />
              </div>
            </div>
          </div>

          {/* Actions — exclusão fica só na Zona de risco lá embaixo; não
              deixa uma ação destrutiva solta ao lado de ações rotineiras
              aqui em cima. */}
          <div className="flex flex-wrap gap-2">
            <AgendarVideochamadaButton
              clienteId={client.id}
              clienteNome={client.name}
            />
            <Link
              href={`/dashboard/clientes/${client.id}/editar`}
              className="flex h-9 items-center whitespace-nowrap rounded-lg border border-border px-4 font-body text-sm font-semibold text-fg transition-colors hover:border-primary hover:text-primary"
            >
              Editar cadastro
            </Link>
          </div>
        </div>
      </div>

      {/* Tabbed content */}
      <ClienteDetailTabs
        client={client}
        processes={processes}
        debito={debito}
        aguardando={aguardando}
        documentos={documentos}
        inboundAddress={inboundAddress}
        inboundEmails={inboundEmails}
        initialTab={initialTab}
        podeVerFinanceiro={podeVerFinanceiro}
        modelos={modelos}
        processoIdFiltro={processoIdFiltro ?? null}
        controlesInss={controlesInss}
        historicoInss={historicoInss}
        compromissosInss={compromissosInss}
        cpfMascarado={mascararCpf(client.doc)}
        telefoneMascarado={mascararTelefone(client.phone)}
        emailMascarado={mascararEmail(client.email)}
        calculosSalvos={calculosSalvos}
        avisos={avisos}
      />

      {/* LGPD — only for Administrador */}
      {session.categoria === "Administrador(a)" && (
        <LgpdActions clienteId={client.id} />
      )}

      {/* Danger zone */}
      <div className="rounded-xl border border-red-200 bg-red-50 p-5">
        <h3 className="font-heading text-sm font-semibold text-red-700 mb-3">
          Zona de risco
        </h3>
        <div className="flex flex-wrap gap-3">
          <DeleteClientButton id={client.id} />
        </div>
      </div>
    </div>
  );
}
