/**
 * Schema estruturado do conteúdo de um modelo de documento — substitui o
 * antigo texto puro por uma árvore de blocos que suporta negrito, itálico,
 * sublinhado, cor, alinhamento, títulos, listas, tabelas, caixas destacadas
 * (callout) e linhas de assinatura. É o contrato único usado pelo editor
 * (Tiptap), pelo renderer de PDF e pela geração de modelo via IA.
 */

export type FontFamily = "Times" | "Arial" | "Courier";

const FONT_FAMILIES: FontFamily[] = ["Times", "Arial", "Courier"];

export interface TextSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  /** Cor de destaque atrás do texto (marca-texto). */
  highlight?: string;
  /** Família tipográfica do trecho — se ausente, usa a fonte padrão do escritório. */
  font?: FontFamily;
  /** Tamanho do trecho em pt — se ausente, usa o tamanho padrão do escritório/bloco. */
  fontSize?: number;
}

const MIN_FONT_SIZE = 6;
const MAX_FONT_SIZE = 72;

export type Align = "left" | "center" | "right" | "justify";

export type Block =
  | { type: "paragraph"; align?: Align; spans: TextSpan[] }
  | {
      type: "heading";
      level: 1 | 2 | 3;
      align?: Align;
      color?: string;
      spans: TextSpan[];
    }
  | { type: "list"; ordered?: boolean; items: TextSpan[][] }
  | { type: "divider" }
  | {
      type: "table";
      rows: TextSpan[][][];
      // Largura relativa de cada coluna em %, soma ~100 — opcional, sem
      // isso toda coluna divide o espaço igualmente (flex:1), o que fica
      // ruim quando uma coluna precisa de bem mais espaço que outra (ex:
      // "Nome completo" vs "CPF" na tabela de família do Formulário LOAS).
      colWidths?: number[];
    }
  | { type: "callout"; title?: string; color?: string; spans: TextSpan[] }
  | { type: "signatureLine"; label: string }
  // Placeholder expandido em tempo de geração (ver expandSignatureLineAdvogados
  // em modelo-vars.ts) numa linha de assinatura por advogado ativo com OAB
  // completa (mesmo critério de getAdvogadosParaDocumento) — substitui um
  // signatureLine manual com {{advogados}} (texto corrido, um advogado só
  // embaixo do outro numa linha só) quando o documento precisa de uma linha
  // DE ASSINATURA SEPARADA por advogado, independente de quantos existam.
  | { type: "signatureLineAdvogados" }
  // Placeholder expandido em tempo de geração (ver expandClientPhotos em
  // modelo-fotos-cliente.ts) nas fotos do documento mais recente do cliente
  // cujo nome contenha "foto" (ex: upload "FotosRequerente.pdf") — vira um
  // bloco imagesGrid com uma imagem por página/arquivo, ou some sem erro se
  // o cliente ainda não tiver nenhum documento assim.
  | { type: "clientPhotos" }
  // Bloco resolvido (nunca inserido manualmente no editor) — cada item de
  // "images" é uma data URI (data:image/...;base64,...) já pronta pra
  // <Image>/<img>, com as dimensões em pixel da imagem original. O renderer
  // de PDF PRECISA dessas dimensões pra calcular um "height" explícito em
  // pt (não dá pra confiar só em "width" + aspect-ratio automático: o
  // react-pdf mede a página numa passada antes de decodificar a imagem, e
  // sem height explícito sobra um vão em branco enorme antes do próximo
  // bloco — achado real em produção, 2026-12-02).
  | {
      type: "imagesGrid";
      images: { src: string; width: number; height: number }[];
    };

const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR_RE.test(value);
}

function isTextSpan(v: unknown): v is TextSpan {
  if (!v || typeof v !== "object") return false;
  const s = v as Record<string, unknown>;
  if (typeof s.text !== "string") return false;
  if (s.bold !== undefined && typeof s.bold !== "boolean") return false;
  if (s.italic !== undefined && typeof s.italic !== "boolean") return false;
  if (s.underline !== undefined && typeof s.underline !== "boolean")
    return false;
  if (s.color !== undefined && !isValidHexColor(s.color)) return false;
  if (s.highlight !== undefined && !isValidHexColor(s.highlight)) return false;
  if (s.font !== undefined && !FONT_FAMILIES.includes(s.font as FontFamily))
    return false;
  if (
    s.fontSize !== undefined &&
    (typeof s.fontSize !== "number" ||
      s.fontSize < MIN_FONT_SIZE ||
      s.fontSize > MAX_FONT_SIZE)
  )
    return false;
  return true;
}

function isSpanArray(v: unknown): v is TextSpan[] {
  return Array.isArray(v) && v.every(isTextSpan);
}

