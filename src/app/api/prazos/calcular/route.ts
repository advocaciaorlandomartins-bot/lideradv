import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { getCalendario } from "@/lib/feriados-db";
import {
  calcularPrazo,
  DIAS_MAXIMOS_PRAZO,
  ehDataIsoValida,
} from "@/lib/prazos/calcular-prazo";

/**
 * Calculadora de prazo fatal (painel "Calcular prazo" em Controles e
 * ferramenta calcular_e_criar_prazo da Íris). Só computa uma data — não
 * grava nada —, mas ainda exige sessão: não é pra ficar aberto anônimo.
 */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ erro: "Não autorizado." }, { status: 401 });
  }

  let body: {
    inicio?: unknown;
    dias?: unknown;
    modo?: unknown;
    suspenderRecesso?: unknown;
    diasDesconsiderados?: unknown;
    tribunal?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ erro: "JSON inválido." }, { status: 400 });
  }

  const inicio = String(body.inicio ?? "");
  if (!ehDataIsoValida(inicio)) {
    return NextResponse.json(
      { erro: "Informe inicio no formato YYYY-MM-DD (data válida)." },
      { status: 400 }
    );
  }

  const dias = Number(body.dias);
  if (!Number.isInteger(dias) || dias < 0 || dias > DIAS_MAXIMOS_PRAZO) {
    return NextResponse.json(
      {
        erro: `Informe dias como inteiro entre 0 e ${DIAS_MAXIMOS_PRAZO}.`,
      },
      { status: 400 }
    );
  }

  const modo =
    body.modo === "uteis" || body.modo === "corridos" ? body.modo : null;
  if (!modo) {
    return NextResponse.json(
      { erro: "Informe modo como 'uteis' ou 'corridos'." },
      { status: 400 }
    );
  }

  const suspenderRecesso =
    typeof body.suspenderRecesso === "boolean"
      ? body.suspenderRecesso
      : undefined;
  const diasDesconsiderados = Array.isArray(body.diasDesconsiderados)
    ? body.diasDesconsiderados.filter((d): d is string => typeof d === "string")
    : undefined;
  const tribunal =
    typeof body.tribunal === "string" ? body.tribunal : undefined;

  const calendario = await getCalendario(tribunal);
  const resultado = calcularPrazo({
    inicio,
    dias,
    modo,
    suspenderRecesso,
    diasDesconsiderados,
    calendario,
  });

  return NextResponse.json(resultado);
}
