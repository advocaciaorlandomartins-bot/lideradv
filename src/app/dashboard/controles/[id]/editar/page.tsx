import { notFound } from "next/navigation";
import Link from "next/link";
import { ClipboardListIcon } from "@/components/icons";
import { getSession } from "@/lib/session";
import { hasPermission } from "@/lib/permissoes";
import {
  getControleById,
  getClientesForControle,
  getProcessosForControle,
  getUsuariosForControle,
  getLocaisAudiencia,
  getLocaisPericia,
} from "@/lib/controles-db";
import {
  getCargaColaboradores,
  filtrarCargaPorPermissao,
} from "@/lib/controladoria-db";
import { getColaboradorIdForUser } from "@/lib/usuarios-db";
import { getTipoConfig } from "@/lib/controles-types";
import { getConfigPrazosInss } from "@/lib/prazos-inss-db";
import ControleForm from "@/components/dashboard/controles/controle-form";

export const metadata = { title: "Editar Controle — LiderAdv" };
export const dynamic = "force-dynamic";

export default async function EditarControlePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getSession();
  if (!session || !hasPermission(session, "controles", "editar")) notFound();

  const { id } = await params;

  const [
    controle,
    clientes,
    processos,
    usuarios,
    locais,
    locaisPericia,
    carga,
    meuColaboradorId,
    configPrazosInss,
  ] = await Promise.all([
    getControleById(id),
    getClientesForControle(),
    getProcessosForControle(),
    getUsuariosForControle(),
    getLocaisAudiencia(),
    getLocaisPericia(),
    getCargaColaboradores(),
    getColaboradorIdForUser(session.id),
    getConfigPrazosInss(),
  ]);
  const cargaFiltrada = filtrarCargaPorPermissao(
    carga,
    hasPermission(session, "processos_ver_todos", "ver"),
    meuColaboradorId
  );

  if (!controle) notFound();

  const tipoConfig = getTipoConfig(controle.tipo);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold text-fg flex items-center gap-2">
          <ClipboardListIcon className="h-6 w-6 text-primary" />
          Editar — {tipoConfig.label}
        </h1>
        <nav className="mt-1" aria-label="Navegação">
          <ol className="flex items-center gap-1.5 font-body text-xs text-muted">
            <li>
              <Link
                href="/dashboard"
                className="hover:text-primary transition-colors"
              >
                Início
              </Link>
            </li>
            <li className="select-none">›</li>
            <li>
              <Link
                href={`/dashboard/controles?tipo=${controle.tipo}`}
                className="hover:text-primary transition-colors"
              >
                {tipoConfig.label}
              </Link>
            </li>
            <li className="select-none">›</li>
            <li className="text-fg font-medium">Editar</li>
          </ol>
        </nav>
      </div>

      <ControleForm
        controle={controle}
        tipoInicial={controle.tipo}
        clientes={clientes}
        processos={processos}
        usuarios={usuarios}
        locais={locais}
        locaisPericia={locaisPericia}
        carga={cargaFiltrada}
        configPrazosInss={configPrazosInss}
        isAdmin={hasPermission(session, "configuracoes", "editar")}
        meuNome={session.nome}
      />
    </div>
  );
}
