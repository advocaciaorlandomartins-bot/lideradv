const NEON_API_BASE = "https://console.neon.tech/api/v2";

interface NeonCriarBranchResponse {
  branch?: { id?: string };
  databases?: Array<{ name?: string }>;
  roles?: Array<{ name?: string }>;
}

interface NeonConnectionUriResponse {
  uri?: string;
}

/**
 * Cria um novo branch Neon a partir do branch "molde" (schema migrado, zero
 * dados de cliente) para provisionar o banco de uma conta nova.
 *
 * Fluxo (API REST do Neon, v2):
 * 1. POST /projects/{project_id}/branches — cria o branch a partir do molde
 *    (NEON_BRANCH_MOLDE_ID) e já pede um endpoint read_write, senão o branch
 *    não tem compute e não dá pra conectar nele.
 * 2. GET /projects/{project_id}/connection_uri — o create não devolve a
 *    connection string; é preciso buscar separadamente, usando o banco/role
 *    herdados do branch pai (devolvidos no passo 1).
 */
export async function criarBranchParaConta(
  slug: string
): Promise<{ branchId: string; databaseUrl: string }> {
  const apiKey = process.env.NEON_API_KEY;
  const projectId = process.env.NEON_PROJECT_ID;
  const brancheMoldeId = process.env.NEON_BRANCH_MOLDE_ID;

  if (!apiKey || !projectId || !brancheMoldeId) {
    throw new Error(
      "NEON_API_KEY, NEON_PROJECT_ID e NEON_BRANCH_MOLDE_ID precisam estar definidas para provisionar um branch Neon."
    );
  }

  const createResponse = await fetch(
    `${NEON_API_BASE}/projects/${projectId}/branches`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        branch: {
          name: slug,
          parent_id: brancheMoldeId,
        },
        endpoints: [{ type: "read_write" }],
      }),
    }
  );

  if (!createResponse.ok) {
    throw new Error(
      `Falha ao criar branch Neon para a conta "${slug}": HTTP ${createResponse.status}`
    );
  }

  const createData: NeonCriarBranchResponse = await createResponse.json();
  const branchId = createData.branch?.id;
  const databaseName = createData.databases?.[0]?.name;
  const roleName = createData.roles?.[0]?.name;

  if (!branchId || !databaseName || !roleName) {
    throw new Error(
      `Resposta inesperada da API Neon ao criar branch para a conta "${slug}".`
    );
  }

  const connectionUriUrl = new URL(
    `${NEON_API_BASE}/projects/${projectId}/connection_uri`
  );
  connectionUriUrl.searchParams.set("branch_id", branchId);
  connectionUriUrl.searchParams.set("database_name", databaseName);
  connectionUriUrl.searchParams.set("role_name", roleName);

  const uriResponse = await fetch(connectionUriUrl.toString(), {
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
  });

  if (!uriResponse.ok) {
    throw new Error(
      `Falha ao obter a connection string do branch "${branchId}": HTTP ${uriResponse.status}`
    );
  }

  const uriData: NeonConnectionUriResponse = await uriResponse.json();
  const databaseUrl = uriData.uri;

  if (!databaseUrl) {
    throw new Error(
      `Resposta inesperada da API Neon ao obter a connection string do branch "${branchId}".`
    );
  }

  return { branchId, databaseUrl };
}
