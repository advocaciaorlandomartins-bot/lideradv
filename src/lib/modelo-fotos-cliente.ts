import "server-only";
import { getDocumentosAllByClientId } from "./documents-db";
import { isUrlPermitida, isBlobPrivado } from "./blob-url";
import type { Block } from "./modelo-blocks";

export interface FotoCliente {
  src: string;
  width: number;
  height: number;
}

const IMAGE_MIME_RE = /^image\//i;

async function fetchDocBytes(url: string): Promise<Buffer | null> {
  // Mesmo critério de segurança de cliente-documento-auto.ts (analisarDocumentoCliente)
  // — hostname-based, nunca substring, pra evitar SSRF.
  if (!isUrlPermitida(url)) return null;
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
  const resp =
    isBlobPrivado(url) && blobToken
      ? await fetch(url, { headers: { Authorization: `Bearer ${blobToken}` } })
      : await fetch(url);
  if (!resp.ok) return null;
  return Buffer.from(await resp.arrayBuffer());
}

async function pdfParaFotos(bytes: Buffer): Promise<FotoCliente[]> {
  // Import dinâmico: pdfjs-dist/legacy é exigido em Node (o build padrão
  // falha com "DOMMatrix is not defined"), e @napi-rs/canvas é pesado o
  // bastante pra não valer carregar em toda geração de documento que não
  // tem foto nenhuma.
  const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { createCanvas } = await import("@napi-rs/canvas");

  const data = new Uint8Array(bytes);
  const pdf = await pdfjsLib.getDocument({
    data,
    useWorkerFetch: false,
    disableFontFace: true,
  }).promise;

  const out: FotoCliente[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = createCanvas(viewport.width, viewport.height);
    const ctx = canvas.getContext("2d");
    // tipos do @napi-rs/canvas não implementam a interface DOM completa —
    // pdfjs só usa um CanvasRenderingContext2D/HTMLCanvasElement "duck-typed"
    // em Node, funciona em runtime (ver scripts de prova de conceito usados
    // pra validar isso antes de escrever este módulo).
    await page.render({
      canvasContext: ctx as unknown as CanvasRenderingContext2D,
      viewport,
      canvas: canvas as unknown as HTMLCanvasElement,
    }).promise;
    out.push({
      src: `data:image/png;base64,${canvas.toBuffer("image/png").toString("base64")}`,
      width: viewport.width,
      height: viewport.height,
    });
  }
  return out;
}

async function imagemParaFoto(
  bytes: Buffer,
  mime: string
): Promise<FotoCliente> {
  // Precisa do tamanho em pixel da imagem original pra calcular o "height"
  // explícito em pt no PDF (ver comentário do tipo "imagesGrid" em
  // modelo-blocks.ts) — @napi-rs/canvas decodifica a imagem só pra ler as
  // dimensões, sem precisar desenhar nada num canvas.
  const { Image } = await import("@napi-rs/canvas");
  const img = new Image();
  img.src = bytes;
  return {
    src: `data:${mime};base64,${bytes.toString("base64")}`,
    width: img.width,
    height: img.height,
  };
}

/**
 * Acha o documento do cliente mais recente cujo nome contenha "foto" (ex:
 * "FotosRequerente.pdf") e devolve uma imagem (com dimensões) por
 * página/arquivo — se for PDF, rasteriza cada página; se já for imagem, usa
 * os bytes direto. Nunca lança: qualquer falha (documento não encontrado,
 * URL bloqueada, PDF corrompido) devolve [] pra não quebrar a geração do
 * resto do documento.
 */
export async function resolveFotosCliente(
  clienteId: string
): Promise<FotoCliente[]> {
  try {
    const docs = await getDocumentosAllByClientId(clienteId);
    // getDocumentosAllByClientId já ordena por created_at DESC — o primeiro
    // match é o mais recente.
    const doc = docs.find((d) => d.nome.toLowerCase().includes("foto"));
    if (!doc) return [];

    const bytes = await fetchDocBytes(doc.url);
    if (!bytes) return [];

    const ehPdf =
      doc.tipo === "application/pdf" || doc.url.toLowerCase().endsWith(".pdf");
    if (ehPdf) return await pdfParaFotos(bytes);

    const mime =
      doc.tipo && IMAGE_MIME_RE.test(doc.tipo) ? doc.tipo : "image/jpeg";
    return [await imagemParaFoto(bytes, mime)];
  } catch (e) {
    console.error("[modelo-fotos-cliente] resolveFotosCliente falhou:", e);
    return [];
  }
}

/** Expande o placeholder "clientPhotos" num bloco "imagesGrid" (ou remove, se não houver foto). */
export function expandClientPhotos(
  blocks: Block[],
  images: FotoCliente[]
): Block[] {
  return blocks.flatMap((b): Block[] => {
    if (b.type !== "clientPhotos") return [b];
    return images.length > 0 ? [{ type: "imagesGrid", images }] : [];
  });
}