const ALIGNS: Align[] = ["left", "center", "right", "justify"];

function isBlock(v: unknown): v is Block {
  if (!v || typeof v !== "object") return false;
  const b = v as Record<string, unknown>;

  switch (b.type) {
    case "paragraph":
      if (b.align !== undefined && !ALIGNS.includes(b.align as Align))
        return false;
      return isSpanArray(b.spans);
    case "heading":
      if (![1, 2, 3].includes(b.level as number)) return false;
      if (b.align !== undefined && !ALIGNS.includes(b.align as Align))
        return false;
      if (b.color !== undefined && !isValidHexColor(b.color)) return false;
      return isSpanArray(b.spans);
    case "list":
      if (b.ordered !== undefined && typeof b.ordered !== "boolean")
        return false;
      return Array.isArray(b.items) && b.items.every(isSpanArray);
    case "divider":
      return true;
    case "table":
      if (
        b.colWidths !== undefined &&
        !(
          Array.isArray(b.colWidths) &&
          b.colWidths.every((w) => typeof w === "number" && w > 0)
        )
      )
        return false;
      return (
        Array.isArray(b.rows) &&
        b.rows.every(
          (row) => Array.isArray(row) && row.every((cell) => isSpanArray(cell))
        )
      );
    case "callout":
      if (b.title !== undefined && typeof b.title !== "string") return false;
      if (b.color !== undefined && !isValidHexColor(b.color)) return false;
      return isSpanArray(b.spans);
    case "signatureLine":
      return typeof b.label === "string";
    case "signatureLineAdvogados":
    case "clientPhotos":
      return true;
    case "imagesGrid":
      return (
        Array.isArray(b.images) &&
        b.images.every(
          (i) =>
            i &&
            typeof i === "object" &&
            typeof (i as Record<string, unknown>).src === "string" &&
            typeof (i as Record<string, unknown>).width === "number" &&
            typeof (i as Record<string, unknown>).height === "number"
        )
      );
    default:
      return false;
  }
}

/** Type-guard defensivo — usado ao ler do banco e ao receber saída da IA. */
export function isValidBlocks(value: unknown): value is Block[] {
  return Array.isArray(value) && value.every(isBlock);
}

/** Mirror em texto plano — usado no contador de caracteres da listagem. */
export function flattenBlocksToText(blocks: Block[]): string {
  const spansToText = (spans: TextSpan[]) => spans.map((s) => s.text).join("");

  return blocks
    .map((b) => {
      switch (b.type) {
        case "paragraph":
        case "heading":
        case "callout":
          return spansToText(b.spans);
        case "list":
          return b.items.map((item) => spansToText(item)).join("\n");
        case "table":
          return b.rows
            .map((row) => row.map((cell) => spansToText(cell)).join(" "))
            .join("\n");
        case "divider":
          return "";
        case "signatureLine":
          return b.label;
        case "signatureLineAdvogados":
          return "(assinatura dos advogados)";
        case "clientPhotos":
        case "imagesGrid":
          return "(fotos do cliente)";
      }
    })
    .filter((s) => s.length > 0)
    .join("\n\n");
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br>");
}

function spanToHtml(s: TextSpan): string {
  let inner = escapeHtml(s.text);
  const styles: string[] = [];
  if (s.color) styles.push(`color:${s.color}`);
  if (s.highlight) styles.push(`background-color:${s.highlight}`);
  if (s.font) styles.push(`font-family:${s.font}`);
  if (s.fontSize) styles.push(`font-size:${s.fontSize}px`);
  if (styles.length > 0)
    inner = `<span style="${styles.join(";")}">${inner}</span>`;
  if (s.underline) inner = `<u>${inner}</u>`;
  if (s.italic) inner = `<em>${inner}</em>`;
  if (s.bold) inner = `<strong>${inner}</strong>`;
  return inner;
}

function spansToHtml(spans: TextSpan[]): string {
  return spans.map(spanToHtml).join("");
}

/** Fallback pra modelos antigos sem conteudo_blocks — só texto puro. */
export function textToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((par) => `<p>${escapeHtml(par)}</p>`)
    .join("\n");
}

/**
 * Converte os blocos estruturados do modelo em HTML simples — usado para
 * enviar o documento ao TramitaSign (a API dele recebe content_html, não
 * PDF), separado do renderer de PDF (modelo-pdf.tsx) que serve pra download.
 */
