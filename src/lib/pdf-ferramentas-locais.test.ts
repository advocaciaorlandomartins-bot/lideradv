import { describe, it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  juntarPdfs,
  dividirPdf,
  parseIntervalos,
  zipArquivos,
} from "./pdf-ferramentas-locais";

async function criarPdf(paginas: number): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < paginas; i++) doc.addPage([200, 200]);
  const bytes = await doc.save();
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
}

describe("parseIntervalos", () => {
  it("expande intervalos e números soltos (1-indexed → 0-indexed)", () => {
    expect(parseIntervalos("1-3,5", 10)).toEqual([0, 1, 2, 4]);
  });

  it("ignora índices fora do total", () => {
    expect(parseIntervalos("1-3,99", 3)).toEqual([0, 1, 2]);
  });

  it("string vazia não gera índices", () => {
    expect(parseIntervalos("", 5)).toEqual([]);
  });
});

describe("juntarPdfs", () => {
  it("junta múltiplos PDFs mantendo a soma das páginas", async () => {
    const a = await criarPdf(2);
    const b = await criarPdf(3);
    const bytes = await juntarPdfs([a, b]);
    const resultado = await PDFDocument.load(bytes);
    expect(resultado.getPageCount()).toBe(5);
  });

  it("junta um PDF grande (100 páginas) com outros pequenos sem perder páginas", async () => {
    const grande = await criarPdf(100);
    const pequeno1 = await criarPdf(1);
    const pequeno2 = await criarPdf(1);
    const bytes = await juntarPdfs([pequeno1, grande, pequeno2]);
    const resultado = await PDFDocument.load(bytes);
    expect(resultado.getPageCount()).toBe(102);
  });
});

describe("dividirPdf", () => {
  it("modo individual gera um arquivo por página", async () => {
    const buf = await criarPdf(3);
    const arquivos = await dividirPdf(buf, "individual", "");
    expect(arquivos.map((a) => a.nome)).toEqual([
      "pagina-1.pdf",
      "pagina-2.pdf",
      "pagina-3.pdf",
    ]);
    for (const a of arquivos) {
      const doc = await PDFDocument.load(a.bytes);
      expect(doc.getPageCount()).toBe(1);
    }
  });

  it("modo páginas com intervalo extrai só as páginas pedidas", async () => {
    const buf = await criarPdf(10);
    const arquivos = await dividirPdf(buf, "paginas", "1-2,5");
    expect(arquivos).toHaveLength(1);
    const doc = await PDFDocument.load(arquivos[0].bytes);
    expect(doc.getPageCount()).toBe(3);
  });

  it("modo páginas sem intervalo extrai todas as páginas", async () => {
    const buf = await criarPdf(4);
    const arquivos = await dividirPdf(buf, "paginas", "");
    const doc = await PDFDocument.load(arquivos[0].bytes);
    expect(doc.getPageCount()).toBe(4);
  });

  it("rejeita intervalo inválido", async () => {
    const buf = await criarPdf(3);
    await expect(dividirPdf(buf, "paginas", "99-100")).rejects.toThrow(
      "Intervalo de páginas inválido."
    );
  });
});

describe("zipArquivos", () => {
  it("gera um zip com todos os arquivos divididos", async () => {
    const buf = await criarPdf(3);
    const arquivos = await dividirPdf(buf, "individual", "");
    const zipBytes = await zipArquivos(arquivos);
    expect(zipBytes.length).toBeGreaterThan(0);
  });
});
