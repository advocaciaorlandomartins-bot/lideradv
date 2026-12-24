// PDF real (react-pdf + applyFundoTimbrado, chamado pela API route) dos dois
// documentos da aba Relatórios → Recibo. Substitui o antigo mecanismo de
// window.open + document.write + window.print(): aquele dependia do CSS de
// impressão do navegador pra aplicar o papel timbrado de fundo, o que nunca
// encaixou a margem corretamente (ver pdf-config.ts/getTimbradoPaddingTop —
// calibrado pro pipeline de pdf-lib, não pro "background-size:cover" do
// navegador). Aqui os dois documentos reaproveitam exatamente o mesmo
// pipeline já testado dos Modelos (PageHeader/PageFooter/SignatureBlock,
// getPdfConfig/buildStyles) — nenhum número de margem novo foi inventado.
import { Document, Page, Text, View } from "@react-pdf/renderer";
import type { ClienteParaRecibo, RelatorioLancamento } from "./relatorios-db";
import { getPdfConfig, buildStyles, type PdfPageConfig } from "./pdf-config";
import {
  PageHeader,
  PageFooter,
  SignatureBlock,
  authorName,
  lawyerName,
  lawyerOab,
  type SharedProps,
} from "./pdf-templates";

function fmt(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Texto "nome, CPF nº X[, neste ato representado(a) por...]" — mesma regra já
 * usada nos Modelos de documento pra cliente menor/incapaz: o responsável é
 * citado junto, sem substituir o cliente como titular do documento. */
function identificacaoCliente(cliente: ClienteParaRecibo): string {
  const tipoDoc = cliente.type === "PF" ? "CPF" : "CNPJ";
  const base = `${cliente.name}, ${tipoDoc} nº ${cliente.doc}`;
  if (!cliente.menor_incapaz || !cliente.responsavel_nome) return base;
  const parentesco = cliente.responsavel_parentesco || "responsável legal";
  const cpfResp = cliente.responsavel_cpf
    ? `, CPF nº ${cliente.responsavel_cpf}`
    : "";
  return `${base}, neste ato representado(a) por seu(sua) ${parentesco}, ${cliente.responsavel_nome}${cpfResp}`;
}

function TableHeaderCell({
  label,
  flex,
  align,
  cfg,
}: {
  label: string;
  flex: number;
  align?: "left" | "center" | "right";
  cfg: PdfPageConfig;
}) {
  return (
    <Text
      style={{
        fontFamily: cfg.fontBold,
        fontSize: Math.max(cfg.fontSize - 2, 8),
        flex,
        textAlign: align ?? "left",
        color: "#1E3A8A",
      }}
    >
      {label}
    </Text>
  );
}

function TableCell({
  children,
  flex,
  align,
  cfg,
  color,
  bold,
}: {
  children: React.ReactNode;
  flex: number;
  align?: "left" | "center" | "right";
  cfg: PdfPageConfig;
  color?: string;
  bold?: boolean;
}) {
  return (
    <Text
      style={{
        fontFamily: bold ? cfg.fontBold : cfg.fontRegular,
        fontSize: Math.max(cfg.fontSize - 1, 8),
        flex,
        textAlign: align ?? "left",
        color: color ?? "#1a1a1a",
      }}
    >
      {children}
    </Text>
  );
}

function StatusBadge({
  label,
  tone,
}: {
  label: string;
  tone: "ok" | "warn" | "bad";
}) {
  const palette = {
    ok: { bg: "#DCFCE7", fg: "#166534" },
    warn: { bg: "#FEF3C7", fg: "#92400E" },
    bad: { bg: "#FEE2E2", fg: "#991B1B" },
  }[tone];
  return (
    <View
      style={{
        backgroundColor: palette.bg,
        borderRadius: 8,
        paddingHorizontal: 6,
        paddingVertical: 2,
        alignSelf: "center",
      }}
    >
      <Text
        style={{ fontSize: 7, fontFamily: "Helvetica-Bold", color: palette.fg }}
      >
        {label}
      </Text>
    </View>
  );
}

function sortByVencimentoAsc(rows: RelatorioLancamento[]) {
  const parse = (br: string) => {
    const [d, m, y] = br.split("/");
    return new Date(`${y}-${m}-${d}T12:00:00`).getTime();
  };
  return [...rows].sort(
    (a, b) => parse(a.data_vencimento) - parse(b.data_vencimento)
  );
}

// ── Demonstrativo Financeiro ──────────────────────────────────

export function DemonstrativoPdfDoc({
  cliente,
  lancamentos,
  periodo,
  date,
  config,
  logoData,
}: {
  cliente: ClienteParaRecibo;
  lancamentos: RelatorioLancamento[];
  periodo: string;
  date: string;
} & SharedProps) {
  const pdfCfg = getPdfConfig(config, !!config && config.modelo_timbrado_ativo);
  const s = buildStyles(pdfCfg);

  const entradas = lancamentos.filter((r) => r.tipo === "entrada");
  const honorariosLancados = entradas.reduce((sum, r) => sum + r.valor, 0);
  const totalPago = entradas
    .filter((r) => r.status === "pago")
    .reduce((sum, r) => sum + r.valor, 0);
  const totalDesconto = entradas
    .filter((r) => r.status === "cancelado")
    .reduce((sum, r) => sum + r.valor, 0);
  const saldoDevedor = entradas
    .filter((r) => r.status === "pendente")
    .reduce((sum, r) => sum + r.valor, 0);
  const totalDespesas = lancamentos
    .filter((r) => r.tipo === "saida")
    .reduce((sum, r) => sum + r.valor, 0);

  const rows = sortByVencimentoAsc(lancamentos);

  return (
    <Document
      title={`Demonstrativo Financeiro — ${cliente.name}`}
      author={authorName(config)}
    >
      <Page size="A4" style={s.page}>
        <PageHeader config={config} logoData={logoData} s={s} />

        <Text style={s.docTitle}>DEMONSTRATIVO FINANCEIRO</Text>
        <Text
          style={{
            fontFamily: pdfCfg.fontRegular,
            fontSize: Math.max(pdfCfg.fontSize - 2, 9),
            color: "#64748B",
            textAlign: "center",
            marginTop: -16,
            marginBottom: 16,
          }}
        >
          Referência: {periodo}
        </Text>

        {/* Dados do cliente */}
        <View style={{ marginBottom: 14 }}>
          <Text style={s.sectionTitle}>Dados do Cliente</Text>
          {(
            [
              ["Nome:", cliente.name],
              [cliente.type === "PF" ? "CPF:" : "CNPJ:", cliente.doc],
              cliente.phone ? ["Telefone:", cliente.phone] : null,
              cliente.city
                ? [
                    "Cidade:",
                    `${cliente.city}${cliente.state ? `/${cliente.state}` : ""}`,
                  ]
                : null,
            ].filter(Boolean) as [string, string][]
          ).map(([label, value], i) => (
            <View key={i} style={{ flexDirection: "row", marginBottom: 3 }}>
              <Text style={s.dataLabel}>{label}</Text>
              <Text style={s.dataValue}>{value}</Text>
            </View>
          ))}
          {cliente.menor_incapaz && cliente.responsavel_nome && (
            <View
              style={{
                flexDirection: "row",
                marginTop: 4,
                paddingTop: 4,
                borderTopWidth: 0.5,
                borderTopColor: "#E2E8F0",
              }}
            >
              <Text style={s.dataLabel}>Responsável:</Text>
              <Text style={s.dataValue}>
                {cliente.responsavel_nome}
                {cliente.responsavel_parentesco
                  ? ` (${cliente.responsavel_parentesco})`
                  : ""}
                {cliente.responsavel_cpf
                  ? ` — CPF: ${cliente.responsavel_cpf}`
                  : ""}
              </Text>
            </View>
          )}
        </View>

        {/* Tabela de lançamentos */}
        <View style={{ marginBottom: 14 }}>
          <Text style={s.sectionTitle}>Lançamentos</Text>
          <View
            style={{
              flexDirection: "row",
              backgroundColor: "#EEF2FF",
              paddingHorizontal: 8,
              paddingVertical: 6,
              borderRadius: 4,
              marginBottom: 2,
            }}
          >
            <TableHeaderCell label="Vencimento" flex={1.3} cfg={pdfCfg} />
            <TableHeaderCell label="Tipo" flex={1.1} cfg={pdfCfg} />
            <TableHeaderCell label="Descrição" flex={3.2} cfg={pdfCfg} />
            <TableHeaderCell
              label="Valor"
              flex={1.3}
              align="right"
              cfg={pdfCfg}
            />
            <TableHeaderCell
              label="Status"
              flex={1.1}
              align="center"
              cfg={pdfCfg}
            />
            <TableHeaderCell label="Pagamento" flex={1.3} cfg={pdfCfg} />
          </View>
          {rows.map((r, i) => {
            const isEntrada = r.tipo === "entrada";
            const tone: "ok" | "warn" | "bad" =
              r.status === "pago"
                ? "ok"
                : r.status === "cancelado"
                  ? "bad"
                  : "warn";
            const label =
              r.status === "pago"
                ? "Pago"
                : r.status === "cancelado"
                  ? "Desconto"
                  : "Pendente";
            return (
              <View
                key={r.id}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingHorizontal: 8,
                  paddingVertical: 5,
                  backgroundColor: i % 2 === 0 ? "#FFFFFF" : "#F8FAFC",
                  borderBottomWidth: 0.5,
                  borderBottomColor: "#E2E8F0",
                }}
              >
                <TableCell flex={1.3} cfg={pdfCfg} color="#555">
                  {r.data_vencimento}
                </TableCell>
                <TableCell flex={1.1} cfg={pdfCfg} color="#555">
                  {isEntrada ? "Honorário" : "Despesa"}
                </TableCell>
                <TableCell flex={3.2} cfg={pdfCfg}>
                  {r.descricao}
                  {r.processo_tipo ? ` (${r.processo_tipo})` : ""}
                </TableCell>
                <TableCell
                  flex={1.3}
                  align="right"
                  cfg={pdfCfg}
                  color={isEntrada ? "#15803D" : "#DC2626"}
                  bold
                >
                  {isEntrada ? "" : "− "}
                  {fmt(r.valor)}
                </TableCell>
                <View style={{ flex: 1.1, alignItems: "center" }}>
                  <StatusBadge label={label} tone={tone} />
                </View>
                <TableCell flex={1.3} cfg={pdfCfg} color="#555">
                  {r.data_pagamento ?? "—"}
                </TableCell>
              </View>
            );
          })}
        </View>

        {/* Resumo financeiro */}
        <View
          wrap={false}
          style={{
            borderWidth: 1,
            borderColor: "#E2E8F0",
            borderRadius: 4,
            padding: 10,
          }}
        >
          <Text style={[s.sectionTitle, { marginBottom: 6 }]}>
            Resumo Financeiro
          </Text>
          {[
            ["Honorários lançados", honorariosLancados, "#0F172A"],
            ["Pagamentos recebidos", totalPago, "#166534"],
            ...(totalDesconto > 0
              ? ([["Desconto concedido", totalDesconto, "#991B1B"]] as const)
              : []),
            ...(totalDespesas > 0
              ? ([["Despesas / Custos", totalDespesas, "#991B1B"]] as const)
              : []),
          ].map(([label, value, color]) => (
            <View
              key={label as string}
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                marginBottom: 4,
              }}
            >
              <Text
                style={{
                  fontFamily: pdfCfg.fontRegular,
                  fontSize: Math.max(pdfCfg.fontSize - 2, 9),
                  color: color as string,
                }}
              >
                {label}
              </Text>
              <Text
                style={{
                  fontFamily: pdfCfg.fontBold,
                  fontSize: Math.max(pdfCfg.fontSize - 2, 9),
                  color: color as string,
                }}
              >
                {fmt(value as number)}
              </Text>
            </View>
          ))}
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: "#E2E8F0",
              marginTop: 4,
              paddingTop: 6,
              flexDirection: "row",
              justifyContent: "space-between",
            }}
          >
            <Text
              style={{
                fontFamily: pdfCfg.fontBold,
                fontSize: Math.max(pdfCfg.fontSize - 1, 10),
                color: "#92400E",
              }}
            >
              Saldo devedor
            </Text>
            <Text
              style={{
                fontFamily: pdfCfg.fontBold,
                fontSize: Math.max(pdfCfg.fontSize + 1, 12),
                color: "#92400E",
              }}
            >
              {fmt(saldoDevedor)}
            </Text>
          </View>
        </View>

        <View
          wrap={false}
          style={{
            marginTop: 24,
            paddingTop: 10,
            borderTopWidth: 1,
            borderTopColor: "#E2E8F0",
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "flex-end",
          }}
        >
          <Text
            style={{
              fontFamily: pdfCfg.fontRegular,
              fontSize: Math.max(pdfCfg.fontSize - 4, 7),
              color: "#94A3B8",
              lineHeight: 1.5,
            }}
          >
            {`Documento gerado em ${date}\nEste demonstrativo é meramente informativo.`}
          </Text>
          <SignatureBlock
            cfg={pdfCfg}
            lines={[lawyerName(config), `Advogado(a) — ${lawyerOab(config)}`]}
          />
        </View>

        <PageFooter config={config} logoData={logoData} date={date} s={s} />
      </Page>
    </Document>
  );
}

