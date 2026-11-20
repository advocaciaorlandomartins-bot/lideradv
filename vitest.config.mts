import path from "path";
import { fileURLToPath } from "url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

const config = {
  // Task 11 é a primeira a testar um route.ts de src/app/api diretamente —
  // esses arquivos importam libs via o alias "@/lib/..." (igual ao resto do
  // app), igual ao tsconfig.json ("@/*": ["./src/*"]), mas o Vitest não lia
  // esse tsconfig por conta própria até agora (nenhum teste anterior
  // precisava, porque todo src/lib/*.ts só importa outro lib por caminho
  // relativo). Resolve manualmente aqui em vez de adicionar um plugin novo.
  resolve: {
    alias: {
      "@": path.resolve(rootDir, "./src"),
    },
  },
  test: {
    environment: "node",
    // CONTROLE_DATABASE_URL: contas-db.ts chama neon(...) no top-level do
    // módulo. Quando um teste faz vi.mock("./contas-db") sem factory
    // (automock), o Vitest precisa carregar o módulo real primeiro pra
    // descobrir o formato dos exports antes de substituí-los por stubs —
    // isso executa o neon(...) de verdade, que lança se a env var não
    // existir, mesmo o teste nunca chamando nenhuma função real depois.
    // Valor fictício: nenhuma conexão de rede chega a ser feita, porque
    // os exports já estão mockados quando os testes de fato chamam algo.
    env: {
      CONTROLE_DATABASE_URL: "postgresql://test:test@localhost/test",
    },
  },
};

export default config;
