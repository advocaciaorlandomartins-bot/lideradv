import Link from "next/link";
import { getSession } from "@/lib/session";
import { hasPermission } from "@/lib/permissoes";
import { notFound, redirect } from "next/navigation";
import { getAllColaboradores } from "@/lib/colaboradores-db";
import { getAllClients } from "@/lib/clients-db";
import { getModelosAtivos } from "@/lib/modelos-db";
import NovoEnvelope from "@/components/dashboard/assinaturas/novo-envelope";
import { ChevronRightIcon } from "@/components/icons";

export const metadata = { title: "Novo Envelope — LiderAdv" };
export const dynamic = "force-dynamic";

export default async function NovoEnvelopePage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!hasPermission(session, "assinaturas", "criar")) notFound();

  const [colaboradores, clientes, modelos] = await Promise.all([
    getAllColaboradores(),
    getAllClients(),
    getModelosAtivos(),
  ]);

  const modelosOpts = modelos.map((m) => ({
    id: m.id,
    titulo: m.titulo,
    categoria: m.categoria,
    requerResponsavelLegal: m.requer_responsavel_legal,
    perguntasExtras: m.perguntas_extras ?? [],
    // Documento tem bloco signatureLineAdvogados (linha de assinatura por
    // advogado) — dispara a checklist "quais advogados assinam" no Passo 3.
    temAssinaturaAdvogados:
      m.conteudo_blocks?.some((b) => b.type === "signatureLineAdvogados") ??
      false,
  }));

  const colaboradoresOpts = colaboradores
    .filter((c) => c.status === "ativo")
    .map((c) => ({ id: c.id, nome: c.nome, email: c.email ?? "" }));

  // Mesmo critério de getAdvogadosParaDocumento (ativo + OAB número e UF
  // completos) — mas aqui precisa de id/email (pra virar assinante do
  // envelope), que aquela função não devolve por ser usada só pra montar
  // texto do documento.
  const advogadosOpts = colaboradores
    .filter((c) => c.status === "ativo" && c.oab && c.oab_uf)
    .map((c) => ({ id: c.id, nome: c.nome, email: c.email ?? "" }));

  const clientesOpts = clientes.map((c) => ({
    id: c.id,
    nome: c.name,
    email: c.email ?? "",
    menorIncapaz: c.menor_incapaz ?? false,
    responsavelNome: c.responsavel_nome ?? "",
    responsavelEmail: c.responsavel_email ?? "",
  }));

  return (
    <div className="space-y-6">
      <nav className="flex items-center gap-1.5 font-body text-sm text-muted">
        <Link
          href="/dashboard/assinaturas"
          className="transition-colors hover:text-primary"
        >
          Assinaturas
        </Link>
        <ChevronRightIcon className="h-3.5 w-3.5" />
        <span className="font-semibold text-fg">Novo envelope</span>
      </nav>

      <div>
        <h1 className="font-heading text-3xl font-semibold text-fg">
          Novo envelope
        </h1>
        <p className="mt-1 font-body text-sm text-muted">
          Prepare os documentos e defina quem deve assinar.
        </p>
      </div>

      <NovoEnvelope
        userLogin={session.login}
        colaboradores={colaboradoresOpts}
        advogados={advogadosOpts}
        clientes={clientesOpts}
        modelos={modelosOpts}
      />
    </div>
  );
}
