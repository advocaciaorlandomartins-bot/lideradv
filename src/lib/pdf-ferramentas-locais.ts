import { PDFDocument } from "pdf-lib";
import JSZip from "jszip";

export async function juntarPdfs(buffers: ArrayBuffer[]): Promise<Uint8Array> {
  const merged = await PDFDocument.create();
  for (const buf of buffers) {
    const src = await PDFDocument.load(buf, { ignoreEncryption: true });
    const pages = await merged.copyPages(src, src.getPageIndices());
    pages.forEach((p) => merged.addPage(p));
  }
  return merged.save();
}

// Parseia intervalos como "1-3,5,7-9" → [0,1,2,4,6,7,8] (0-indexed)
export function parseIntervalos(input: string, total: number): number[] {
  const indices = new Set<number>();
  for (const part of input.split(",")) {
    const t = part.trim();
    if (!t) continue;
    const dash = t.indexOf("-");
    if (dash > 0) {
      const a = parseInt(t.slice(0, dash)) - 1;
      const b = parseInt(t.slice(dash + 1)) - 1;
      for (let i = Math.max(0, a); i <= Math.min(total - 1, b); i++)
        indices.add(i);
    } else {
      const n = parseInt(t) - 1;
      if (n >= 0 && n < total) indices.add(n);
    }
  }
  return [...indices].sort((a, b) => a - b);
}

export type ModoDivisao = "paginas" | "individual";

export interface ArquivoDividido {
  nome: string;
  bytes: Uint8Array;
}

export async function dividirPdf(
  buffer: ArrayBuffer,
  modo: ModoDivisao,
  paginas: string
): Promise<ArquivoDividido[]> {
  const src = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const total = src.getPageCount();

  if (modo === "individual") {
    const out: ArquivoDividido[] = [];
    for (let i = 0; i < total; i++) {
      const doc = await PDFDocument.create();
      const [page] = await doc.copyPages(src, [i]);
      doc.addPage(page);
      out.push({ nome: `pagina-${i + 1}.pdf`, bytes: await doc.save() });
    }
    return out;
  }

  const indices = paginas.trim()
    ? parseIntervalos(paginas, total)
    : [...Array(total).keys()];
  if (!indices.length) throw new Error("Intervalo de páginas inválido.");

  const doc = await PDFDocument.create();
  const pages = await doc.copyPages(src, indices);
  pages.forEach((p) => doc.addPage(p));
  return [{ nome: "dividido.pdf", bytes: await doc.save() }];
}

export async function zipArquivos(
  arquivos: ArquivoDividido[]
): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const a of arquivos) zip.file(a.nome, a.bytes);
  return zip.generateAsync({ type: "uint8array" });
}