export function blocksToHtml(blocks: Block[]): string {
  return blocks
    .map((b): string => {
      switch (b.type) {
        case "paragraph": {
          const style = b.align ? ` style="text-align:${b.align}"` : "";
          return `<p${style}>${spansToHtml(b.spans) || "&nbsp;"}</p>`;
        }
        case "heading": {
          const styleParts = [
            b.align ? `text-align:${b.align}` : null,
            b.color ? `color:${b.color}` : null,
          ].filter((v): v is string => v != null);
          const style = styleParts.length
            ? ` style="${styleParts.join(";")}"`
            : "";
          return `<h${b.level}${style}>${spansToHtml(b.spans)}</h${b.level}>`;
        }
        case "list": {
          const tag = b.ordered ? "ol" : "ul";
          const items = b.items
            .map((item) => `<li>${spansToHtml(item)}</li>`)
            .join("");
          return `<${tag}>${items}</${tag}>`;
        }
        case "divider":
          return "<hr>";
        case "table": {
          const rows = b.rows
            .map(
              (row) =>
                `<tr>${row
                  .map(
                    (cell) =>
                      `<td style="border:1px solid #ccc;padding:4px 8px">${spansToHtml(cell)}</td>`
                  )
                  .join("")}</tr>`
            )
            .join("");
          return `<table style="border-collapse:collapse;width:100%">${rows}</table>`;
        }
        case "callout": {
          const bg = b.color ?? "#f3f4f6";
          const title = b.title
            ? `<strong>${escapeHtml(b.title)}</strong><br>`
            : "";
          return `<div style="background:${bg};padding:10px 14px;border-radius:6px">${title}${spansToHtml(b.spans)}</div>`;
        }
        case "signatureLine":
          return `<p style="margin-top:32px">_________________________________<br>${escapeHtml(b.label)}</p>`;
        // Normalmente já chega expandido em signatureLine (ver
        // expandSignatureLineAdvogados em modelo-vars.ts, chamada antes
        // disto em todo ponto de geração) — fallback defensivo caso algum
        // caller novo esqueça de expandir, pra não sumir a linha inteira.
        case "signatureLineAdvogados":
          return `<p style="margin-top:32px">_________________________________</p>`;
        case "imagesGrid":
          return `<div style="display:flex;flex-wrap:wrap;gap:12px;margin:12px 0">${b.images
            .map(
              (img) =>
                `<img src="${img.src}" style="max-width:48%;height:auto;border:1px solid #D1D5DB" />`
            )
            .join("")}</div>`;
        // Normalmente já chega expandido em imagesGrid (ver expandClientPhotos
        // em modelo-fotos-cliente.ts, chamada antes disto em todo ponto de
        // geração) — fallback defensivo: sem foto encontrada, não imprime nada
        // (preferível a quebrar o restante do documento).
        case "clientPhotos":
          return "";
      }
    })
    .join("\n");
}

/**
 * Substitui {{variavel}} pelo valor correspondente em cada TextSpan,
 * retornando uma cópia dos blocos (não muta o original).
 */
export function substituteVariablesInBlocks(
  blocks: Block[],
  vars: Record<string, string>
): Block[] {
  const keys = Object.keys(vars);
  // Passada única com regex (em vez de split/join encadeado por chave):
  // se o VALOR de uma variável já substituída contiver, por coincidência,
  // o texto literal de outro placeholder (ex: nome de cliente "João
  // {{cpf_cnpj}} Silva"), o loop sequencial substituía essa ocorrência de
  // novo na iteração seguinte — vazando o valor errado pro documento.
  const pattern =
    keys.length > 0
      ? new RegExp(
          keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
          "g"
        )
      : null;
  const replaceInText = (text: string) =>
    pattern ? text.replace(pattern, (match) => vars[match] ?? match) : text;

  const replaceInSpans = (spans: TextSpan[]): TextSpan[] =>
    spans.map((s) => ({ ...s, text: replaceInText(s.text) }));

  return blocks.map((b): Block => {
    switch (b.type) {
      case "paragraph":
        return { ...b, spans: replaceInSpans(b.spans) };
      case "heading":
        return { ...b, spans: replaceInSpans(b.spans) };
      case "callout":
        // b.title também é texto livre (o cabeçalho da caixa destacada) —
        // sem substituir aqui, {{variável}} saía crua no título do callout.
        return {
          ...b,
          title: b.title ? replaceInText(b.title) : b.title,
          spans: replaceInSpans(b.spans),
        };
      case "list":
        return { ...b, items: b.items.map(replaceInSpans) };
      case "table":
        return { ...b, rows: b.rows.map((row) => row.map(replaceInSpans)) };
      case "divider":
        return b;
      case "signatureLine":
        return { ...b, label: replaceInText(b.label) };
      case "signatureLineAdvogados":
      case "clientPhotos":
      case "imagesGrid":
        return b;
    }
  });
}
