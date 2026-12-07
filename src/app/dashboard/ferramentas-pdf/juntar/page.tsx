"use client";

import { useState, useCallback } from "react";
import Link from "next/link";
import { juntarPdfs } from "@/lib/pdf-ferramentas-locais";

function fmtBytes(b: number) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

function Icone() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#9333ea"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z" />
      <path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12" />
      <path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17" />
    </svg>
  );
}

const cardStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.85)",
  border: "1px solid rgba(232,228,223,0.8)",
  borderRadius: 20,
  padding: 28,
  boxShadow: "0 2px 12px rgba(0,0,0,0.04)",
  display: "flex",
  flexDirection: "column",
  gap: 20,
};

const iconBoxStyle: React.CSSProperties = {
  width: 44,
  height: 44,
  borderRadius: 12,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  background:
    "linear-gradient(to bottom right, #faf5ff, #fff, rgba(243,232,255,0.7))",
  border: "1px solid rgba(192,132,252,0.35)",
  boxShadow:
    "inset 0 0 0 1px rgba(255,255,255,0.6), 0 1px 3px rgba(0,0,0,0.08)",
};

export default function JuntarPage() {
  const [files, setFiles] = useState<File[]>([]);
  const [drag, setDrag] = useState(false);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState("");
  const [resultado, setResultado] = useState<{
    url: string;
    totalPaginas: number;
    totalSize: number;
  } | null>(null);

  const handleFiles = useCallback((incoming: FileList | null) => {
    if (!incoming?.length) return;
    const novos = Array.from(incoming).filter((f) =>
      f.name.toLowerCase().endsWith(".pdf")
    );
    if (!novos.length) {
      setErro("Selecione arquivos PDF.");
      return;
    }
    setFiles((prev) => [...prev, ...novos]);
    setErro("");
    setResultado(null);
  }, []);

  function removerArquivo(i: number) {
    setFiles((prev) => prev.filter((_, idx) => idx !== i));
    setResultado(null);
  }

  async function handleProcessar() {
    if (files.length < 2) {
      setErro("Selecione pelo menos 2 arquivos para juntar.");
      return;
    }
    setErro("");
    setResultado(null);
    setLoading(true);

    try {
      const buffers = await Promise.all(files.map((f) => f.arrayBuffer()));
      const bytes = await juntarPdfs(buffers);
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: "application/pdf",
      });
      const url = URL.createObjectURL(blob);

      const { PDFDocument } = await import("pdf-lib");
      const doc = await PDFDocument.load(bytes);

      setResultado({
        url,
        totalPaginas: doc.getPageCount(),
        totalSize: bytes.length,
      });
    } catch {
      setErro(
        "Erro ao juntar os PDFs. Verifique se todos os arquivos são PDFs válidos."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ maxWidth: 680, margin: "0 auto" }}>
      <nav style={{ fontSize: 13, color: "#666", marginBottom: 24 }}>
        <Link
          href="/dashboard"
          style={{ color: "#666", textDecoration: "none" }}
        >
          Início
        </Link>
        <span style={{ margin: "0 6px" }}>/</span>
        <Link
          href="/dashboard/ferramentas-pdf"
          style={{ color: "#666", textDecoration: "none" }}
        >
          Ferramentas de PDFs
        </Link>
        <span style={{ margin: "0 6px" }}>/</span>
        <span style={{ color: "#2d2d2d" }}>Juntar PDFs</span>
      </nav>

      <header style={{ marginBottom: 32 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={iconBoxStyle}>
            <Icone />
          </div>
          <div>
            <h1
              style={{
                fontSize: 24,
                fontWeight: 700,
                color: "#2d2d2d",
                margin: "0 0 4px",
              }}
            >
              Juntar PDFs
            </h1>
            <p style={{ fontSize: 14, color: "#666", margin: 0 }}>
              Processado localmente no navegador — o arquivo não sai do seu
              computador
            </p>
          </div>
        </div>
      </header>

      <div style={cardStyle}>
        <div
          onClick={() =>
            (document.getElementById("pdf-input") as HTMLInputElement)?.click()
          }
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            handleFiles(e.dataTransfer.files);
          }}
          style={{
            border: `2px dashed ${drag ? "#9333ea" : "rgba(192,132,252,0.4)"}`,
            borderRadius: 16,
            background: drag
              ? "rgba(243,232,255,0.25)"
              : "rgba(255,255,255,0.6)",
            padding: "32px 24px",
            textAlign: "center",
            cursor: "pointer",
            transition: "all 0.2s ease",
          }}
        >
          <input
            id="pdf-input"
            type="file"
            accept=".pdf"
            multiple
            style={{ display: "none" }}
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <div style={{ fontSize: 32, marginBottom: 10 }}>📂</div>
          <p
            style={{
              fontSize: 15,
              fontWeight: 600,
              color: "#2d2d2d",
              margin: "0 0 6px",
            }}
          >
            Arraste os arquivos aqui
          </p>
          <p style={{ fontSize: 13, color: "#666", margin: 0 }}>
            ou clique para selecionar · .pdf · pode selecionar vários de uma
            vez, ou clicar de novo para adicionar mais
          </p>
        </div>

        {files.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {files.map((f, i) => (
              <div
                key={`${f.name}-${i}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  background: "rgba(255,255,255,0.6)",
                  border: "1px solid rgba(232,228,223,0.8)",
                  borderRadius: 10,
                  padding: "8px 12px",
                }}
              >
                <span style={{ fontSize: 12, color: "#9333ea", width: 18 }}>
                  {i + 1}.
                </span>
                <span style={{ fontSize: 18 }}>📄</span>
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    color: "#2d2d2d",
                    flex: 1,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {f.name}
                </span>
                <span style={{ fontSize: 12, color: "#666" }}>
                  {fmtBytes(f.size)}
                </span>
                <button
                  onClick={() => removerArquivo(i)}
                  style={{
                    background: "none",
                    border: "none",
                    color: "#c0392b",
                    cursor: "pointer",
                    fontSize: 13,
                    padding: "2px 6px",
                  }}
                  aria-label={`Remover ${f.name}`}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}

        {erro && (
          <div
            style={{
              borderRadius: 10,
              background: "#fff1f0",
              border: "1px solid #ffd6d6",
              padding: "10px 14px",
              fontSize: 13,
              color: "#c0392b",
            }}
          >
            ⚠️ {erro}
          </div>
        )}

        {resultado && (
          <div
            style={{
              borderRadius: 10,
              background: "#f0fff4",
              border: "1px solid #b7f0cc",
              padding: "14px 18px",
            }}
          >
            <p
              style={{
                margin: "0 0 4px",
                fontSize: 14,
                fontWeight: 600,
                color: "#166534",
              }}
            >
              ✅ PDFs juntados!
            </p>
            <p style={{ margin: "0 0 10px", fontSize: 13, color: "#166534" }}>
              {resultado.totalPaginas} página
              {resultado.totalPaginas !== 1 ? "s" : ""} ·{" "}
              {fmtBytes(resultado.totalSize)}
            </p>
            <a
              href={resultado.url}
              download="juntado.pdf"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                background: "#166534",
                color: "white",
                borderRadius: 8,
                padding: "8px 16px",
                fontSize: 13,
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              ⬇️ Baixar PDF juntado
            </a>
          </div>
        )}

        <button
          onClick={handleProcessar}
          disabled={loading || files.length < 2}
          style={{
            background: loading ? "rgba(147,51,234,0.6)" : "#9333ea",
            color: "white",
            border: "none",
            borderRadius: 12,
            padding: "13px 24px",
            fontSize: 15,
            fontWeight: 600,
            cursor: loading || files.length < 2 ? "not-allowed" : "pointer",
            opacity: files.length < 2 ? 0.5 : 1,
            transition: "all 0.2s ease",
          }}
        >
          {loading ? "⏳ Processando…" : "Juntar PDFs"}
        </button>
      </div>
    </div>
  );
}
