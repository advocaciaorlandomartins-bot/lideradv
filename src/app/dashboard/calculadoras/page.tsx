import { getSession } from "@/lib/session";
import { hasPermission } from "@/lib/permissoes";
import { getClientesForControle } from "@/lib/controles-db";
import CalculadorasContent from "@/components/dashboard/calculadoras/calculadoras-content";

export const metadata = { title: "Calculadoras — LiderAdv" };
export const dynamic = "force-dynamic";

export default async function CalculadorasPage() {
  const session = await getSession();
  const podeSalvarNoCliente =
    !!session && hasPermission(session, "clientes", "ver");
  const clientes = podeSalvarNoCliente ? await getClientesForControle() : [];

  return (
    <CalculadorasContent
      clientes={clientes}
      podeSalvarNoCliente={podeSalvarNoCliente}
    />
  );
}
