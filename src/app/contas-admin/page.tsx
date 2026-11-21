"use client";

/**
 * Painel admin de contas (superadmin) — espelha o que já existe no
 * PrevBot (design doc): listar escritórios, criar escritório novo, ver
 * saúde básica (colaboradores/clientes), desativar, "entrar como".
 *
 * Página client-side simples que consome as rotas já construídas em
 * src/app/api/contas-admin/** (Tasks 10-12) via Authorization: Bearer —
 * nenhuma lógica de provisionamento/sessão vive aqui, só a chamada às
 * rotas que já fazem isso com segurança. Guardado só pela chave
 * CONTAS_ADMIN_KEY (mesmo segredo de /api/contas-admin/login) — sem
 * relação com sessão/cookie de nenhum escritório.
 */

import { useCallback, useEffect, useState } from "react";

const TOKEN_STORAGE_KEY = "contas-admin-token";

interface Saude {
  ok: boolean;
  colaboradores: number;
  clientes: number;
  erro?: string;
}

interface Conta {
  id: string;
  slug: string;
  nome: string;
  ativo: boolean;
  eContaControladora: boolean;
  createdAt: string;
  saude?: Saude;
}

interface ProvisionamentoResultado {
  conta: { id: string; slug: string; nome: string; ativo: boolean };
  adminLogin: string;
  senhaTemporaria: string;
  prevbotApiKey: string;
}

