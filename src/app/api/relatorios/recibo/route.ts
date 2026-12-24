import { NextResponse } from "next/server";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { createElement, type ReactElement } from "react";
import {
  getClienteParaRecibo,
  getLancamentosClienteRecibo,
} from "@/lib/relatorios-db";
import { getEscritorioConfig } from "@/lib/escritorio-db";
import { fetchLogoAsDataUri } from "@/lib/pdf-timbrado";
import { applyFundoTimbrado } from "@/lib/pdf-fundo";
import { getSession } from "@/lib/session";
import { hasPermission } from "@/lib/permissoes";
import { DemonstrativoPdfDoc, QuitacaoPdfDoc } from "@/lib/recibo-pdf";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseDataBr(br: string): Date | null {
  if (!br) return null;
  const [d, m, y] = br.split("/");
  return new Date(`${y}-${m}-${d}T12:00:00`);
}

export async function GET(request: Request) {
  const session = await getSession();
  // Mesma checagem de relatorios/page.tsx: Demonstrativo e Quitação são os
  // dois documentos da aba Recibo, liberada por relatorios_clientes OU
  // relatorios_recibo.
  if (
    !session ||
    (!hasPermission(session, "relatorios_clientes", "ver") &&
      !hasPermission(session, "relatorios_recibo", "ver"))
  ) {
    return NextResponse.json({ error: "Sem permissão." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const clienteId = searchParams.get("clienteId");
  const tipo = searchParams.get("tipo");

  if (!clienteId || !UUID_RE.test(clienteId)) {
    return NextResponse.json({ error: "Cliente inválido." }, { status: 400 });
  }
  if (tipo !== "demonstrativo" && tipo !== "quitacao") {
    return NextResponse.json({ error: "Tipo inválido." }, { status: 400 });
  }

  const [cliente, escritorioConfig] = await Promise.all([
    getClienteParaRecibo(clienteId),
    getEscritorioConfig(),
  ]);
  if (!cliente) {
    return NextResponse.json(
      { error: "Cliente não encontrado." },
      { status: 404 }
    );
  }

  const logoData =
    escritorioConfig.logo_ativo && escritorioConfig.logo_url
      ? await fetchLogoAsDataUri(escritorioConfig.logo_url)
      : null;

  const date = new Date().toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  const safeName = cliente.name
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .trim()
    .replace(/\s+/g, "_");

  let doc: ReactElement<DocumentProps>;
  let filename: string;

  if (tipo === "quitacao") {
    // Quitação total considera TODO o histórico do cliente — mesma regra
    // de lancamentosDoCliente em relatorios-content.tsx.
    const lancamentos = await getLancamentosClienteRecibo(clienteId, {
      incluirCancelados: true,
    });
    doc = createElement(QuitacaoPdfDoc, {
      cliente,
      lancamentos,
      date,
      config: escritorioConfig,
      logoData,
    }) as ReactElement<DocumentProps>;
    filename = `Recibo_de_Quitacao_${safeName}.pdf`;
  } else {
    const periodoTipo = searchParams.get("periodoTipo") ?? "todos";
    const mesRef = searchParams.get("mesRef") ?? "";
    const dataInicio = searchParams.get("dataInicio") ?? "";
    const dataFim = searchParams.get("dataFim") ?? "";

    const todos = await getLancamentosClienteRecibo(clienteId, {
      incluirCancelados: true,
    });
    const lancamentos = todos.filter((r) => {
      if (periodoTipo === "mes" && mesRef) {
        const [y, m] = mesRef.split("-");
        const d = parseDataBr(r.data_vencimento);
        if (!d) return false;
        return d.getFullYear() === Number(y) && d.getMonth() + 1 === Number(m);
      }
      if (periodoTipo === "personalizado") {
        if (dataInicio) {
          const d = parseDataBr(r.data_vencimento);
          if (d && d < new Date(dataInicio + "T00:00:00")) return false;
        }
        if (dataFim) {
          const d = parseDataBr(r.data_vencimento);
          if (d && d > new Date(dataFim + "T23:59:59")) return false;
        }
      }
      return true;
    });

    const periodo =
      periodoTipo === "mes" && mesRef
        ? (() => {
            const [y, m] = mesRef.split("-");
            return `${m}/${y}`;
          })()
        : periodoTipo === "personalizado"
          ? `${dataInicio ? new Date(dataInicio + "T12:00:00").toLocaleDateString("pt-BR") : "…"} a ${dataFim ? new Date(dataFim + "T12:00:00").toLocaleDateString("pt-BR") : "…"}`
          : "Todo o período";

    doc = createElement(DemonstrativoPdfDoc, {
      cliente,
      lancamentos,
      periodo,
      date,
      config: escritorioConfig,
      logoData,
    }) as ReactElement<DocumentProps>;
    filename = `Demonstrativo_Financeiro_${safeName}.pdf`;
  }

  let buffer = await renderToBuffer(doc);
  if (
    escritorioConfig.fundo_timbrado_ativo &&
    escritorioConfig.fundo_timbrado
  ) {
    const withBg = await applyFundoTimbrado(
      new Uint8Array(buffer),
      escritorioConfig.fundo_timbrado
    );
    buffer = Buffer.from(withBg);
  }

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
