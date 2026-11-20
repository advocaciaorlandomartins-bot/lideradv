module.exports = {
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