function lerTokenSalvo(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function salvarToken(token: string | null) {
  try {
    if (token) sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    else sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // sessionStorage indisponível (navegação privada etc.) — só perde a
    // conveniência de manter a chave entre reloads, nada crítico.
  }
}

export default function ContasAdminPage() {
  const [token, setToken] = useState<string | null>(null);
  const [hidratado, setHidratado] = useState(false);

  useEffect(() => {
    // Leitura de sessionStorage é client-only (indisponível durante SSR) —
    // roda só depois de montar, mesmo padrão de outras páginas do projeto
    // (ver lembretes-client.tsx).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken(lerTokenSalvo());
    setHidratado(true);
  }, []);

  if (!hidratado) return null;

  return token ? (
    <Painel
      token={token}
      onSair={() => {
        salvarToken(null);
        setToken(null);
      }}
    />
  ) : (
    <TelaDeChave
      onEntrar={(t) => {
        salvarToken(t);
        setToken(t);
      }}
    />
  );
}

function TelaDeChave({ onEntrar }: { onEntrar: (token: string) => void }) {
  const [key, setKey] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const res = await fetch("/api/contas-admin/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.token) {
        setErro(json?.error ?? "Chave inválida.");
        return;
      }
      onEntrar(json.token as string);
    } catch {
      setErro("Falha de rede ao tentar autenticar.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F4F7FE] px-4">
      <form
        onSubmit={entrar}
        className="w-full max-w-sm rounded-xl border border-[#CBD8F0] bg-white p-8 shadow-sm"
      >
        <h1 className="font-body mb-1 text-xl font-bold text-[#001848]">
          Painel de contas
        </h1>
        <p className="font-body mb-6 text-sm text-[#5A6B91]">
          Acesso restrito — informe a chave de administração.
        </p>

        {erro && (
          <div
            role="alert"
            className="font-body mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600"
          >
            {erro}
          </div>
        )}

        <input
          type="password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="Chave de administração"
          autoFocus
          required
          disabled={enviando}
          className="font-body h-11 w-full rounded-lg border border-[#CBD8F0] px-3 text-sm text-[#001848] outline-none focus:border-[#005DFF] disabled:opacity-60"
        />

        <button
          type="submit"
          disabled={enviando || !key}
          className="font-body mt-4 h-11 w-full rounded-lg bg-[#005DFF] text-sm font-bold text-white transition-colors hover:bg-[#0047CC] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {enviando ? "Entrando..." : "Entrar"}
        </button>
      </form>
    </div>
  );
}

function Painel({ token, onSair }: { token: string; onSair: () => void }) {
  const [contas, setContas] = useState<Conta[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [ultimoProvisionamento, setUltimoProvisionamento] =
    useState<ProvisionamentoResultado | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const res = await fetch("/api/contas-admin", {
        headers: { authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onSair();
        return;
      }
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setErro(json?.error ?? "Falha ao listar contas.");
        return;
      }
      setContas(json.contas as Conta[]);
    } catch {
      setErro("Falha de rede ao listar contas.");
    } finally {
      setCarregando(false);
    }
  }, [token, onSair]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregar();
  }, [carregar]);

  async function alternarAtivo(conta: Conta) {
    const res = await fetch(`/api/contas-admin/${conta.id}`, {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ ativo: !conta.ativo }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      alert(json?.error ?? "Falha ao atualizar a conta.");
      return;
    }
    await carregar();
  }

  async function entrarComo(conta: Conta) {
    if (
      !confirm(
        `Entrar como suporte na conta "${conta.nome}"? Isso vai abrir o sistema logado como o usuário de suporte dessa conta nesta mesma aba.`
      )
    ) {
      return;
    }
    const res = await fetch(`/api/contas-admin/${conta.id}/entrar-como`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      // same-origin por padrão já envia/recebe cookies — explícito aqui só
      // pra deixar claro que o Set-Cookie da resposta (createSession) é o
      // que realmente importa: é ele que autentica a próxima navegação.
      credentials: "same-origin",
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      alert(json?.error ?? "Falha ao entrar como suporte nessa conta.");
      return;
    }
    // Achado I3 da revisão final: limpa o token de superadmin do
    // sessionStorage ANTES de navegar pro dashboard impersonado, nesta
    // mesma aba. Sem isso, o token que autoriza provisionar/desativar
    // QUALQUER escritório ficava legível em sessionStorage durante toda a
    // sessão impersonada seguinte — um XSS armazenado em QUALQUER conteúdo
    // controlado pelo locatário (ex: um campo de texto renderizado sem
    // escapar) conseguiria ler esse token, não só dados daquela conta.
    // Não precisa de "onSair" aqui (que também navegaria) — é só limpar o
    // storage; a navegação abaixo troca a aba inteira de qualquer forma.
    try {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // sessionStorage indisponível (navegação privada etc.) — mesmo
      // padrão de salvarToken/lerTokenSalvo acima.
    }
    // Navegação completa (não client-side) de propósito: o Set-Cookie da
    // resposta acima (createSession, dentro da rota entrar-como) já
    // autenticou esta aba como o usuário de suporte — um full reload
    // garante que todo Server Component de /dashboard reavalie a sessão
    // do zero, em vez de reaproveitar algo cacheado da navegação anterior.
    // eslint-disable-next-line react-hooks/immutability
    window.location.href = "/dashboard";
  }

  return (
    <div className="min-h-screen bg-[#F4F7FE] px-6 py-10">
      <div className="mx-auto max-w-5xl">
        <div className="mb-8 flex items-center justify-between">
          <div>
            <h1 className="font-body text-2xl font-bold text-[#001848]">
              Painel de contas
            </h1>
            <p className="font-body text-sm text-[#5A6B91]">
              Escritórios locados — criar, desativar e entrar como suporte.
            </p>
          </div>
          <button
            onClick={onSair}
            className="font-body text-sm font-semibold text-[#5A6B91] hover:text-[#001848]"
          >
            Sair
          </button>
        </div>

        {ultimoProvisionamento && (
          <div className="font-body mb-8 rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-900">
            <p className="mb-2 font-bold">
              Conta &ldquo;{ultimoProvisionamento.conta.nome}&rdquo; criada —
              anote agora, não será mostrado de novo:
            </p>
            <ul className="space-y-1">
              <li>
                <strong>Login do admin:</strong>{" "}
                {ultimoProvisionamento.adminLogin}
              </li>
              <li>
                <strong>Senha temporária:</strong>{" "}
                <code className="rounded bg-amber-100 px-1.5 py-0.5">
                  {ultimoProvisionamento.senhaTemporaria}
                </code>
              </li>
              <li>
                <strong>Chave PrevBot:</strong>{" "}
                <code className="rounded bg-amber-100 px-1.5 py-0.5 break-all">
                  {ultimoProvisionamento.prevbotApiKey}
                </code>
              </li>
            </ul>
            <button
              onClick={() => setUltimoProvisionamento(null)}
              className="mt-3 font-semibold underline"
            >
              Já anotei, esconder
            </button>
          </div>
        )}

        <FormularioCriarConta
          token={token}
          onCriada={(resultado) => {
            setUltimoProvisionamento(resultado);
            carregar();
          }}
        />

        {erro && (
          <div
            role="alert"
            className="font-body mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600"
          >
            {erro}
          </div>
        )}

        <div className="mt-8 overflow-x-auto rounded-xl border border-[#CBD8F0] bg-white">
          <table className="font-body w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E3E9F7] text-[#5A6B91]">
                <th className="px-4 py-3 font-semibold">Escritório</th>
                <th className="px-4 py-3 font-semibold">Slug</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Saúde</th>
                <th className="px-4 py-3 font-semibold">Criada em</th>
                <th className="px-4 py-3 font-semibold">Ações</th>
              </tr>
            </thead>
            <tbody>
              {carregando && !contas && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-6 text-center text-[#5A6B91]"
                  >
                    Carregando...
                  </td>
                </tr>
              )}
              {contas?.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-6 text-center text-[#5A6B91]"
                  >
                    Nenhuma conta cadastrada.
                  </td>
                </tr>
              )}
              {contas?.map((conta) => (
                <tr
                  key={conta.id}
                  className="border-b border-[#E3E9F7] last:border-0"
                >
                  <td className="px-4 py-3 text-[#001848]">
                    {conta.nome}
                    {conta.eContaControladora && (
                      <span className="ml-2 rounded-full bg-[#E3E9F7] px-2 py-0.5 text-xs font-semibold text-[#005DFF]">
                        controladora
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-[#5A6B91]">{conta.slug}</td>
                  <td className="px-4 py-3">
                    <span
                      className={
                        "rounded-full px-2 py-0.5 text-xs font-semibold " +
                        (conta.ativo
                          ? "bg-green-100 text-green-700"
                          : "bg-gray-100 text-gray-600")
                      }
                    >
                      {conta.ativo ? "ativa" : "inativa"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[#5A6B91]">
                    {conta.saude ? (
                      conta.saude.ok ? (
                        <span>
                          {conta.saude.colaboradores} colaborador(es),{" "}
                          {conta.saude.clientes} cliente(s)
                        </span>
                      ) : (
                        <span className="text-red-600" title={conta.saude.erro}>
                          indisponível
                        </span>
                      )
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-3 text-[#5A6B91]">
                    {new Date(conta.createdAt).toLocaleDateString("pt-BR")}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-3">
                      {/* A conta controladora (escritório do próprio
                          Orlando) não tem usuário sintético de suporte —
                          ela nunca passa pelo provisionamento da Task 11
                          que cria esse usuário. "Entrar como" nela sempre
                          devolveria 500 ("Usuário de suporte não
                          encontrado"), então nem oferece o botão, mesmo
                          padrão já usado abaixo para "Desativar". */}
                      {!conta.eContaControladora && (
                        <button
                          onClick={() => entrarComo(conta)}
                          className="font-semibold text-[#005DFF] hover:underline"
                        >
                          Entrar como
                        </button>
                      )}
                      {!conta.eContaControladora && (
                        <button
                          onClick={() => alternarAtivo(conta)}
                          className="font-semibold text-[#5A6B91] hover:underline"
                        >
                          {conta.ativo ? "Desativar" : "Ativar"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function FormularioCriarConta({
  token,
  onCriada,
}: {
  token: string;
  onCriada: (resultado: ProvisionamentoResultado) => void;
}) {
  const [slug, setSlug] = useState("");
  const [nome, setNome] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function criar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const res = await fetch("/api/contas-admin", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ slug, nome }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        // Falhas de provisionamento parcial devolvem contaId/branchId pra
        // inspeção manual (ver route.ts) — mostra tudo que vier, não só a
        // mensagem, já que isso é exatamente quem precisa dessa informação.
        setErro(
          json?.error
            ? `${json.error}${json.contaId ? ` (contaId: ${json.contaId})` : ""}${json.branchId ? ` (branchId: ${json.branchId})` : ""}`
            : "Falha ao criar a conta."
        );
        return;
      }
      setSlug("");
      setNome("");
      onCriada(json as ProvisionamentoResultado);
    } catch {
      setErro("Falha de rede ao criar a conta.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form
      onSubmit={criar}
      className="flex flex-wrap items-end gap-3 rounded-xl border border-[#CBD8F0] bg-white p-5"
    >
      <div className="flex min-w-[200px] flex-1 flex-col gap-1">
        <label className="font-body text-xs font-semibold text-[#5A6B91]">
          Nome do escritório
        </label>
        <input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          placeholder="Silva Advogados"
          required
          disabled={enviando}
          className="font-body h-10 rounded-lg border border-[#CBD8F0] px-3 text-sm text-[#001848] outline-none focus:border-[#005DFF] disabled:opacity-60"
        />
      </div>
      <div className="flex min-w-[160px] flex-1 flex-col gap-1">
        <label className="font-body text-xs font-semibold text-[#5A6B91]">
          Slug (URL)
        </label>
        <input
          value={slug}
          onChange={(e) => setSlug(e.target.value.toLowerCase())}
          placeholder="silva-advogados"
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
          required
          disabled={enviando}
          className="font-body h-10 rounded-lg border border-[#CBD8F0] px-3 text-sm text-[#001848] outline-none focus:border-[#005DFF] disabled:opacity-60"
        />
      </div>
      <button
        type="submit"
        disabled={enviando || !slug || !nome}
        className="font-body h-10 rounded-lg bg-[#005DFF] px-5 text-sm font-bold text-white transition-colors hover:bg-[#0047CC] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {enviando ? "Criando..." : "Criar escritório"}
      </button>
      {erro && (
        <div
          role="alert"
          className="font-body w-full rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600"
        >
          {erro}
        </div>
      )}
    </form>
  );
}
