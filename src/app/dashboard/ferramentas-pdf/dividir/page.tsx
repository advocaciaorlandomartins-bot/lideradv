"use client";

import { useState, useCallback } from "react";
import Link from "next/link";
import {
  dividirPdf,
  zipArquivos,
  type ModoDivisao,
} from "@/lib/pdf-ferramentas-locais";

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
      <circle cx="6" cy="6" r="3" />
      <path d="M8.12 8.12 12 12" />
      <path d="M20 4 8.12 15.88" />
      <circle cx="6" cy="18" r="3" />
      <path d="M14.8 14.8 20 20" />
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

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 12,
  fontWeight: 600,
  color: "#555",
  marginBottom: 6,
  textTransform: "uppercase",
  letterSpacing: "0.05em",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  height: 40,
  borderRadius: 10,
  border: "1px solid #e8e4df",
  background: "white",
  padding: "0 12px",
  fontSize: 14,
  color: "#2d2d2d",
  outline: "none",
  boxSizing: "border-box",
};

export default function DividirPage() {
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [modo, setModo] = useState<ModoDivisao>("paginas");
  const [paginas, setPaginas] = useState("");
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState("");
  const [resultado, setResultado] = useState<{
    url: string;
    nomeDownload: string;
    quantidadeArquivos: number;
  } | null>(null);

  const handleFiles = useCallback((files: FileList | null) => {
    if (!files?.length) return;
    const f = files[0];
    if (!f.name.toLowerCase().endsWith(".pdf")) {
      setErro("Selecione um arquivo PDF.");
      return;
    }
    setFile(f);
    setErro("");
    setResultado(null);
  }, []);

  async function handleProcessar() {
    if (!file) return;
    setErro("");
    setResultado(null);
    setLoading(true);

    try {
      const buf = await file.arrayBuffer();
      const arquivos = await dividirPdf(buf, modo, paginas);

      if (arquivos.length === 1) {
        const blob = new Blob([arquivos[0].bytes.buffer as ArrayBuffer], {
          type: "application/pdf",
        });
        setResultado({
          url: URL.createObjectURL(blob),
          nomeDownload: arquivos[0].nome,
          quantidadeArquivos: 1,
        });
      } else {
        const zipBytes = await zipArquivos(arquivos);
        const blob = new Blob([zipBytes.buffer as ArrayBuffer], {
          type: "application/zip",
        });
        setResultado({
          url: URL.createObjectURL(blob),
          nomeDownload: "dividido.zip",
          quantidadeArquivos: arquivos.length,
        });
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao dividir o PDF.");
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
        <span style={{ color: "#2d2d2d" }}>Dividir PDFs</span>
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
              Dividir PDFs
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
            style={{ display: "none" }}
            onChange={(e) => handleFiles(e.target.files)}
          />
          {!file ? (
            <>
              <div style={{ fontSize: 32, marginBottom: 10 }}>📂</div>
              <p
                style={{
                  fontSize: 15,
                  fontWeight: 600,
                  color: "#2d2d2d",
                  margin: "0 0 6px",
                }}
              >
                Arraste o arquivo aqui
              </p>
              <p style={{ fontSize: 13, color: "#666", margin: 0 }}>
                ou clique para selecionar · .pdf
              </p>
            </>
          ) : (
            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                }}
              >
                <span style={{ fontSize: 18 }}>📄</span>
                <span
                  style={{ fontSize: 14, fontWeight: 600, color: "#2d2d2d" }}
                >
                  {file.name}
                </span>
                <span style={{ fontSize: 12, color: "#666" }}>
                  ({fmtBytes(file.size)})
                </span>
              </div>
              <p
                style={{
                  fontSize: 12,
                  color: "#9333ea",
                  margin: "8px 0 0",
                  fontWeight: 500,
                }}
              >
                Clique para trocar o arquivo
              </p>
            </div>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <label style={labelStyle}>Modo de divisão</label>
            <select
              value={modo}
              onChange={(e) => setModo(e.target.value as ModoDivisao)}
              style={inputStyle}
            >
              <option value="paginas">Por intervalo de páginas</option>
              <option value="individual">Uma página por arquivo</option>
            </select>
          </div>
          {modo === "paginas" && (
            <div>
              <label style={labelStyle}>Páginas (ex: 1-3, 5, 7-9)</label>
              <input
                type="text"
                value={paginas}
                onChange={(e) => setPaginas(e.target.value)}
                placeholder="Deixe em branco para extrair todas"
                style={inputStyle}
              />
            </div>
          )}
        </div>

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
              ✅ PDF dividido!
            </p>
            <p style={{ margin: "0 0 10px", fontSize: 13, color: "#166534" }}>
              {resultado.quantidadeArquivos} arquivo
              {resultado.quantidadeArquivos !== 1 ? "s" : ""} gerado
              {resultado.quantidadeArquivos !== 1 ? "s" : ""}
            </p>
            <a
              href={resultado.url}
              download={resultado.nomeDownload}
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
              ⬇️ Baixar {resultado.nomeDownload}
            </a>
          </div>
        )}

        <button
          onClick={handleProcessar}
          disabled={loading || !file}
          style={{
            background: loading ? "rgba(147,51,234,0.6)" : "#9333ea",
            color: "white",
            border: "none",
            borderRadius: 12,
            padding: "13px 24px",
            fontSize: 15,
            fontWeight: 600,
            cursor: loading || !file ? "not-allowed" : "pointer",
            opacity: !file ? 0.5 : 1,
            transition: "all 0.2s ease",
          }}
        >
          {loading ? "⏳ Processando…" : "Dividir PDF"}
        </button>
      </div>
    </div>
  );
}
