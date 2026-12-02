/**
 * Renderiza a árvore estruturada de blocos (ver modelo-blocks.ts) como
 * elementos @react-pdf/renderer — negrito/itálico/sublinhado/cor por span,
 * títulos, listas, tabelas, caixas destacadas (callout) e linha de
 * assinatura. Usado por ModeloPdfDoc quando o modelo tem conteudo_blocks.
 */
import { Image, Text, View } from "@react-pdf/renderer";
import type { ReactElement } from "react";
import type { Block, TextSpan } from "./modelo-blocks";
import {
  getFontVariants,
  type PdfPageConfig,
  type buildStyles,
} from "./pdf-config";

type Styles = ReturnType<typeof buildStyles>;

/** Largura de uma página A4 em pt — único tamanho de página usado pelo gerador (ModeloPdfDoc usa size="A4"). */
const A4_WIDTH_PT = 595.28;

type ImagesGridBlock = Extract<Block, { type: "imagesGrid" }>;
type Foto = ImagesGridBlock["images"][number];

function spanFontFamily(cfg: PdfPageConfig, span: TextSpan): string {
  const variants = span.font
    ? getFontVariants(span.font)
    : {
        regular: cfg.fontRegular,
        bold: cfg.fontBold,
        italic: cfg.fontItalic,
        boldItalic: cfg.fontBoldItalic,
      };
  if (span.bold && span.italic) return variants.boldItalic;
  if (span.bold) return variants.bold;
  if (span.italic) return variants.italic;
  return variants.regular;
}

// Documentos gerados são sempre preto e branco — cor/destaque de span ou
// bloco vindos da IA (ou salvos em modelos antigos) são ignorados de
// propósito, não é só falta de instrução no prompt.
function renderSpans(spans: TextSpan[], cfg: PdfPageConfig, fontSize: number) {
  return spans.map((span, i) => (
    <Text
      key={i}
      style={{
        fontFamily: spanFontFamily(cfg, span),
        fontSize: span.fontSize ?? fontSize,
        textDecoration: span.underline ? ("underline" as const) : undefined,
        color: "#1a1a1a",
      }}
    >
      {span.text}
    </Text>
  ));
}

