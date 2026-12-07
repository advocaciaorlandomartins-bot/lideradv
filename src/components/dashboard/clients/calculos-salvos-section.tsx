import type { CalculoFinanceiroSalvo } from "@/lib/calculos-financeiros-db";

const TIPO_LABEL: Record<string, string> = {
  juros_simples: "Juros simples",
  juros_compostos: "Juros compostos",
  honorario_percentual: "Honorário — percentual sobre valor",
  honorario_fixo: "Honorário — valor fixo",
  honorario_exito: "Honorário — êxito",
};

function formatarBRL(v: unknown): string {
  const n = Number(v);
  return Number.isFinite(n)
    ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : "—";
}

export default function CalculosSalvosSection({
  calculos,
}: {
  calculos: CalculoFinanceiroSalvo[];
}) {
  if (calculos.length === 0) return null;

  return (
    <div className="rounded-xl border border-border bg-white p-5 shadow-sm">
      <h3 className="font-heading text-sm font-bold text-fg mb-1">
        Cálculos salvos ({calculos.length})
      </h3>
      <p className="font-body text-xs text-muted mb-3">
        Feitos no módulo Calculadoras — resultado de apoio, confira antes de
        usar.
      </p>
      <ul className="divide-y divide-border">
        {calculos.map((c) => (
          <li key={c.id} className="flex items-center justify-between py-2">
            <div>
              <p className="font-body text-sm font-semibold text-fg">
                {TIPO_LABEL[c.tipo] ?? c.tipo}
              </p>
              <p className="font-body text-xs text-muted">
                {c.created_at_formatted} · por {c.criado_por}
              </p>
            </div>
            <p className="font-heading text-sm font-bold text-emerald-700">
              {formatarBRL(c.resultado.resultado)}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
