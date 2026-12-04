"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { salvarEnvelopeAction } from "@/lib/assinaturas-actions";
import {
  CheckIcon,
  PlusIcon,
  TrashIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  ChevronDownIcon,
} from "@/components/icons";

/* ─── types ─── */
type SigTipo = "eu_mesmo" | "colaborador" | "cliente" | "outro";
type SigPapel = "assinante" | "testemunha" | "avalista";

interface Assinante {
  key: string;
  tipo: SigTipo;
  nome: string;
  email: string;
  papel: SigPapel;
  valEmail: boolean;
  valSelfie: boolean;
  valDocumento: boolean;
  valAssinaturaDesenhada: boolean;
  // used only for select lookup
  refId?: string;
}

interface PerguntaExtra {
  tag: string;
  label: string;
}

interface ModeloOpt {
  id: string;
  titulo: string;
  categoria: string | null;
  requerResponsavelLegal: boolean;
  perguntasExtras: PerguntaExtra[];
  /** Tem bloco signatureLineAdvogados (linha de assinatura por advogado). */
  temAssinaturaAdvogados: boolean;
}

interface Props {
  userLogin: string;
  colaboradores: { id: string; nome: string; email: string }[];
  /** Advogados ativos com OAB completa — mesmo critério de {{advogados}}. */
  advogados: { id: string; nome: string; email: string }[];
  clientes: {
    id: string;
    nome: string;
    email: string;
    menorIncapaz: boolean;
    responsavelNome: string;
    responsavelEmail: string;
  }[];
  modelos: ModeloOpt[];
}

/* ─── helpers ─── */
function uid() {
  return Math.random().toString(36).slice(2);
}

/** Select com busca por nome — os <select> nativos de cliente/colaborador
 * listavam todo mundo sem filtro, inutilizável com muitos cadastros. */