// Modelos de honorários no formato pergunta/resposta vinham com "PERGUNTA:"
// e "RESPOSTA:" (spans em negrito) dentro do mesmo parágrafo justificado —
// a resposta ficava colada no fim da linha da pergunta, difícil de
// distinguir visualmente. Quebra o callout em duas linhas sempre que um
// span em negrito começa com "RESPOSTA" — não altera o texto, só onde a
// quebra de linha acontece.
function splitSpansAtResposta(spans: TextSpan[]): TextSpan[][] {
  const groups: TextSpan[][] = [];
  let current: TextSpan[] = [];
  for (const span of spans) {
    if (
      span.bold &&
      /^RESPOSTA\s*:?$/i.test(span.text.trim()) &&
      current.length > 0
    ) {
      groups.push(current);
      current = [];
    }
    current.push(span);
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

export function renderBlocks(
  blocks: Block[],
  s: Styles,
  pdfCfg: PdfPageConfig
): ReactElement[] {
  return blocks.map((block, idx): ReactElement => {
    switch (block.type) {
      case "paragraph":
        return (
          <Text
            key={idx}
            style={[
              s.body,
              { textAlign: block.align ?? "justify", marginBottom: 8 },
            ]}
          >
            {renderSpans(block.spans, pdfCfg, pdfCfg.fontSize)}
          </Text>
        );

      case "heading": {
        const base =
          block.level === 1
            ? s.docTitle
            : block.level === 2
              ? s.sectionTitle
              : s.clauseTitle;
        return (
          <Text
            key={idx}
            style={{
              ...base,
              ...(block.align ? { textAlign: block.align } : {}),
            }}
          >
            {renderSpans(block.spans, pdfCfg, base.fontSize)}
          </Text>
        );
      }

      case "list":
        return (
          <View key={idx} style={{ marginBottom: 10 }}>
            {block.items.map((item, i) => (
              <View key={i} style={{ flexDirection: "row", marginBottom: 3 }}>
                <Text
                  style={{
                    fontFamily: pdfCfg.fontRegular,
                    fontSize: pdfCfg.fontSize,
                    width: 16,
                  }}
                >
                  {block.ordered ? `${i + 1}.` : "•"}
                </Text>
                <Text
                  style={{
                    flex: 1,
                    fontFamily: pdfCfg.fontRegular,
                    fontSize: pdfCfg.fontSize,
                    lineHeight: pdfCfg.lineHeight,
                    textAlign: "justify",
                  }}
                >
                  {renderSpans(item, pdfCfg, pdfCfg.fontSize)}
                </Text>
              </View>
            ))}
          </View>
        );

      case "divider":
        return (
          <View
            key={idx}
            style={{
              borderBottomWidth: 1,
              borderBottomColor: "#1E3A8A",
              marginTop: 6,
              marginBottom: 10,
            }}
          />
        );

      case "table":
        return (
          <View
            key={idx}
            style={{
              marginBottom: 14,
              borderWidth: 1,
              borderColor: "#D1D5DB",
            }}
          >
            {block.rows.map((row, ri) => (
              <View
                key={ri}
                style={{
                  flexDirection: "row",
                  borderBottomWidth: ri < block.rows.length - 1 ? 1 : 0,
                  borderBottomColor: "#D1D5DB",
                }}
              >
                {row.map((cell, ci) => (
                  <View
                    key={ci}
                    style={{
                      ...(block.colWidths?.[ci]
                        ? { width: `${block.colWidths[ci]}%` }
                        : { flex: 1 }),
                      padding: 6,
                      borderRightWidth: ci < row.length - 1 ? 1 : 0,
                      borderRightColor: "#D1D5DB",
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: pdfCfg.fontRegular,
                        fontSize: Math.max(pdfCfg.fontSize - 1, 9),
                        lineHeight: 1.4,
                      }}
                    >
                      {renderSpans(
                        cell,
                        pdfCfg,
                        Math.max(pdfCfg.fontSize - 1, 9)
                      )}
                    </Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        );

      case "callout": {
        // Espaçamento reduzido (era marginBottom 14 + padding 10 + gap 4 —
        // com muitos callouts em sequência, como uma cláusula de honorários
        // detalhada em várias situações A-K, isso sozinho somava mais de uma
        // página inteira só em margens/padding repetidos). Ajuste puramente
        // visual, não muda o texto nem a estrutura do conteúdo.
        // wrap={false}: sem isso, um callout que cai bem na quebra de
        // página rachava ao meio — a barra/fundo cinza continuava sozinha
        // no topo da página seguinte, sem texto nenhum (artefato visual
        // visto num PDF real gerado). Cada callout é curto (uma pergunta +
        // resposta), cabe inteiro numa página sem gerar espaço em branco
        // relevante.
        return (
          <View
            key={idx}
            wrap={false}
            style={{
              marginBottom: 6,
              backgroundColor: "#f8f8f8",
              borderLeftWidth: 3,
              borderLeftColor: "#1a1a1a",
              padding: 6,
            }}
          >
            {block.title && (
              <Text
                wrap={false}
                style={{
                  fontFamily: pdfCfg.fontBold,
                  fontSize: pdfCfg.fontSize,
                  color: "#1a1a1a",
                  marginBottom: 2,
                }}
              >
                {block.title}
              </Text>
            )}
            {splitSpansAtResposta(block.spans).map((grupo, gi) => (
              <Text
                key={gi}
                style={{
                  fontFamily: pdfCfg.fontRegular,
                  fontSize: pdfCfg.fontSize,
                  lineHeight: Math.min(pdfCfg.lineHeight, 1.35),
                  textAlign: "justify",
                  marginTop: gi > 0 ? 4 : 0,
                }}
              >
                {renderSpans(grupo, pdfCfg, pdfCfg.fontSize)}
              </Text>
            ))}
          </View>
        );
      }

      case "imagesGrid": {
        // Grade de 2 colunas, em LINHAS explícitas, com width/height em PT
        // calculados a partir do tamanho em pixel real de cada foto (ver
        // FotoCliente em modelo-fotos-cliente.ts). Só "width" percentual +
        // deixar o react-pdf inferir "height" sozinho NÃO funciona: o
        // react-pdf mede a altura da página numa passada ANTES de decodificar
        // a imagem, então sem um height explícito e correto sobra um vão em
        // branco enorme antes do próximo bloco (achado real em produção,
        // 2026-12-02 — o heading seguinte ficava "flutuando" isolado perto
        // do rodapé da página, longe da grade de fotos). Com width/height
        // calculados aqui (preservando a proporção original — pedido
        // explícito: "não ficar desproporcional" — e limitados a uma altura
        // máxima por linha), a medição da página fica exata já na primeira
        // passada.
        const GAP = 10;
        const MAX_ROW_HEIGHT = 260;
        const contentWidth =
          A4_WIDTH_PT - pdfCfg.paddingLeft - pdfCfg.paddingRight;
        const colWidth = (contentWidth - GAP) / 2;

        const linhas: Foto[][] = [];
        for (let i = 0; i < block.images.length; i += 2) {
          linhas.push(block.images.slice(i, i + 2));
        }

        return (
          <View key={idx} style={{ marginTop: 6, marginBottom: 10 }}>
            {linhas.map((linha, li) => (
              <View
                key={li}
                wrap={false}
                style={{
                  flexDirection: "row",
                  gap: GAP,
                  marginBottom: li < linhas.length - 1 ? GAP : 0,
                }}
              >
                {linha.map((img, i) => {
                  const aspect = img.width / img.height;
                  let w = colWidth;
                  let h = w / aspect;
                  if (h > MAX_ROW_HEIGHT) {
                    h = MAX_ROW_HEIGHT;
                    w = h * aspect;
                  }
                  return (
                    <View key={i} style={{ width: colWidth }}>
                      {/* eslint-disable-next-line jsx-a11y/alt-text -- Image do @react-pdf/renderer, não é <img> do DOM */}
                      <Image
                        src={img.src}
                        style={{
                          width: w,
                          height: h,
                          borderWidth: 1,
                          borderColor: "#D1D5DB",
                        }}
                      />
                    </View>
                  );
                })}
              </View>
            ))}
          </View>
        );
      }

      // Normalmente já chega expandido em imagesGrid (ver expandClientPhotos
      // em modelo-fotos-cliente.ts, chamada antes do render em todo ponto de
      // geração) — fallback defensivo: sem foto encontrada, não renderiza
      // nada (preferível a quebrar o restante do documento).
      case "clientPhotos":
        return <View key={idx} />;

      case "signatureLine":
      // Normalmente já chega expandido em N signatureLine (ver
      // expandSignatureLineAdvogados em modelo-vars.ts, chamada antes do
      // render em todo ponto de geração) — fallback defensivo caso algum
      // caller novo esqueça de expandir, pra não sumir a linha inteira.
      case "signatureLineAdvogados":
        return (
          <View
            key={idx}
            wrap={false}
            style={{ marginTop: 40, alignSelf: "center", width: 260 }}
          >
            <View
              style={{
                borderBottomWidth: 1,
                borderBottomColor: "#1a1a1a",
                width: "100%",
                marginBottom: 6,
              }}
            />
            {block.type === "signatureLine" && (
              <Text style={s.signatureLabel}>{block.label}</Text>
            )}
          </View>
        );
    }
  });
}
