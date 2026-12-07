import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
import { hasPermission } from "@/lib/permissoes";
import { getEscritorioConfig } from "@/lib/escritorio-db";
import { getMensagensConfig } from "@/lib/mensagens-config-db";
import { agentesEstaoAtivos } from "@/lib/config-agentes-db";
import { listarFeriados } from "@/lib/feriados-db";
import { getConfigPrazosInss } from "@/lib/prazos-inss-db";
import ConfigTabs from "@/components/dashboard/configuracoes/config-tabs";

export const metadata = { title: "Configurações — LiderAdv" };
export const dynamic = "force-dynamic";

export default async function ConfiguracoesPage() {
  const user = await getSession();
  if (!user || !hasPermission(user, "configuracoes", "ver")) notFound();

  const [config, mensagensConfig, agentesAtivos, feriados, configPrazosInss] =
    await Promise.all([
      getEscritorioConfig(),
      getMensagensConfig(),
      agentesEstaoAtivos(),
      listarFeriados(),
      getConfigPrazosInss(),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-2xl font-bold text-fg">
          Configurações
        </h1>
        <p className="font-body text-sm text-muted mt-1">
          Dados do escritório e mensagens automáticas. A comissão de cada
          colaborador é configurada no cadastro dele, em Colaboradores.
        </p>
      </div>

      <ConfigTabs
        config={config}
        mensagensConfig={mensagensConfig}
        agentesAtivos={agentesAtivos}
        feriados={feriados}
        configPrazosInss={configPrazosInss}
      />
    </div>
  );
}
