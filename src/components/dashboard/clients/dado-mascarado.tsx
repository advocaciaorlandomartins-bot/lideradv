"use client";

import { useState, useTransition } from "react";
import {
  revelarDadoClienteAction,
  type CampoSensivelCliente,
} from "@/lib/revelar-dado-actions";

/**
 * Mostra um dado sensível (CPF, telefone, e-mail) mascarado por padrão —
 * "Revelar" busca o valor real no servidor e registra no audit log quem
 * viu e quando (PrazoPREV comando 2). O valor real só existe no estado
 * deste componente depois do clique, nunca antes.
 */
export default function DadoMascarado({
  clienteId,
  campo,
  valorMascarado,
}: {
  clienteId: string;
  campo: CampoSensivelCliente;
  valorMascarado: string | null;
}) {
  const [valorReal, setValorReal] = useState<string | null>(null);
  const [revelado, setRevelado] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [erro, setErro] = useState<string | null>(null);

  if (!valorMascarado) return <>—</>;

  function revelar() {
    setErro(null);
    startTransition(async () => {
      const r = await revelarDadoClienteAction(clienteId, campo);
      if (r.error) {
        setErro(r.error);
        return;
      }
      setValorReal(r.valor ?? null);
      setRevelado(true);
    });
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span>{revelado ? (valorReal ?? valorMascarado) : valorMascarado}</span>
      <button
        type="button"
        onClick={() => (revelado ? setRevelado(false) : revelar())}
        disabled={isPending}
        className="rounded px-1 font-body text-xs font-semibold text-primary hover:underline disabled:opacity-50"
      >
        {isPending ? "Revelando…" : revelado ? "Ocultar" : "Revelar"}
      </button>
      {erro && <span className="font-body text-xs text-red-600">{erro}</span>}
    </span>
  );
}
