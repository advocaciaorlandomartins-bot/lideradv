import "server-only";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { createElement, type ReactElement } from "react";
import type { ModeloDocumento } from "./modelos-db";
import type { EscritorioConfig } from "./escritorio-db";
import { fetchLogoAsDataUri } from "./pdf-timbrado";
import { applyFundoTimbrado } from "./pdf-fundo";
import { ModeloPdfDoc } from "./modelo-pdf";
import { substituteVariablesInBlocks } from "./modelo-blocks";
import { replaceVars, expandSignatureLineAdvogados } from "./modelo-vars";
import {
  resolveFotosCliente,
  expandClientPhotos,
} from "./modelo-fotos-cliente";
import type { AdvogadoParaDocumento } from "./colaboradores-db";

/**
 * Renderiza um modelo num PDF de verdade (bytes), mesma lógica de
 * /api/gerar-modelo — extraída pra cá pra ser reaproveitada pelo envio de
 * Assinaturas ao TramitaSign, que precisa de PDFs reais (a API deles só
 * aceita upload de arquivo, não HTML solto). `nomeParte`: nome de quem o
 * documento se refere (cliente ou colaborador, conforme o modelo) — usado
 * só no título/nome do arquivo do PDF, não troca nenhum {{tag}} (isso já
 * vem pronto em `vars`). `clienteId`: só presente quando o documento é de um
 * cliente (não colaborador) — usado pra resolver o placeholder "clientPhotos"
 * (ver modelo-fotos-cliente.ts); omitido, o placeholder só some sem foto.
 */
export async function renderModeloParaPdf(params: {
  modelo: ModeloDocumento;
  nomeParte: string;
  escritorioConfig: EscritorioConfig;
  vars: Record<string, string>;
  date: string;
  advogados?: AdvogadoParaDocumento[];
  clienteId?: string;
}): Promise<Buffer> {
  const {
    modelo,
    nomeParte,
    escritorioConfig,
    vars,
    date,
    advogados = [],
    clienteId,
  } = params;

  const logoData =
    escritorioConfig.logo_ativo && escritorioConfig.logo_url
      ? await fetchLogoAsDataUri(escritorioConfig.logo_url)
      : null;

  const conteudo = replaceVars(modelo.conteudo, vars);
  let blocks = modelo.conteudo_blocks
    ? expandSignatureLineAdvogados(modelo.conteudo_blocks, advogados)
    : null;
  if (blocks && clienteId) {
    const fotos = await resolveFotosCliente(clienteId);
    blocks = expandClientPhotos(blocks, fotos);
  }
  if (blocks) blocks = substituteVariablesInBlocks(blocks, vars);

  const doc = createElement(ModeloPdfDoc, {
    titulo: modelo.titulo,
    conteudo,
    blocks,
    date,
    clientName: nomeParte,
    config: escritorioConfig,
    logoData,
    usarTimbrado: modelo.usar_timbrado,
    ocultarIdentificacao: modelo.ocultar_identificacao_escritorio,
    fonteTamanho: modelo.fonte_tamanho,
  }) as ReactElement<DocumentProps>;

  let buffer = await renderToBuffer(doc);

  if (
    modelo.usar_fundo_timbrado &&
    escritorioConfig.fundo_timbrado_ativo &&
    escritorioConfig.fundo_timbrado
  ) {
    const withBg = await applyFundoTimbrado(
      new Uint8Array(buffer),
      escritorioConfig.fundo_timbrado
    );
    buffer = Buffer.from(withBg);
  }

  return buffer;
}
