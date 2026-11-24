# Calculadora de Prazo Fatal — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a single pure engine for every deadline date LiderAdv computes (dias úteis/corridos, feriados, recesso), wire it into `controles` (tipo='prazos'), into the Íris agent, and into the publication-detail page that already auto-creates `controle`s — replacing the old 8-fixed-holiday calculator everywhere it's used.

**Architecture:** A pure, dependency-free module (`src/lib/prazos/calcular-prazo.ts`) is the single source of truth for date math, consumed by: a new `feriados` table + `feriados-db.ts` (calendar storage/lookup, no per-conta column needed — the whole database is already one conta's own), a "Calcular prazo" panel added to the existing `ControleForm`, a new Íris tool mirroring `criar_controle`, and the two existing publication call sites that currently use `publicacoes-datas.ts`. Three points in this plan are hard stops pending Orlando's explicit sign-off (he is the lawyer, not me) — see the Global Constraints below; implementers executing those tasks must treat the checkpoint step as blocking, not advisory.

**Tech Stack:** Next.js 15 / TypeScript / Neon Postgres (`@neondatabase/serverless`) / Vitest. No new dependency — native `Date`, following the project's existing convention (confirmed zero `date-fns`/`dayjs` usage anywhere in the codebase).

**Spec:** `docs/superpowers/specs/2026-11-23-calculadora-prazo-fatal-design.md`

## Global Constraints

- Dates everywhere in the new engine and its storage are `yyyy-mm-dd` strings — never `Date` objects — to avoid timezone bugs (per spec's engine design).
- No new table gets an `escritorio_id`/`conta_id` column — multi-tenant isolation is physical (one database per conta) and automatic (per spec's "Achado que muda o desenho dos feriados").
- All new DB writes (table creation, national-holiday seed) go through `rodarMigrations()` in `src/lib/migrations-lideradv.ts`, never a one-off script — this is the only mechanism that propagates to every active conta.
- Run `vitest`/`tsc` from an uppercase `D:\` path, never lowercase `d:\` (known Windows bug in this environment — silently breaks module resolution otherwise).
- **Checkpoint A (blocks Task 1 from being trusted in production, does not block writing it):** the exact counting rules in Task 1 (dia 1, o que é ignorado em `uteis`, recesso 20/12–20/01, prorrogação) come from the spec's own "Regras exatas" section, which the spec states were "already validated by Orlando" — but that validation happened during brainstorming, not against the literal CPC articles. Before this engine's output is relied on for a real fatal deadline, Task 1's final step requires an explicit sign-off message from Orlando confirming the legal basis (CPC art. 219/220/224, regra do INSS/CRPS, Juizados) matches what Task 1 implemented. Do not skip this step or infer a "yes" from silence.
- **Checkpoint B (blocks activating the "Justiça Federal" holiday profile, does not block the feriados table/seed of the 8 uncontroversial national holidays):** Task 2 seeds only the 8 national civil holidays already hardcoded today in `publicacoes-datas.ts` (uncontroversial, already in production). The "Justiça Federal" profile (Carnaval, Semana Santa, etc.) is a separate, inactive list that Task 2 writes to a doc for Orlando to approve — it must never be seeded or offered as an activatable calendar option before that approval is recorded.
- **Checkpoint C (blocks Task 5):** swapping the date engine that feeds the already-live "Criar prazo" button on the publication page (see spec's "Publicação → prazo" section) changes real dates for a mechanism already in production. Task 5's first step is a blocking confirmation from Orlando of the disponibilização→publicação→início rule before the swap ships.

## Review Focus

- **Prazo that lands exactly on a non-expediente day repeatedly (chained holidays/weekend):** `calcularPrazo` must advance past _every_ consecutive non-expediente day, not just one — a Friday holiday followed by a weekend must land on Monday (or later if Monday is also a holiday). Pinned in Task 1.
- **`dias: 0`:** a zero-day deadline (e.g. a lembrete window collapsing to "today") must return `inicio` itself as `dataFatal`, not loop forever or throw. Pinned in Task 1.
- **Local feriado added mid-calendar-year that lands on a date already used in a saved `controle`:** `getCalendario()` must reflect new rows immediately (no caching) — a holiday added today must count for prazo calculations made moments later. Pinned in Task 2's test for `getCalendario`.
- **`diasDesconsiderados` containing a date outside the `[inicio, dataFatal]` window:** must be silently ignored by the day-type classifier, not cause a day count mismatch — a user fat-fingering a date in "Ver contagem" shouldn't corrupt the result. Pinned in Task 1.
- **Íris tool called with a `calendario` that doesn't exist yet for a brand-new conta (empty `feriados` table before migration runs):** `calcularPrazo` must still compute using weekends/recesso alone and surface `avisos` noting zero feriados were found, never silently pretend holidays don't exist by crashing. Pinned in Task 4's Íris test.

---

### Task 1: Motor de cálculo puro

**Files:**

- Create: `src/lib/prazos/calcular-prazo.ts`
- Test: `src/lib/prazos/calcular-prazo.test.ts`

**Interfaces:**

- Produces (used by every later task):

  ```ts
  export interface DiaCalculado {
    data: string; // yyyy-mm-dd
    numero?: number;
    tipo: "util" | "fimDeSemana" | "feriado" | "recesso" | "desconsiderado";
  }
  export interface ResultadoPrazo {
    dataFatal: string;
    motivoProrrogacao?: string;
    dias: DiaCalculado[];
    avisos: string[];
  }
  export function calcularPrazo(params: {
    inicio: string;
    dias: number;
    modo: "uteis" | "corridos";
    suspenderRecesso?: boolean; // default true
    diasDesconsiderados?: string[];
    calendario: { data: string; nome: string }[];
  }): ResultadoPrazo;
  export function calcularLembrete(
    dataFatal: string,
    diasUteisAntes: number,
    hoje: string,
    calendario: { data: string; nome: string }[]
  ): { dataLembrete: string; aviso?: string };
  ```

- [ ] **Step 1: Write failing tests for `calcularPrazo`**

```ts
import { describe, it, expect } from "vitest";
import { calcularPrazo, calcularLembrete } from "./calcular-prazo";

describe("calcularPrazo", () => {
  // Convenção confirmada no design doc: o dia de início conta como dia 1 —
  // 2027-03-01 é segunda-feira (confirmado com Date nativo antes de escrever
  // este plano). Os dois testes abaixo usam a mesma dias=8 pra contrastar
  // uteis vs corridos a partir do mesmo início.
  it("uteis ignora fim de semana: 8 dias úteis a partir de uma segunda-feira pula o fim de semana do meio", () => {
    // dia1=01(seg) dia2=02(ter) dia3=03(qua) dia4=04(qui) dia5=05(sex)
    // [06(sab)/07(dom) não contam] dia6=08(seg) dia7=09(ter) dia8=10(qua)
    const r = calcularPrazo({
      inicio: "2027-03-01",
      dias: 8,
      modo: "uteis",
      suspenderRecesso: false,
      calendario: [],
    });
    expect(r.dataFatal).toBe("2027-03-10");
  });

  it("corridos conta todos os dias inclusive fim de semana", () => {
    // dia1=01 ... dia8=08 (01+7), sem pular nada
    const r = calcularPrazo({
      inicio: "2027-03-01",
      dias: 8,
      modo: "corridos",
      suspenderRecesso: false,
      calendario: [],
    });
    expect(r.dataFatal).toBe("2027-03-08");
  });

  it("empurra pro próximo dia útil quando o dia final cai num feriado e preenche motivoProrrogacao", () => {
    // dia1=01(seg) dia2=02(ter, feriado) -> dia final cai em feriado, empurra pra 03(qua)
    const r = calcularPrazo({
      inicio: "2027-03-01",
      dias: 2,
      modo: "corridos",
      suspenderRecesso: false,
      calendario: [{ data: "2027-03-02", nome: "Feriado teste" }],
    });
    expect(r.dataFatal).toBe("2027-03-03");
    expect(r.motivoProrrogacao).toMatch(/Feriado teste/);
  });

  it("empurra por múltiplos dias não-úteis encadeados (feriado de sexta + fim de semana)", () => {
    // dia1=01 ... dia5=05(sex, feriado) -> empurra por 06(sab)/07(dom) -> cai em 08(seg)
    const r = calcularPrazo({
      inicio: "2027-03-01",
      dias: 5,
      modo: "corridos",
      suspenderRecesso: false,
      calendario: [{ data: "2027-03-05", nome: "Feriado teste" }],
    });
    expect(r.dataFatal).toBe("2027-03-08");
  });

  it("suspende contagem durante o recesso 20/12-20/01 em dias corridos quando suspenderRecesso=true", () => {
    const r = calcularPrazo({
      inicio: "2027-12-15",
      dias: 10,
      modo: "corridos",
      suspenderRecesso: true,
      calendario: [],
    });
    // dia1=15(qua) dia2=16 dia3=17 dia4=18(sab, corridos conta) dia5=19(dom, conta)
    // -> recesso 20/12-20/01 pulado inteiro (não conta) -> retoma em 21/01 como dia6
    // dia6=21/01 dia7=22 dia8=23 dia9=24 dia10=25 -> dataFatal 2028-01-25
    expect(r.dataFatal).toBe("2028-01-25");
  });

  it("emite aviso fixo do INSS/CRPS quando modo=corridos e suspenderRecesso=true", () => {
    const r = calcularPrazo({
      inicio: "2027-03-01",
      dias: 5,
      modo: "corridos",
      suspenderRecesso: true,
      calendario: [],
    });
    expect(r.avisos.some((a) => a.includes("INSS e do CRPS"))).toBe(true);
  });

  it("dias=0 devolve o próprio início como dataFatal sem travar", () => {
    const r = calcularPrazo({
      inicio: "2027-03-01",
      dias: 0,
      modo: "uteis",
      calendario: [],
    });
    expect(r.dataFatal).toBe("2027-03-01");
  });

  it("ignora diasDesconsiderados fora da janela [inicio, dataFatal]", () => {
    const comFora = calcularPrazo({
      inicio: "2027-03-01",
      dias: 5,
      modo: "uteis",
      suspenderRecesso: false,
      diasDesconsiderados: ["2099-01-01"],
      calendario: [],
    });
    const sem = calcularPrazo({
      inicio: "2027-03-01",
      dias: 5,
      modo: "uteis",
      suspenderRecesso: false,
      calendario: [],
    });
    expect(comFora.dataFatal).toBe(sem.dataFatal);
  });
});

describe("calcularLembrete", () => {
  it("devolve um dia útil antes da dataFatal", () => {
    const r = calcularLembrete("2027-03-08", 2, "2027-03-01", []);
    expect(r.dataLembrete).toBe("2027-03-04");
  });

  it("se o lembrete cair no passado em relação a hoje, devolve hoje com aviso", () => {
    const r = calcularLembrete("2027-03-02", 5, "2027-03-01", []);
    expect(r.dataLembrete).toBe("2027-03-01");
    expect(r.aviso).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run tests, confirm they fail**

Run (from an uppercase `D:\` path): `npx vitest run src/lib/prazos/calcular-prazo.test.ts`
Expected: FAIL — `calcular-prazo.ts` doesn't exist yet.

- [ ] **Step 3: Implement `calcularPrazo` and `calcularLembrete` in `src/lib/prazos/calcular-prazo.ts`**

Day-type classifier: for each calendar day from `inicio` (inclusive, numbered day 1) onward, classify as `fimDeSemana` (getDay 0/6), `feriado` (date in `calendario`), `recesso` (date falls in 20/12–20/01 inclusive, year-spanning, only when `suspenderRecesso !== false`), `desconsiderado` (date in `diasDesconsiderados`), else `util`. In `modo: "uteis"`, only `util` days increment the day counter; in `modo: "corridos"`, every day except `recesso` and `desconsiderado` increments it (weekends and feriados count). Stop incrementing once the counter reaches `dias`; that day is `dataFatal` unless it is itself non-expediente (`fimDeSemana`/`feriado`/`recesso`), in which case keep advancing one day at a time (re-applying the same classification) until landing on a day that is not `fimDeSemana`/`feriado`/`recesso`, and set `motivoProrrogacao` to a human sentence naming the reason (e.g. the holiday's `nome`, or "fim de semana", or "recesso forense") — chain through consecutive pushes rather than stopping after one. `avisos` always includes the fixed INSS/CRPS sentence from the spec when `modo==='corridos' && suspenderRecesso !== false`. `dias=0` returns `inicio` as `dataFatal` with a single-element `dias` array for day `inicio` itself (classified, no `numero`). `calcularLembrete`: walk backward from `dataFatal` consuming `diasUteisAntes` util days (same day-type rules, `suspenderRecesso` not applicable — weekends/feriados just aren't util); if the resulting date is before `hoje`, return `{ dataLembrete: hoje, aviso: "..." }` instead.

- [ ] **Step 4: Run tests, confirm they pass**

Run: `npx vitest run src/lib/prazos/calcular-prazo.test.ts`
Expected: PASS (all cases above)

- [ ] **Step 5: Checkpoint A — get Orlando's sign-off before this engine is trusted**

Send Orlando the exact rules Task 1 implemented (dia 1 = início; o que `uteis` ignora; recesso 20/12–20/01; regra de prorrogação) and ask him to confirm they match CPC art. 219/220/224, a regra do INSS/CRPS e a regra dos Juizados — quote the spec's "O que fica pro Orlando confirmar" section verbatim. Do not mark this step done, and do not let any later task that depends on this engine go live for real users, until his confirmation is recorded (a message in this conversation, or a note committed to the design doc).

- [ ] **Step 6: Commit**

```bash
git add src/lib/prazos/calcular-prazo.ts src/lib/prazos/calcular-prazo.test.ts
git commit -m "feat: motor puro de calculo de prazo (dias uteis/corridos, feriados, recesso)"
```

---

### Task 2: Tabela de feriados e `feriados-db.ts`

**Files:**

- Modify: `src/lib/migrations-lideradv.ts` (add table + seed migrations)
- Create: `src/lib/feriados-db.ts`
- Test: `src/lib/feriados-db.test.ts`

**Interfaces:**

- Consumes: nothing from Task 1 directly (pure data access).
- Produces (used by Tasks 3, 4, 5):

  ```ts
  export interface Feriado {
    id: string;
    data: string; // yyyy-mm-dd
    nome: string;
    abrangencia: "nacional" | "federal" | "estadual" | "municipal";
    uf: string | null;
    municipio: string | null;
    tribunal: string | null;
    origem: "seed" | "manual";
    ativo: boolean;
  }
  export async function getCalendario(
    tribunal?: string
  ): Promise<{ data: string; nome: string }[]>;
  export async function listarFeriados(): Promise<Feriado[]>;
  export async function criarFeriadoLocal(input: {
    data: string;
    nome: string;
    abrangencia: Feriado["abrangencia"];
    uf?: string | null;
    municipio?: string | null;
    tribunal?: string | null;
  }): Promise<Feriado>;
  export async function removerFeriado(id: string): Promise<void>;
  ```

- [ ] **Step 1: Add the `feriados` migration to `rodarMigrations()`**

Append to `src/lib/migrations-lideradv.ts`, following the file's existing `await run(name, query)` pattern:

```ts
await run(
  "feriados",
  () => sql`
    CREATE TABLE IF NOT EXISTS feriados (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      data DATE NOT NULL,
      nome TEXT NOT NULL,
      abrangencia TEXT NOT NULL CHECK (abrangencia IN ('nacional','federal','estadual','municipal')),
      uf TEXT,
      municipio TEXT,
      tribunal TEXT,
      origem TEXT NOT NULL DEFAULT 'manual',
      ativo BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(data, nome)
    )
  `
);

await run(
  "feriados.idx_data",
  () =>
    sql`CREATE INDEX IF NOT EXISTS feriados_data_idx ON feriados (data) WHERE ativo`
);
```

- [ ] **Step 2: Add the national-holiday seed migration (the 8 fixed civil holidays, uncontroversial — already live in `publicacoes-datas.ts`'s `FERIADOS_FIXOS`)**

Append a migration that inserts, for years 2026-2030, the 8 fixed-date national holidays (Confraternização Universal 01-01, Tiradentes 04-21, Dia do Trabalho 05-01, Independência 09-07, Nossa Senhora Aparecida 10-12, Finados 11-02, Proclamação da República 11-15, Natal 12-25) as `abrangencia='nacional'`, `origem='seed'`, guarded with `ON CONFLICT (data, nome) DO NOTHING` (relying on Step 1's `UNIQUE(data, nome)`) so the seed is idempotent across reruns. One `await run("feriados.seed_nacional", ...)` block covers all 5 years via a single multi-row `INSERT`. Do not include Carnaval, Semana Santa, Corpus Christi, or any other movable/regional date here — that is Checkpoint B territory, not seeded by this task.

- [ ] **Step 3: Write Checkpoint B's parked list (not seeded, not wired to anything yet)**

Add a new section to `docs/superpowers/specs/2026-11-23-calculadora-prazo-fatal-design.md` titled "Perfil 'Justiça Federal' — lista proposta (não seedada, aguardando aprovação)" listing the dates a Justiça Federal profile would plausibly need (Carnaval — móvel, Quinta e Sexta-feira Santa — móvel, Corpus Christi — móvel) with a note that exact dates must be computed or sourced per year and that none of this is active until Orlando approves it explicitly. This is documentation only — no code reads this list yet.

- [ ] **Step 4: Write failing tests for `feriados-db.ts`**

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockSql = vi.fn();
vi.mock("./db", () => ({ default: mockSql }));

import {
  getCalendario,
  criarFeriadoLocal,
  removerFeriado,
  listarFeriados,
} from "./feriados-db";

describe("feriados-db", () => {
  beforeEach(() => mockSql.mockReset());

  it("getCalendario devolve data/nome de todo feriado ativo", async () => {
    mockSql.mockResolvedValueOnce([
      { data: "2027-01-01", nome: "Confraternização Universal" },
    ]);
    const r = await getCalendario();
    expect(r).toEqual([
      { data: "2027-01-01", nome: "Confraternização Universal" },
    ]);
  });

  it("getCalendario reflete um feriado local recém-criado já na próxima chamada (sem cache)", async () => {
    mockSql.mockResolvedValueOnce([]);
    const antes = await getCalendario();
    mockSql.mockResolvedValueOnce([
      { data: "2027-06-24", nome: "Aniversário da cidade" },
    ]);
    const depois = await getCalendario();
    expect(antes).toEqual([]);
    expect(depois).toEqual([
      { data: "2027-06-24", nome: "Aniversário da cidade" },
    ]);
  });

  it("criarFeriadoLocal grava origem='manual'", async () => {
    mockSql.mockResolvedValueOnce([
      {
        id: "x",
        data: "2027-06-24",
        nome: "Aniversário da cidade",
        abrangencia: "municipal",
        uf: null,
        municipio: "Maceió",
        tribunal: null,
        origem: "manual",
        ativo: true,
      },
    ]);
    const r = await criarFeriadoLocal({
      data: "2027-06-24",
      nome: "Aniversário da cidade",
      abrangencia: "municipal",
      municipio: "Maceió",
    });
    expect(r.origem).toBe("manual");
  });

  it("removerFeriado chama DELETE com o id informado", async () => {
    mockSql.mockResolvedValueOnce([]);
    await removerFeriado("abc");
    expect(mockSql).toHaveBeenCalled();
  });

  it("listarFeriados devolve array mesmo vazio (conta nova, sem migration ainda rodada é um erro de infra, não testado aqui)", async () => {
    mockSql.mockResolvedValueOnce([]);
    const r = await listarFeriados();
    expect(r).toEqual([]);
  });
});
```

- [ ] **Step 5: Run tests, confirm they fail**

Run: `npx vitest run src/lib/feriados-db.test.ts`
Expected: FAIL — module doesn't exist.

- [ ] **Step 6: Implement `src/lib/feriados-db.ts`**

Plain `sql` queries against `feriados` (import `sql` the same way every other `*-db.ts` file in the project does — `import sql from "./db"`). `getCalendario(tribunal?)`: `SELECT data::text, nome FROM feriados WHERE ativo AND (tribunal IS NULL OR tribunal = ${tribunal} OR ${tribunal} IS NULL)` — when no `tribunal` given, return every active row regardless of `tribunal` column (global + local feriados apply to everyone by default, since no profile is active yet per Checkpoint B). No caching — reads must be live per Review Focus. `listarFeriados`/`criarFeriadoLocal`/`removerFeriado`: straightforward CRUD, `criarFeriadoLocal` always inserts `origem='manual'` regardless of input (origem is never settable by the caller).

- [ ] **Step 7: Run tests, confirm they pass**

Run: `npx vitest run src/lib/feriados-db.test.ts`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add src/lib/migrations-lideradv.ts src/lib/feriados-db.ts src/lib/feriados-db.test.ts docs/superpowers/specs/2026-11-23-calculadora-prazo-fatal-design.md
git commit -m "feat: tabela feriados, seed nacional e feriados-db.ts"
```

---

### Task 3: Tela de Configurações — feriados locais

**Files:**

- Create: `src/lib/feriados-actions.ts`
- Create: `src/components/dashboard/configuracoes/feriados-tab.tsx`
- Modify: `src/components/dashboard/configuracoes/config-tabs.tsx` (add `"feriados"` to the `Tab` union and `TABS` array)
- Modify: `src/app/dashboard/configuracoes/page.tsx` (fetch `listarFeriados()`, pass to `ConfigTabs`)
- Test: `src/lib/feriados-actions.test.ts`

**Interfaces:**

- Consumes: `listarFeriados`, `criarFeriadoLocal`, `removerFeriado` from Task 2's `feriados-db.ts`.
- Produces: `criarFeriadoLocalAction(prev, formData): Promise<{ error?: string } | null>`, `removerFeriadoAction(id: string): Promise<{ error?: string } | null>` — server actions, same `useActionState` shape every other action in this codebase uses (see `createControleAction` in `controles-actions.ts` for the pattern).

- [ ] **Step 1: Write failing test for the actions' permission guard**

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./session", () => ({ getSession: vi.fn() }));
vi.mock("./feriados-db", () => ({
  criarFeriadoLocal: vi.fn(),
  removerFeriado: vi.fn(),
}));

import { getSession } from "./session";
import { criarFeriadoLocalAction } from "./feriados-actions";

describe("feriados-actions", () => {
  beforeEach(() => vi.mocked(getSession).mockReset());

  it("recusa sem permissão configuracoes/editar", async () => {
    vi.mocked(getSession).mockResolvedValue({
      id: "u1",
      permissoes: {},
    } as any);
    const fd = new FormData();
    fd.set("data", "2027-06-24");
    fd.set("nome", "Teste");
    fd.set("abrangencia", "municipal");
    const r = await criarFeriadoLocalAction(null, fd);
    expect(r?.error).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run test, confirm it fails**

Run: `npx vitest run src/lib/feriados-actions.test.ts`
Expected: FAIL — module doesn't exist.

- [ ] **Step 3: Implement `src/lib/feriados-actions.ts`**

Follow `controles-actions.ts`'s `createControleAction` pattern exactly: `getSession()`, `hasPermission(session, "configuracoes", "editar")` guard returning `{ error: "Sem permissão." }`, read `FormData` fields (`data`, `nome`, `abrangencia`, `uf`, `municipio`, `tribunal` all optional-except-first-three), call `criarFeriadoLocal`/`removerFeriado` from Task 2, `revalidatePath("/dashboard/configuracoes")` on success, return `null` on success (matching the existing action's success-is-falsy-error convention) or `{ error: string }` on failure.

- [ ] **Step 4: Run test, confirm it passes**

Run: `npx vitest run src/lib/feriados-actions.test.ts`
Expected: PASS

- [ ] **Step 5: Add the "Feriados" tab to `ConfigTabs`**

In `config-tabs.tsx`: widen `type Tab` to include `"feriados"`, add a `TABS` entry (reuse the existing `CalendarIcon` already imported elsewhere in `@/components/icons`), accept a new `feriados: Feriado[]` prop, render `<FeriadosTab feriados={feriados} />` when active — same conditional-render pattern the file already uses for its other three tabs.

- [ ] **Step 6: Build `FeriadosTab`**

`src/components/dashboard/configuracoes/feriados-tab.tsx`: a list of existing feriados (date, nome, abrangência badge, a "Remover" button calling `removerFeriadoAction` — only for `origem='manual'` rows; `origem='seed'` rows show no remove button, since those come from the national seed, not from this screen) plus a small form (`useActionState` + `criarFeriadoLocalAction`) with fields data/nome/abrangencia(select: estadual/municipal — never "nacional" or "federal" from this screen, those are seed/future-profile territory)/uf/municipio. Follow this directory's existing visual patterns (`rounded-xl border border-border bg-white p-5`, `inputCls`/`labelCls`/`selectCls` conventions visible in `controle-form.tsx`).

- [ ] **Step 7: Wire `page.tsx`**

In `src/app/dashboard/configuracoes/page.tsx`: add `listarFeriados()` to the `Promise.all`, pass `feriados` to `<ConfigTabs>`.

- [ ] **Step 8: Manual check — run dev server, open Configurações, add and remove a local feriado**

Run: `npm run build && npm run start` (per project convention, UI changes are verified against a production build, not `next dev`), navigate to `/dashboard/configuracoes`, click the new "Feriados" tab, add one municipal holiday, confirm it appears, remove it, confirm it disappears.
Expected: both actions work with no console error.

- [ ] **Step 9: Commit**

```bash
git add src/lib/feriados-actions.ts src/lib/feriados-actions.test.ts src/components/dashboard/configuracoes/feriados-tab.tsx src/components/dashboard/configuracoes/config-tabs.tsx src/app/dashboard/configuracoes/page.tsx
git commit -m "feat: tela de Configuracoes para feriados locais por escritorio"
```

---

### Task 4: Integração com `controles` — painel "Calcular prazo" e ferramenta da Íris

**Files:**

- Modify: `src/components/dashboard/controles/controle-form.tsx` (add the "Calcular prazo" button + panel near the existing "Prazo Interno" field, lines ~525-554)
- Create: `src/components/dashboard/controles/calcular-prazo-panel.tsx`
- Create: `src/app/api/prazos/calcular/route.ts` (server endpoint the client panel calls, since `calcularPrazo` needs the conta's live `calendario` from the DB — the panel itself is a client component and can't call `feriados-db.ts` directly)
- Modify: `src/lib/iris-tools.ts` (add `calcular_e_criar_prazo` tool + its `case` handler, following `criar_controle`'s exact shape at lines 768-842/2755+)
- Test: `src/app/api/prazos/calcular/route.test.ts`
- Test: add a case to `src/lib/iris-tools.test.ts` if that file exists, else create `src/lib/iris-tools.test.ts` with just this one new case

**Interfaces:**

- Consumes: `calcularPrazo` (Task 1), `getCalendario` (Task 2).
- Produces: `POST /api/prazos/calcular` accepting `{ inicio, dias, modo, suspenderRecesso?, diasDesconsiderados?, tribunal? }` returning `ResultadoPrazo` (Task 1's type) — this is what later UI (the panel, "Ver contagem") calls. **Not** reused by Task 5 (different return shape — see Task 5's Interfaces note).

- [ ] **Step 1: Write failing test for the API route**

```ts
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/session", () => ({
  getSession: vi.fn().mockResolvedValue({ id: "u1" }),
}));
vi.mock("@/lib/feriados-db", () => ({
  getCalendario: vi.fn().mockResolvedValue([]),
}));

import { POST } from "./route";

describe("POST /api/prazos/calcular", () => {
  it("calcula e devolve dataFatal", async () => {
    const req = new Request("http://x/api/prazos/calcular", {
      method: "POST",
      body: JSON.stringify({
        inicio: "2027-03-01",
        dias: 5,
        modo: "uteis",
        suspenderRecesso: false,
      }),
    });
    const res = await POST(req);
    const json = await res.json();
    expect(json.dataFatal).toBe("2027-03-08");
  });

  it("recusa sem sessão", async () => {
    const { getSession } = await import("@/lib/session");
    vi.mocked(getSession).mockResolvedValueOnce(null as any);
    const req = new Request("http://x/api/prazos/calcular", {
      method: "POST",
      body: JSON.stringify({ inicio: "2027-03-01", dias: 5, modo: "uteis" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 2: Run test, confirm it fails**

Run: `npx vitest run src/app/api/prazos/calcular/route.test.ts`
Expected: FAIL — route doesn't exist.

- [ ] **Step 3: Implement `src/app/api/prazos/calcular/route.ts`**

`export async function POST(req: Request)`: `getSession()` guard (401 if null — no `hasPermission` check needed here, this endpoint only computes a date, it writes nothing), parse JSON body, call `getCalendario(body.tribunal)`, call `calcularPrazo({...body, calendario})`, `Response.json(resultado)`. Validate `inicio` matches `/^\d{4}-\d{2}-\d{2}$/` and `dias` is a non-negative integer before calling the engine; return 400 on invalid input.

- [ ] **Step 4: Run test, confirm it passes**

Run: `npx vitest run src/app/api/prazos/calcular/route.test.ts`
Expected: PASS

- [ ] **Step 5: Build `CalcularPrazoPanel`**

`src/components/dashboard/controles/calcular-prazo-panel.tsx` (client component): fields for início/dias/modo/suspenderRecesso (checkbox, default checked), a "Calcular" button that `fetch`es `/api/prazos/calcular`, shows `dataFatal`/`avisos`/`motivoProrrogacao` on return, and a "Ver contagem" expandable section rendering each entry of `dias: DiaCalculado[]` as a small calendar-day chip (colored by `tipo`) with a click handler that toggles that date in/out of a local `diasDesconsiderados` array and re-calls the API live. Exposes an `onAplicar(dataFatal: string) => void` prop so the parent form can write the result into its `prazoInterno` state.

- [ ] **Step 6: Wire the panel into `ControleForm`**

In `controle-form.tsx`, inside the existing "Prazo Interno" block (~525-554), when `tipo === "prazos"`, render a new button "Calcular prazo fatal" next to the existing "+2 dias" button that opens `<CalcularPrazoPanel onAplicar={setPrazoInterno} />` (reuse the `setPrazoInterno` setter already defined at line 256 — no new state needed).

- [ ] **Step 7: Manual check**

Run: `npm run build && npm run start`, open `/dashboard/controles/novo?tipo=prazos`, click "Calcular prazo fatal", enter início + dias, confirm `dataFatal` appears and "Aplicar" fills Prazo Interno.
Expected: works with no console error; "Ver contagem" toggling a day changes the computed date live.

- [ ] **Step 8: Write failing test for the Íris tool handler**

Add to `src/lib/iris-tools.test.ts` (create if it doesn't exist yet — check first). Mock `@/lib/db`, `./feriados-db`, and the client-lookup helper the same way Task 3's test file mocks `feriados-db`:

```ts
it("calcular_e_criar_prazo chama o motor e cria um controle tipo=prazos", async () => {
  // mock buscarClientesPorNome to return one match, mock getCalendario to return [],
  // mock sql insert to return a fake controle row; assert the returned dataFatal
  // matches calcularPrazo's own output for the same input (never a hand-rolled date).
});

it("calcular_e_criar_prazo com conta sem nenhum feriado cadastrado ainda calcula e avisa, nunca trava", async () => {
  // mock getCalendario to resolve []  (conta nova, migration da Task 2 ainda não rodou
  // nela), mock buscarClientesPorNome/sql insert como no teste acima.
  // Assert: a chamada não lança erro, o JSON devolvido tem ok:true, e
  // avisos (vindo do calcularPrazo repassado) é um array (pode estar vazio,
  // mas precisa existir — nunca undefined/crash por calendario vazio).
});
```

- [ ] **Step 9: Run test, confirm it fails**

Run: `npx vitest run src/lib/iris-tools.test.ts`
Expected: FAIL — `calcular_e_criar_prazo` case doesn't exist.

- [ ] **Step 10: Add the `calcular_e_criar_prazo` tool definition and handler**

Tool definition: same shape as `criar_controle` (lines 768-842) but replacing `data_evento`/`prazo_interno` with `inicio` (required, YYYY-MM-DD), `dias` (required, integer), `modo` (required, "uteis"|"corridos") — every other field (`cliente_busca`, `processo_busca`, `descricao`, `prioridade`, `fatal`, `observacoes`, `tipo_demanda`) identical to `criar_controle`, since this tool always creates a `tipo='prazos'` controle, plus `suspender_recesso` (optional string "true"/"false", default "true"). Handler (new `case` alongside `case "criar_controle"` at line 2755): same permission check and client/processo resolution as `criar_controle`'s existing code, then call `getCalendario()` + `calcularPrazo({inicio, dias, modo, suspenderRecesso, calendario})` from Task 1/2, and build the `controle` insert using `inicio` as `data_evento` and the resulting `dataFatal` as `prazo_interno` (consistent with "data do evento" vs "prazo-limite interno" already meaning different things in every other `criar_controle` type) — **this tool must never accept a literal date from the model as `prazo_interno`; it only ever accepts `inicio`+`dias`+`modo` and always derives the date by calling `calcularPrazo`.** Return the same JSON shape `criar_controle`'s handler returns (`ok`, created id, etc.) plus the engine's `avisos` array so the model can relay warnings (e.g. the INSS/CRPS note) back to the user in its reply.

- [ ] **Step 11: Run test, confirm it passes**

Run: `npx vitest run src/lib/iris-tools.test.ts`
Expected: PASS

- [ ] **Step 12: Update the Íris `SYSTEM_PROMPT`**

Per the project's standing rule (any new Íris-visible feature must update `SYSTEM_PROMPT` in `src/app/api/assistant/chat/route.ts` alongside the feature): add one line describing `calcular_e_criar_prazo` and the hard rule that it must never invent a date — it always calls the engine.

- [ ] **Step 13: Commit**

```bash
git add src/components/dashboard/controles/controle-form.tsx src/components/dashboard/controles/calcular-prazo-panel.tsx src/app/api/prazos/calcular/route.ts src/app/api/prazos/calcular/route.test.ts src/lib/iris-tools.ts src/lib/iris-tools.test.ts src/app/api/assistant/chat/route.ts
git commit -m "feat: painel Calcular prazo em Controles e ferramenta calcular_e_criar_prazo na Iris"
```

---

### Task 5: Publicação → prazo — troca de motor (Checkpoint C) e remoção do motor antigo

**Files:**

- Modify: `src/app/dashboard/publicacoes/[id]/page.tsx` (replace `calcularPrazos` call at line 76)
- Modify: `src/components/dashboard/publicacoes/publicacoes-content.tsx` (replace `calcularPrazos` call at line 52)
- Delete: `src/lib/publicacoes-datas.ts` (after both call sites above no longer import it — confirm with a repo-wide grep before deleting)
- Modify/Delete: `src/lib/publicacoes-datas.test.ts` if it exists (check first; port any still-relevant assertions into Task 1's test file instead, since the behavior they tested now lives in `calcularPrazo`)

**Interfaces:**

- Consumes: `calcularPrazo` (Task 1), `getCalendario` (Task 2). `page.tsx` is a server component and can call `getCalendario` directly; `publicacoes-content.tsx` is a client component (`"use client"`) and cannot. **Preflight ruling:** do not reuse Task 4's `/api/prazos/calcular` route here — it returns a single-call `ResultadoPrazo`, not the three-call `PrazosLei` shape `calcularPrazosPublicacao` composes, so it is not a drop-in fit. Instead, the calendar must be fetched once by `publicacoes-content.tsx`'s server-component parent (via `getCalendario()`) and passed down as a `calendario: {data:string;nome:string}[]` prop, threaded through to every call site that currently calls `calcularPrazos` client-side (e.g. `calcDiasRestantes` at line 47-59). Find that parent page before starting (it is not `publicacoes/[id]/page.tsx` — that page renders the detail view, not the list `PublicacoesContent` backs).

- [ ] **Step 1: Checkpoint C — get Orlando's sign-off before this swap ships**

Confirm with Orlando, quoting the spec's "Publicação → prazo" section verbatim, that disponibilização→publicação→início (each step +1 dia útil) is the correct rule, and that he understands this swap changes the date already feeding the live "Criar prazo" button on every publication detail page (not a new feature being turned on — a live one changing its date source). Record the confirmation before continuing to Step 2.

- [ ] **Step 2: Write a failing test pinning the new call site's output to `calcularPrazo`, not a reimplementation**

In a new test file `src/lib/publicacoes-prazos.test.ts` for a new helper extracted from the three-step disponibilização→publicação→início computation (`calcularPrazosPublicacao(disponibilizacao: string, prazoDias: number | null, calendario: {data:string;nome:string}[]): PrazosLei | null` in a new `src/lib/publicacoes-prazos.ts`), assert that `inicio_prazo` and `prazo_final` match what two chained `calcularPrazo({dias:1, modo:"uteis"})` calls would produce for the same input — i.e. the test proves the helper delegates to Task 1's engine rather than recomputing the rule by hand.

- [ ] **Step 3: Run test, confirm it fails**

Run: `npx vitest run src/lib/publicacoes-prazos.test.ts`
Expected: FAIL — helper doesn't exist yet.

- [ ] **Step 4: Implement `src/lib/publicacoes-prazos.ts`**

`calcularPrazosPublicacao(disponibilizacaoStr: string /* dd/mm/yyyy, matching the existing call sites' format */, prazoDias: number | null, calendario: {data:string;nome:string}[]): PrazosLei | null` (keep the existing `PrazosLei` shape — `disponibilizacao`/`publicacao`/`inicio_prazo`/`prazo_final`, all `dd/mm/yyyy` strings — so the two call sites need no further changes beyond the import and the new `calendario` argument): convert the input to `yyyy-mm-dd`, call `calcularPrazo({inicio, dias:1, modo:"uteis", suspenderRecesso:true, calendario})` to get `publicacao`, call it again from `publicacao` to get `inicio_prazo`, call it a third time from `inicio_prazo` with `dias: prazoDias` (when not null) to get `prazo_final`, convert all results back to `dd/mm/yyyy` for the return value. Port `parseDataBR`/`formatDataBR` from `publicacoes-datas.ts` into this new file (they have no dependency on the old calendar logic and are still needed for the `dd/mm/yyyy` boundary).

- [ ] **Step 5: Run test, confirm it passes**

Run: `npx vitest run src/lib/publicacoes-prazos.test.ts`
Expected: PASS

- [ ] **Step 6: Update the two call sites**

`page.tsx:76`: replace `import { calcularPrazos } from "@/lib/publicacoes-datas"` with `import { calcularPrazosPublicacao } from "@/lib/publicacoes-prazos"` and `import { getCalendario } from "@/lib/feriados-db"`; call `const calendario = await getCalendario(); const prazos = calcularPrazosPublicacao(pub.disponibilizacao, pub.resumo_ia?.prazo_dias ?? null, calendario);`. `publicacoes-content.tsx`: same import swap; per the Interfaces note above, find its server-component parent, have that parent call `getCalendario()` once and pass `calendario` down as a prop, thread it into every local call site that currently calls `calcularPrazos`.

- [ ] **Step 7: Delete `src/lib/publicacoes-datas.ts` and its test file**

Grep the repo for any remaining import of `publicacoes-datas` first; if none remain, delete both files.

- [ ] **Step 8: Run full suite and typecheck**

Run (uppercase `D:\` path): `npx vitest run` then `npx tsc --noEmit`
Expected: all tests pass, no type errors.

- [ ] **Step 9: Manual check**

Run: `npm run build && npm run start`, open an existing publicação with a `prazo_dias` set, confirm the timeline (Disponibilização/Publicação/Início/Prazo Final) still renders sensible dates and the "Criar prazo" button still works end-to-end.

- [ ] **Step 10: Commit**

```bash
git add src/lib/publicacoes-prazos.ts src/lib/publicacoes-prazos.test.ts src/app/dashboard/publicacoes/[id]/page.tsx src/components/dashboard/publicacoes/publicacoes-content.tsx
git rm src/lib/publicacoes-datas.ts
git commit -m "feat: publicacoes passam a usar o motor novo de prazo (recesso + calendario por conta)"
```

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-11-23-calculadora-prazo-fatal.md`. Corrected one factual error the original design doc had — the "Publicação → prazo" section and its checkpoint now reflect that automatic `controle` creation from a publicação is already live in production (`CriarPrazoResumoButton`/`criarControleComResponsavelDoProcessoAction`); the real remaining work there is swapping the date engine feeding it, not building persistence from scratch.

Execution approach: **Subagent-driven** (user-selected) — a fresh subagent implements each task and a fresh reviewer checks it before the next one starts, then a whole-branch review at the end, on the most capable model.