function SearchSelect({
  value,
  onChange,
  options,
  placeholder,
}: {
  value: string;
  onChange: (id: string) => void;
  options: { id: string; nome: string }[];
  placeholder: string;
}) {
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState(false);
  const selecionado = options.find((o) => o.id === value);
  const filtrados = options
    .filter((o) => o.nome.toLowerCase().includes(busca.trim().toLowerCase()))
    .slice(0, 50);

  return (
    <div className="relative">
      <input
        type="text"
        value={aberto ? busca : (selecionado?.nome ?? "")}
        onChange={(e) => {
          setBusca(e.target.value);
          setAberto(true);
        }}
        onFocus={() => {
          setBusca("");
          setAberto(true);
        }}
        onBlur={() => setTimeout(() => setAberto(false), 150)}
        placeholder={placeholder}
        className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-fg placeholder:text-muted/60 focus:outline-none focus:ring-2 focus:ring-primary/30"
      />
      {aberto && (
        <div className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-border bg-white shadow-lg">
          {value && (
            <button
              type="button"
              onMouseDown={() => {
                onChange("");
                setBusca("");
                setAberto(false);
              }}
              className="block w-full px-3 py-2 text-left font-body text-xs text-muted hover:bg-slate-50"
            >
              Limpar seleção
            </button>
          )}
          {filtrados.length === 0 ? (
            <p className="px-3 py-2 font-body text-sm text-muted">
              Nenhum resultado.
            </p>
          ) : (
            filtrados.map((o) => (
              <button
                key={o.id}
                type="button"
                onMouseDown={() => {
                  onChange(o.id);
                  setBusca("");
                  setAberto(false);
                }}
                className={`block w-full px-3 py-2 text-left font-body text-sm hover:bg-slate-50 ${
                  o.id === value
                    ? "bg-primary/5 font-semibold text-primary"
                    : "text-fg"
                }`}
              >
                {o.nome}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

const STEP_LABELS = [
  "Envelope",
  "Documentos",
  "Assinantes",
  "Notificações",
  "Revisão",
];

function StepBar({ step }: { step: number }) {
  return (
    <ol className="flex items-center gap-0 font-body text-xs">
      {STEP_LABELS.map((label, i) => {
        const idx = i + 1;
        const done = step > idx;
        const active = step === idx;
        return (
          <li key={label} className="flex items-center">
            <div className="flex flex-col items-center gap-1">
              <div
                className={`flex h-7 w-7 items-center justify-center rounded-full border-2 font-semibold transition-colors
                  ${done ? "border-primary bg-primary text-white" : active ? "border-primary bg-white text-primary" : "border-border bg-white text-muted"}`}
              >
                {done ? <CheckIcon className="h-3.5 w-3.5" /> : idx}
              </div>
              <span
                className={`hidden sm:block whitespace-nowrap ${active ? "font-semibold text-primary" : done ? "text-primary" : "text-muted"}`}
              >
                {label}
              </span>
            </div>
            {i < STEP_LABELS.length - 1 && (
              <div
                className={`mx-1 h-0.5 w-8 sm:w-12 flex-shrink-0 rounded ${done ? "bg-primary" : "bg-border"}`}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}

/* ─── main ─── */
export default function NovoEnvelope({
  userLogin,
  colaboradores,
  advogados,
  clientes,
  modelos,
}: Props) {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 1
  const [nome, setNome] = useState("");
  const [prazo, setPrazo] = useState("");
  const [clienteId, setClienteId] = useState("");

  // Step 2
  const [modelosSelecionados, setModelosSelecionados] = useState<string[]>([]);
  const [buscaModelo, setBuscaModelo] = useState("");
  // Respostas de perguntas_extras (ex: b.1 a b.5 do Formulário LOAS) —
  // chave é a tag, valor a resposta digitada. Sem isso o documento enviado
  // pro TramitaSign saía com {{pergunta_b1}} cru, sem substituir — o
  // envelope aqui monta o PDF real direto, não passa pelo modal "Gerar
  // Documento" (única tela que já pedia essas respostas antes).
  const [respostas, setRespostas] = useState<Record<string, string>>({});

  // Pré-preenche com o que já foi respondido antes pra esse cliente (em
  // "Gerar Documento" ou num envelope anterior) — sem isso, o usuário
  // tinha que digitar tudo de novo mesmo já tendo respondido uma vez.
  // Troca de cliente troca as respostas exibidas (as de antes não valem
  // mais pra esse cliente novo); a resposta salva só é sobrescrita quando
  // o envelope é de fato enviado.
  useEffect(() => {
    if (!clienteId) return;
    let cancelado = false;
    fetch(`/api/clientes/${clienteId}/respostas-extras`)
      .then((res) => (res.ok ? res.json() : { respostas: {} }))
      .then((data) => {
        if (!cancelado) setRespostas(data.respostas ?? {});
      })
      .catch(() => {
        if (!cancelado) setRespostas({});
      });
    return () => {
      cancelado = true;
    };
  }, [clienteId]);

  // Step 3
  const [assinantes, setAssinantes] = useState<Assinante[]>([]);

  // Documentos selecionados incluem algum com signatureLineAdvogados — essa
  // é a lista "oficial" citada no texto (todos os advogados ativos), mas
  // quem de fato PRECISA assinar pode ser um subconjunto (ex: só quem está
  // levando o caso) — daí a checklist abaixo em vez de adicionar todos sem
  // perguntar.
  const precisaAssinaturaAdvogados = modelos.some(
    (m) => modelosSelecionados.includes(m.id) && m.temAssinaturaAdvogados
  );

  // Pré-marca todos os advogados ativos na primeira vez que a checklist
  // aparece (reflete o texto do documento, que já cita todos) — só uma vez
  // por envelope, pra não reencher sozinho depois que o usuário desmarcar
  // alguém.
  const advogadosPrePopulados = useRef(false);
  useEffect(() => {
    if (!precisaAssinaturaAdvogados || advogadosPrePopulados.current) return;
    advogadosPrePopulados.current = true;
    setAssinantes((prev) => {
      const jaTem = new Set(
        prev
          .filter((a) => a.tipo === "colaborador")
          .map((a) => a.refId)
          .filter(Boolean)
      );
      const novos = advogados
        .filter((adv) => adv.email && !jaTem.has(adv.id))
        .map(
          (adv): Assinante => ({
            key: uid(),
            tipo: "colaborador",
            nome: adv.nome,
            email: adv.email,
            papel: "assinante",
            valEmail: true,
            valSelfie: false,
            valDocumento: false,
            valAssinaturaDesenhada: false,
            refId: adv.id,
          })
        );
      return novos.length > 0 ? [...prev, ...novos] : prev;
    });
  }, [precisaAssinaturaAdvogados, advogados]);

  function toggleAdvogadoAssinante(adv: {
    id: string;
    nome: string;
    email: string;
  }) {
    setAssinantes((prev) => {
      const existe = prev.some(
        (a) => a.tipo === "colaborador" && a.refId === adv.id
      );
      if (existe) {
        return prev.filter(
          (a) => !(a.tipo === "colaborador" && a.refId === adv.id)
        );
      }
      return [
        ...prev,
        {
          key: uid(),
          tipo: "colaborador",
          nome: adv.nome,
          email: adv.email,
          papel: "assinante",
          valEmail: true,
          valSelfie: false,
          valDocumento: false,
          valAssinaturaDesenhada: false,
          refId: adv.id,
        },
      ];
    });
  }
  const [newTipo, setNewTipo] = useState<SigTipo>("eu_mesmo");
  const [newNome, setNewNome] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPapel, setNewPapel] = useState<SigPapel>("assinante");
  const [newValEmail, setNewValEmail] = useState(true);
  const [newValSelfie, setNewValSelfie] = useState(false);
  const [newValDoc, setNewValDoc] = useState(false);
  const [newValAssinaturaDesenhada, setNewValAssinaturaDesenhada] =
    useState(false);
  const [newRefId, setNewRefId] = useState("");

  // Step 4
  const [notifAssinantes, setNotifAssinantes] = useState(true);
  const [notifCriador, setNotifCriador] = useState(true);
  const [notifEscritorio, setNotifEscritorio] = useState(false);

  /* ─── seleção de modelos ─── */
  function toggleModelo(id: string) {
    setModelosSelecionados((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function moveModelo(index: number, dir: -1 | 1) {
    setModelosSelecionados((prev) => {
      const target = index + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  const modelosFiltrados = modelos.filter((m) =>
    m.titulo.toLowerCase().includes(buscaModelo.trim().toLowerCase())
  );

  const modelosComPerguntas = modelos.filter(
    (m) => modelosSelecionados.includes(m.id) && m.perguntasExtras.length > 0
  );

  function setResposta(tag: string, valor: string) {
    setRespostas((prev) => ({ ...prev, [tag]: valor }));
  }

  const clienteSelecionado = clientes.find((c) => c.id === clienteId);
  const clienteMenorIncapaz = clienteSelecionado?.menorIncapaz ?? false;

  // Sem isso, sempre que o cliente era menor/incapaz alguém tinha que
  // lembrar manualmente de escolher a versão "com responsável legal" do
  // modelo — mesmo quando os dois modelos existem só pra essa distinção.
  // Só sugere automaticamente na primeira entrada no passo 2 (nada
  // selecionado ainda); depois disso a escolha do usuário nunca é mexida
  // sozinha.
  function irParaModelos() {
    if (modelosSelecionados.length === 0) {
      const sugeridos = modelos.filter(
        (m) => m.requerResponsavelLegal === clienteMenorIncapaz
      );
      if (sugeridos.length > 0)
        setModelosSelecionados(sugeridos.map((m) => m.id));
    }
    setStep(2);
  }

  /* ─── add signer ─── */
  function fillFromRef(tipo: SigTipo, refId: string) {
    if (tipo === "eu_mesmo") {
      setNewNome(userLogin);
      setNewEmail("");
      return;
    }
    if (tipo === "colaborador") {
      const c = colaboradores.find((x) => x.id === refId);
      if (c) {
        setNewNome(c.nome);
        setNewEmail(c.email);
      }
      return;
    }
    if (tipo === "cliente") {
      const c = clientes.find((x) => x.id === refId);
      if (c) {
        // Menor/incapaz não tem e-mail próprio pra receber/assinar — usa o
        // do responsável legal cadastrado, quando existir. Evita o usuário
        // ter que digitar isso toda vez manualmente (achado real: campo
        // ficava em branco mesmo com o responsável já tendo e-mail no
        // cadastro do cliente). O nome tem que acompanhar: quem assina de
        // fato é o responsável (verifica identidade e CPF dele ao vivo no
        // TramitaSign) — deixar o nome do cliente aqui gerava um
        // certificado de assinatura com o nome de uma pessoa e o CPF de
        // outra (achado real: 3 documentos de um cliente menor saíram
        // assinados como "[nome do menor]" mas com o CPF da mãe).
        const usaResponsavel = c.menorIncapaz && c.responsavelEmail;
        setNewNome(usaResponsavel ? c.responsavelNome || c.nome : c.nome);
        setNewEmail(usaResponsavel ? c.responsavelEmail : c.email);
      }
      return;
    }
  }

  function addAssinante() {
    if (!newNome.trim() || !newEmail.trim()) return;
    setAssinantes((prev) => [
      ...prev,
      {
        key: uid(),
        tipo: newTipo,
        nome: newNome.trim(),
        email: newEmail.trim(),
        papel: newPapel,
        valEmail: newValEmail,
        valSelfie: newValSelfie,
        valDocumento: newValDoc,
        valAssinaturaDesenhada: newValAssinaturaDesenhada,
        refId: newRefId,
      },
    ]);
    setNewNome("");
    setNewEmail("");
    setNewRefId("");
  }

  /* ─── submit ─── */
  async function submit(enviar: boolean) {
    setSaving(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.set("nome", nome.trim());
      fd.set("prazo", prazo);
      fd.set("cliente_id", clienteId);
      fd.set("enviar", enviar ? "1" : "0");
      fd.set("notif_assinantes", notifAssinantes ? "1" : "0");
      fd.set("notif_criador", notifCriador ? "1" : "0");
      fd.set("notif_escritorio", notifEscritorio ? "1" : "0");
      fd.set(
        "assinantes",
        JSON.stringify(
          assinantes.map((a, i) => ({
            tipo: a.tipo,
            nome: a.nome,
            email: a.email,
            papel: a.papel,
            valEmail: a.valEmail,
            valSelfie: a.valSelfie,
            valDocumento: a.valDocumento,
            valAssinaturaDesenhada: a.valAssinaturaDesenhada,
            ordem: i + 1,
          }))
        )
      );
      fd.set(
        "modelos",
        JSON.stringify(
          modelosSelecionados.map((modeloId, i) => ({
            modeloId,
            ordem: i + 1,
          }))
        )
      );
      fd.set("respostas_extras", JSON.stringify(respostas));
      await salvarEnvelopeAction(fd);
      router.push("/dashboard/assinaturas");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao salvar.");
      setSaving(false);
    }
  }

  /* ─── render steps ─── */
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-white p-6 shadow-sm">
        <StepBar step={step} />
      </div>

      {/* Step 1 — Envelope */}
      {step === 1 && (
        <div className="rounded-xl border border-border bg-white p-6 shadow-sm space-y-5">
          <h2 className="font-heading text-lg font-semibold text-fg">
            Dados do envelope
          </h2>
          <div className="space-y-4 max-w-lg">
            <div>
              <label className="block font-body text-sm font-medium text-fg mb-1">
                Nome do envelope <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Ex: Contrato de honorários — João Silva"
                className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-fg placeholder:text-muted/60 focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
            <div>
              <label className="block font-body text-sm font-medium text-fg mb-1">
                Cliente <span className="text-red-500">*</span>
              </label>
              <SearchSelect
                value={clienteId}
                onChange={setClienteId}
                options={clientes}
                placeholder="Digite pra buscar o cliente…"
              />
              <p className="mt-1 font-body text-xs text-muted">
                Usado para preencher as variáveis dos modelos ({"{{nome}}"},{" "}
                {"{{cpf_cnpj}}"} etc.)
              </p>
            </div>
            <div>
              <label className="block font-body text-sm font-medium text-fg mb-1">
                Prazo para assinatura
              </label>
              <input
                type="date"
                value={prazo}
                onChange={(e) => setPrazo(e.target.value)}
                className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-fg focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
              <p className="mt-1 font-body text-xs text-muted">
                Opcional. Após o prazo o envelope expira automaticamente.
              </p>
            </div>
          </div>
          <div className="pt-2 flex justify-end">
            <button
              onClick={() => {
                if (nome.trim() && clienteId) irParaModelos();
              }}
              disabled={!nome.trim() || !clienteId}
              className="flex items-center gap-1.5 rounded-lg bg-primary px-5 py-2 font-body text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary/90 disabled:opacity-40"
            >
              Próximo <ChevronRightIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 2 — Documentos */}
      {step === 2 && (
        <div className="rounded-xl border border-border bg-white p-6 shadow-sm space-y-5">
          <h2 className="font-heading text-lg font-semibold text-fg">
            Documentos para assinar
          </h2>
          <p className="font-body text-sm text-muted -mt-3">
            Selecione um ou mais modelos — as variáveis são preenchidas
            automaticamente com os dados do cliente escolhido.
          </p>
          {clienteMenorIncapaz && (
            <p className="-mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 font-body text-xs text-amber-800">
              Este cliente é menor/incapaz — já pré-selecionamos os modelos
              marcados como &ldquo;requer responsável legal&rdquo;. Confira
              antes de continuar.
            </p>
          )}

          <input
            type="text"
            value={buscaModelo}
            onChange={(e) => setBuscaModelo(e.target.value)}
            placeholder="Buscar modelo…"
            className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-fg placeholder:text-muted/60 focus:outline-none focus:ring-2 focus:ring-primary/30"
          />

          {modelosFiltrados.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border bg-slate-50 px-4 py-8 text-center font-body text-sm text-muted">
              Nenhum modelo encontrado. Cadastre modelos em Documentos →
              Modelos.
            </p>
          ) : (
            <ul className="max-h-96 space-y-1.5 overflow-y-auto">
              {modelosFiltrados.map((m) => {
                const checked = modelosSelecionados.includes(m.id);
                const sugerido =
                  m.requerResponsavelLegal === clienteMenorIncapaz;
                return (
                  <li key={m.id}>
                    <label
                      className={`flex cursor-pointer items-center gap-3 rounded-lg border px-4 py-2.5 transition-colors ${
                        checked
                          ? "border-primary bg-primary/5"
                          : "border-border bg-white hover:border-primary/30"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleModelo(m.id)}
                        className="h-4 w-4 rounded border-border text-primary focus:ring-primary/30"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-body text-sm font-semibold text-fg truncate">
                          {m.titulo}
                        </p>
                        {(m.categoria || m.requerResponsavelLegal) && (
                          <p className="font-body text-xs text-muted">
                            {[
                              m.categoria,
                              m.requerResponsavelLegal
                                ? "Requer responsável legal"
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                      </div>
                      {!checked && sugerido && (
                        <span className="flex-shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 font-body text-[11px] font-semibold text-emerald-700">
                          Sugerido
                        </span>
                      )}
                      {checked && (
                        <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-primary text-white">
                          <CheckIcon className="h-3 w-3" />
                        </span>
                      )}
                    </label>
                  </li>
                );
              })}
            </ul>
          )}

          {modelosSelecionados.length > 0 && (
            <div>
              <p className="mb-2 font-body text-xs font-semibold uppercase tracking-wide text-muted">
                Ordem de envio ({modelosSelecionados.length})
              </p>
              <ul className="space-y-1.5">
                {modelosSelecionados.map((id, i) => {
                  const m = modelos.find((x) => x.id === id);
                  return (
                    <li
                      key={id}
                      className="flex items-center gap-2 rounded-lg border border-border bg-slate-50 px-3 py-2"
                    >
                      <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-primary/10 font-body text-[11px] font-bold text-primary">
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-body text-sm text-fg">
                        {m?.titulo ?? id}
                      </span>
                      <button
                        type="button"
                        onClick={() => moveModelo(i, -1)}
                        disabled={i === 0}
                        className="rounded p-1 text-muted transition-colors hover:bg-white hover:text-fg disabled:opacity-30"
                      >
                        <ChevronUpIcon className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveModelo(i, 1)}
                        disabled={i === modelosSelecionados.length - 1}
                        className="rounded p-1 text-muted transition-colors hover:bg-white hover:text-fg disabled:opacity-30"
                      >
                        <ChevronDownIcon className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleModelo(id)}
                        className="rounded p-1 text-muted transition-colors hover:bg-red-50 hover:text-red-500"
                      >
                        <TrashIcon className="h-4 w-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {modelosComPerguntas.length > 0 && (
            <div className="space-y-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="font-body text-xs text-amber-800">
                Esses modelos têm perguntas de texto livre — não vêm do cadastro
                do cliente. Responda antes de enviar, senão o documento sai com
                a tag em branco.
              </p>
              {modelosComPerguntas.map((m) => (
                <div key={m.id}>
                  <p className="mb-2 font-body text-sm font-semibold text-fg">
                    {m.titulo}
                  </p>
                  <div className="space-y-3">
                    {m.perguntasExtras.map((p) => (
                      <div key={p.tag}>
                        <label className="mb-1 block font-body text-xs font-semibold text-fg">
                          {p.label}
                        </label>
                        <textarea
                          value={respostas[p.tag] ?? ""}
                          onChange={(e) => setResposta(p.tag, e.target.value)}
                          rows={2}
                          className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-fg outline-none transition-colors focus:border-primary"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-between pt-2">
            <button
              onClick={() => setStep(1)}
              className="rounded-lg border border-border px-5 py-2 font-body text-sm font-medium text-fg transition-colors hover:bg-slate-50"
            >
              Voltar
            </button>
            <button
              onClick={() => {
                if (modelosSelecionados.length > 0) setStep(3);
              }}
              disabled={modelosSelecionados.length === 0}
              className="flex items-center gap-1.5 rounded-lg bg-primary px-5 py-2 font-body text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary/90 disabled:opacity-40"
            >
              Próximo <ChevronRightIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 3 — Assinantes */}
      {step === 3 && (
        <div className="rounded-xl border border-border bg-white p-6 shadow-sm space-y-5">
          <h2 className="font-heading text-lg font-semibold text-fg">
            Assinantes
          </h2>

          {/* Checklist de advogados — só aparece se algum modelo selecionado
              tiver signatureLineAdvogados. Todos marcados por padrão
              (reflete o texto do documento); desmarcar remove do envelope
              sem remover do texto. */}
          {precisaAssinaturaAdvogados && (
            <div className="rounded-xl border border-border bg-slate-50 p-4 space-y-2">
              <p className="font-body text-sm font-semibold text-fg">
                Quais advogados assinam este documento?
              </p>
              <p className="-mt-1 font-body text-xs text-muted">
                O texto cita todos os advogados ativos — marque só quem precisa
                assinar este envelope específico.
              </p>
              {advogados.length === 0 ? (
                <p className="font-body text-xs text-muted">
                  Nenhum advogado ativo com OAB cadastrada.
                </p>
              ) : (
                <ul className="space-y-1.5 pt-1">
                  {advogados.map((adv) => {
                    const marcado = assinantes.some(
                      (a) => a.tipo === "colaborador" && a.refId === adv.id
                    );
                    return (
                      <li key={adv.id}>
                        <label
                          className={`flex items-center gap-3 rounded-lg border px-3 py-2 ${
                            adv.email
                              ? "cursor-pointer"
                              : "cursor-not-allowed opacity-60"
                          } ${marcado ? "border-primary bg-primary/5" : "border-border bg-white"}`}
                          title={
                            adv.email
                              ? undefined
                              : "Sem e-mail cadastrado — não é possível adicionar como assinante"
                          }
                        >
                          <input
                            type="checkbox"
                            checked={marcado}
                            disabled={!adv.email}
                            onChange={() => toggleAdvogadoAssinante(adv)}
                            className="h-4 w-4 rounded border-border text-primary focus:ring-primary/30"
                          />
                          <span className="font-body text-sm text-fg">
                            {adv.nome}
                          </span>
                          <span className="font-body text-xs text-muted">
                            {adv.email || "sem e-mail cadastrado"}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {/* Existing signers list */}
          {assinantes.length > 0 && (
            <ul className="space-y-2">
              {assinantes.map((a, i) => (
                <li
                  key={a.key}
                  className="flex items-center gap-3 rounded-lg border border-border bg-white px-4 py-2.5"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 font-body text-xs font-bold text-primary flex-shrink-0">
                    {i + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="font-body text-sm font-semibold text-fg truncate">
                      {a.nome}
                    </p>
                    <p className="font-body text-xs text-muted truncate">
                      {a.email} · {a.papel}
                    </p>
                  </div>
                  <div className="flex gap-1 text-xs text-muted flex-shrink-0">
                    {a.valEmail && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5">
                        Email
                      </span>
                    )}
                    {a.valSelfie && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5">
                        Selfie
                      </span>
                    )}
                    {a.valDocumento && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5">
                        Doc
                      </span>
                    )}
                    {a.valAssinaturaDesenhada && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5">
                        Ass. desenhada
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setAssinantes((prev) =>
                        prev.filter((x) => x.key !== a.key)
                      )
                    }
                    className="rounded p-1 text-muted transition-colors hover:bg-red-50 hover:text-red-500"
                  >
                    <TrashIcon className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Add signer form */}
          <div className="rounded-xl border border-dashed border-border bg-slate-50 p-4 space-y-4">
            <p className="font-body text-sm font-semibold text-fg">
              Adicionar assinante
            </p>

            {/* Type selector */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                ["eu_mesmo", "colaborador", "cliente", "outro"] as SigTipo[]
              ).map((t) => {
                const labels: Record<SigTipo, string> = {
                  eu_mesmo: "Eu mesmo",
                  colaborador: "Colaborador",
                  cliente: "Cliente",
                  outro: "Outra pessoa",
                };
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setNewTipo(t);
                      setNewRefId("");
                      setNewNome("");
                      setNewEmail("");
                      if (t === "eu_mesmo") fillFromRef(t, "");
                    }}
                    className={`rounded-lg border px-3 py-2 font-body text-xs font-semibold transition-colors
                      ${newTipo === t ? "border-primary bg-primary text-white" : "border-border bg-white text-fg hover:border-primary/50"}`}
                  >
                    {labels[t]}
                  </button>
                );
              })}
            </div>

            {/* Select for colaborador/cliente */}
            {(newTipo === "colaborador" || newTipo === "cliente") && (
              <SearchSelect
                value={newRefId}
                onChange={(id) => {
                  setNewRefId(id);
                  fillFromRef(newTipo, id);
                }}
                options={newTipo === "colaborador" ? colaboradores : clientes}
                placeholder={
                  newTipo === "colaborador"
                    ? "Digite pra buscar o colaborador…"
                    : "Digite pra buscar o cliente…"
                }
              />
            )}

            {newTipo === "cliente" && newRefId && !newEmail.trim() && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 font-body text-xs text-amber-800">
                Este cliente não tem e-mail cadastrado — digite um e-mail
                manualmente no campo abaixo pra poder adicionar como assinante
                (é por aí que o link de assinatura é enviado).
              </p>
            )}

            {/* Nome e Email */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-body text-xs font-medium text-muted mb-1">
                  Nome
                </label>
                <input
                  type="text"
                  value={newNome}
                  onChange={(e) => setNewNome(e.target.value)}
                  readOnly={newTipo === "eu_mesmo"}
                  placeholder="Nome completo"
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-fg placeholder:text-muted/60 focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block font-body text-xs font-medium text-muted mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="email@exemplo.com"
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 font-body text-sm text-fg placeholder:text-muted/60 focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>
            </div>

            {/* Papel */}
            <div>
              <label className="block font-body text-xs font-medium text-muted mb-1.5">
                Papel
              </label>
              <div className="flex gap-2">
                {(["assinante", "testemunha", "avalista"] as SigPapel[]).map(
                  (p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setNewPapel(p)}
                      className={`rounded-lg border px-3 py-1.5 font-body text-xs font-semibold capitalize transition-colors
                      ${newPapel === p ? "border-primary bg-primary text-white" : "border-border bg-white text-fg hover:border-primary/50"}`}
                    >
                      {p.charAt(0).toUpperCase() + p.slice(1)}
                    </button>
                  )
                )}
              </div>
            </div>

            {/* Validações */}
            <div>
              <label className="block font-body text-xs font-medium text-muted mb-1.5">
                Validações obrigatórias
              </label>
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newValEmail}
                    onChange={(e) => setNewValEmail(e.target.checked)}
                    className="h-4 w-4 rounded border-border text-primary focus:ring-primary/30"
                  />
                  <span className="font-body text-sm text-fg">Email</span>
                </label>
                {/* A API do TramitaSign rejeita "Documento" marcado sem
                    "Selfie" junto (HTTP 422 — achado em produção
                    2026-10-17, envelope travado em erro de reenvio por
                    causa disso). Trava os dois juntos aqui pra não deixar
                    criar essa combinação de novo. */}
                <label
                  className={`flex items-center gap-2 select-none ${newValDoc ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
                  title={
                    newValDoc
                      ? "Obrigatório quando 'Documento' está marcado"
                      : undefined
                  }
                >
                  <input
                    type="checkbox"
                    checked={newValSelfie || newValDoc}
                    disabled={newValDoc}
                    onChange={(e) => setNewValSelfie(e.target.checked)}
                    className="h-4 w-4 rounded border-border text-primary focus:ring-primary/30"
                  />
                  <span className="font-body text-sm text-fg">Selfie</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newValDoc}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setNewValDoc(checked);
                      if (checked) setNewValSelfie(true);
                    }}
                    className="h-4 w-4 rounded border-border text-primary focus:ring-primary/30"
                  />
                  <span className="font-body text-sm text-fg">Documento</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newValAssinaturaDesenhada}
                    onChange={(e) =>
                      setNewValAssinaturaDesenhada(e.target.checked)
                    }
                    className="h-4 w-4 rounded border-border text-primary focus:ring-primary/30"
                  />
                  <span className="font-body text-sm text-fg">
                    Assinatura desenhada
                  </span>
                </label>
              </div>
            </div>

            <button
              type="button"
              onClick={addAssinante}
              disabled={!newNome.trim() || !newEmail.trim()}
              className="flex items-center gap-1.5 rounded-lg border border-primary px-4 py-2 font-body text-sm font-semibold text-primary transition-colors hover:bg-primary/5 disabled:opacity-40"
            >
              <PlusIcon className="h-4 w-4" />
              Adicionar assinante
            </button>
          </div>

          <div className="flex justify-between pt-2">
            <button
              onClick={() => setStep(2)}
              className="rounded-lg border border-border px-5 py-2 font-body text-sm font-medium text-fg transition-colors hover:bg-slate-50"
            >
              Voltar
            </button>
            <button
              onClick={() => {
                // Preenche nome+email no formulário mas esquece de clicar
                // "+ Adicionar assinante" antes de "Próximo" — o botão ficava
                // desabilitado em silêncio (a lista de assinantes continuava
                // vazia) e parecia travado sem motivo aparente. Adiciona
                // sozinho o que estiver pendente e válido antes de avançar.
                if (newNome.trim() && newEmail.trim()) {
                  addAssinante();
                  setStep(4);
                  return;
                }
                if (assinantes.length > 0) setStep(4);
              }}
              disabled={
                assinantes.length === 0 && !(newNome.trim() && newEmail.trim())
              }
              className="flex items-center gap-1.5 rounded-lg bg-primary px-5 py-2 font-body text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary/90 disabled:opacity-40"
            >
              Próximo <ChevronRightIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 4 — Notificações */}
      {step === 4 && (
        <div className="rounded-xl border border-border bg-white p-6 shadow-sm space-y-5">
          <h2 className="font-heading text-lg font-semibold text-fg">
            Notificações por email
          </h2>
          <p className="font-body text-sm text-muted">
            Quem deve ser notificado quando o envelope for enviado e concluído?
          </p>

          <div className="space-y-3 max-w-sm">
            {[
              {
                key: "assinantes",
                label: "Notificar os assinantes",
                desc: "Cada assinante recebe um link para assinar",
                val: notifAssinantes,
                set: setNotifAssinantes,
              },
              {
                key: "criador",
                label: "Notificar o criador do envelope",
                desc: "Você recebe atualizações de status",
                val: notifCriador,
                set: setNotifCriador,
              },
              {
                key: "escritorio",
                label: "Notificar o escritório",
                desc: "Email geral do escritório recebe cópia",
                val: notifEscritorio,
                set: setNotifEscritorio,
              },
            ].map(({ key, label, desc, val, set }) => (
              <label
                key={key}
                className="flex items-start gap-3 cursor-pointer rounded-xl border border-border p-4 transition-colors hover:bg-slate-50"
              >
                <input
                  type="checkbox"
                  checked={val}
                  onChange={(e) => set(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-primary/30"
                />
                <div>
                  <p className="font-body text-sm font-semibold text-fg">
                    {label}
                  </p>
                  <p className="font-body text-xs text-muted mt-0.5">{desc}</p>
                </div>
              </label>
            ))}
          </div>

          <div className="flex justify-between pt-2">
            <button
              onClick={() => setStep(3)}
              className="rounded-lg border border-border px-5 py-2 font-body text-sm font-medium text-fg transition-colors hover:bg-slate-50"
            >
              Voltar
            </button>
            <button
              onClick={() => setStep(5)}
              className="flex items-center gap-1.5 rounded-lg bg-primary px-5 py-2 font-body text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary/90"
            >
              Revisar <ChevronRightIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 5 — Revisão */}
      {step === 5 && (
        <div className="rounded-xl border border-border bg-white p-6 shadow-sm space-y-6">
          <h2 className="font-heading text-lg font-semibold text-fg">
            Revisão do envelope
          </h2>

          {/* Summary */}
          <dl className="space-y-3 font-body text-sm">
            <div className="flex gap-3">
              <dt className="w-32 flex-shrink-0 font-semibold text-muted">
                Nome
              </dt>
              <dd className="text-fg">{nome}</dd>
            </div>
            <div className="flex gap-3">
              <dt className="w-32 flex-shrink-0 font-semibold text-muted">
                Cliente
              </dt>
              <dd className="text-fg">
                {clientes.find((c) => c.id === clienteId)?.nome ?? "—"}
              </dd>
            </div>
            <div className="flex gap-3">
              <dt className="w-32 flex-shrink-0 font-semibold text-muted">
                Prazo
              </dt>
              <dd className="text-fg">
                {prazo
                  ? new Date(prazo + "T12:00:00").toLocaleDateString("pt-BR")
                  : "Sem prazo"}
              </dd>
            </div>
            <div className="flex gap-3">
              <dt className="w-32 flex-shrink-0 font-semibold text-muted">
                Documentos
              </dt>
              <dd className="text-fg">
                <ul className="space-y-0.5">
                  {modelosSelecionados.map((id) => (
                    <li key={id}>
                      {modelos.find((m) => m.id === id)?.titulo ?? id}
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
            <div className="flex gap-3">
              <dt className="w-32 flex-shrink-0 font-semibold text-muted">
                Assinantes
              </dt>
              <dd className="text-fg">
                <ul className="space-y-0.5">
                  {assinantes.map((a) => (
                    <li key={a.key}>
                      {a.nome} ({a.email}) — {a.papel}
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
            <div className="flex gap-3">
              <dt className="w-32 flex-shrink-0 font-semibold text-muted">
                Notificações
              </dt>
              <dd className="text-fg">
                {[
                  notifAssinantes && "Assinantes",
                  notifCriador && "Criador",
                  notifEscritorio && "Escritório",
                ]
                  .filter(Boolean)
                  .join(", ") || "Nenhuma"}
              </dd>
            </div>
          </dl>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 font-body text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 justify-between pt-2">
            <button
              onClick={() => setStep(4)}
              className="rounded-lg border border-border px-5 py-2 font-body text-sm font-medium text-fg transition-colors hover:bg-slate-50"
            >
              Voltar
            </button>
            <div className="flex gap-3">
              <button
                onClick={() => submit(false)}
                disabled={saving}
                className="rounded-lg border border-border px-5 py-2 font-body text-sm font-semibold text-fg transition-colors hover:bg-slate-50 disabled:opacity-40"
              >
                {saving ? "Salvando…" : "Salvar rascunho"}
              </button>
              <button
                onClick={() => submit(true)}
                disabled={saving}
                className="rounded-lg bg-primary px-5 py-2 font-body text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary/90 disabled:opacity-40"
              >
                {saving ? "Enviando…" : "Salvar e enviar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
