import ResetSenhaForm from "@/components/reset-senha-form";
import { getBrandingSrcs } from "@/lib/branding";

export default async function ResetSenhaPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug?: string[] }>;
  searchParams: Promise<{ token?: string; redefinido?: string }>;
}) {
  // Rota catch-all opcional, mesmo padrão de /login e /registro: o link de
  // e-mail gerado por requestPasswordResetAction sempre carrega o slug da
  // conta (/reset-senha/<slug>?token=...); sem segmento, cai na
  // controladora — cobre qualquer link antigo já enviado antes desta
  // mudança.
  const { slug: slugSegments } = await params;
  const slug = slugSegments?.[0] ?? "";
  const search = await searchParams;
  const { logoSrc } = await getBrandingSrcs();
  return (
    <ResetSenhaForm
      token={search.token ?? null}
      slug={slug}
      logoSrc={logoSrc}
    />
  );
}
