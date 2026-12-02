import type { NextConfig } from "next";
import path from "path";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-XSS-Protection", value: "1; mode=block" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self' https:",
      "frame-ancestors 'none'",
      "object-src 'none'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  typescript: {
    // tsc --noEmit runs cleanly; skip redundant typecheck in build worker (OOM on this machine)
    ignoreBuildErrors: true,
  },
  serverExternalPackages: [
    "@react-pdf/renderer",
    "openai",
    "pdf-parse",
    "pdfjs-dist",
    "@napi-rs/canvas",
    "pdf-parse/worker",
  ],
  // pdfjs-dist, em Node, tenta importar dinamicamente o próprio
  // pdf.worker.mjs pra rodar um "fake worker" (inline, sem Worker thread de
  // verdade) — esse import não é um specifier estático, então o tracing do
  // Next não inclui o arquivo sozinho no bundle da função serverless.
  // Achado em produção (2026-12-02): resolveFotosCliente (modelo-fotos-
  // cliente.ts) falhava silenciosamente em toda Vercel Function com
  // "Cannot find module '.../pdfjs-dist/legacy/build/pdf.worker.mjs'" — as
  // fotos simplesmente não apareciam no PDF gerado, sem erro visível pro
  // usuário (só no log do servidor). Local (tsx) nunca pegava isso porque
  // não passa pelo tracing/bundling do Next.
  outputFileTracingIncludes: {
    "/api/gerar-modelo": [
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
    ],
    "/api/integracoes/prevbot/contrato": [
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
    ],
    // enviarEnvelopeParaTramitaSign (assinaturas-actions.ts) é chamada a
    // partir destas duas páginas (salvarEnvelopeAction/reenviarAssinaturaAction).
    "/dashboard/assinaturas/novo": [
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
    ],
    "/dashboard/assinaturas/\\[id\\]": [
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
    ],
  },
  turbopack: {
    root: path.resolve(__dirname),
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