// ── Recibo de Quitação de Honorários ──────────────────────────

export function QuitacaoPdfDoc({
  cliente,
  lancamentos,
  date,
  config,
  logoData,
}: {
  cliente: ClienteParaRecibo;
  lancamentos: RelatorioLancamento[];
  date: string;
} & SharedProps) {
  const pdfCfg = getPdfConfig(config, !!config && config.modelo_timbrado_ativo);
  const s = buildStyles(pdfCfg);

  const itens = sortByVencimentoAsc(
    lancamentos.filter((r) => r.tipo === "entrada")
  );
  const totalCombinado = itens.reduce((sum, r) => sum + r.valor, 0);
  const totalPago = itens
    .filter((r) => r.status === "pago")
    .reduce((sum, r) => sum + r.valor, 0);
  const totalDesconto = itens
    .filter((r) => r.status === "cancelado")
    .reduce((sum, r) => sum + r.valor, 0);

  // O nome do cliente já aparece na declaração acima da tabela — repeti-lo
  // em toda linha (padrão de descrição usado ao lançar honorário) só
  // poluía a coluna Descrição.
  const limparDescricao = (descricao: string): string => {
    const semNome = descricao
      .split(cliente.name)
      .join("")
      .replace(/—\s*—/g, "—")
      .replace(/^[\s—-]+|[\s—-]+$/g, "")
      .trim();
    return semNome || descricao;
  };

  const cidade = config?.cidade || "____________________";
  const estado = config?.estado ? `/${config.estado}` : "";

  return (
    <Document
      title={`Recibo de Quitação — ${cliente.name}`}
      author={authorName(config)}
    >
      <Page size="A4" style={s.page}>
        <PageHeader config={config} logoData={logoData} s={s} />

        <Text style={s.docTitle}>RECIBO DE QUITAÇÃO DE HONORÁRIOS</Text>

        <Text style={[s.body, { marginBottom: 14 }]}>
          {lawyerName(config)}
          {lawyerOab(config)
            ? `, inscrito(a) na OAB sob o nº ${lawyerOab(config)}`
            : ""}
          , declara, para os devidos fins, que recebeu de{" "}
          {identificacaoCliente(cliente)}, a quantia total de{" "}
          <Text style={{ fontFamily: pdfCfg.fontBold }}>{fmt(totalPago)}</Text>
          {totalDesconto > 0
            ? `, tendo concedido desconto de ${fmt(totalDesconto)} sobre o valor originalmente combinado de ${fmt(totalCombinado)},`
            : ""}{" "}
          referente aos honorários advocatícios discriminados abaixo,
          integralmente quitados.
        </Text>

        <Text style={[s.body, { marginBottom: 18 }]}>
          Dá-se, por conseguinte, plena, geral e irrevogável quitação, não
          havendo mais nada a reclamar a este título.
        </Text>

        <View wrap={false}>
          <View
            style={{
              flexDirection: "row",
              backgroundColor: "#EEF2FF",
              paddingHorizontal: 8,
              paddingVertical: 6,
              borderRadius: 4,
              marginBottom: 2,
            }}
          >
            <TableHeaderCell label="Data" flex={1.2} cfg={pdfCfg} />
            <TableHeaderCell label="Descrição" flex={4} cfg={pdfCfg} />
            <TableHeaderCell
              label="Situação"
              flex={1.3}
              align="center"
              cfg={pdfCfg}
            />
            <TableHeaderCell
              label="Valor"
              flex={1.5}
              align="right"
              cfg={pdfCfg}
            />
          </View>
          {itens.map((r, i) => (
            <View
              key={r.id}
              style={{
                flexDirection: "row",
                alignItems: "center",
                paddingHorizontal: 8,
                paddingVertical: 5,
                backgroundColor: i % 2 === 0 ? "#FFFFFF" : "#F8FAFC",
                borderBottomWidth: 0.5,
                borderBottomColor: "#E2E8F0",
              }}
            >
              <TableCell flex={1.2} cfg={pdfCfg} color="#555">
                {r.data_pagamento ?? r.data_vencimento}
              </TableCell>
              <TableCell flex={4} cfg={pdfCfg}>
                {limparDescricao(r.descricao)}
                {r.processo_tipo ? ` (${r.processo_tipo})` : ""}
              </TableCell>
              <View style={{ flex: 1.3, alignItems: "center" }}>
                <StatusBadge
                  label={r.status === "pago" ? "Pago" : "Desconto"}
                  tone={r.status === "pago" ? "ok" : "bad"}
                />
              </View>
              <TableCell flex={1.5} align="right" cfg={pdfCfg} bold>
                {fmt(r.valor)}
              </TableCell>
            </View>
          ))}
        </View>

        <Text style={[s.body, { marginTop: 36, textAlign: "center" }]}>
          {cidade}
          {estado}, {date}.
        </Text>

        <View
          style={{
            marginTop: 50,
            flexDirection: "row",
            justifyContent: "center",
          }}
        >
          <SignatureBlock
            cfg={pdfCfg}
            lines={[lawyerName(config), `Advogado(a) — ${lawyerOab(config)}`]}
          />
        </View>

        <PageFooter config={config} logoData={logoData} date={date} s={s} />
      </Page>
    </Document>
  );
}
