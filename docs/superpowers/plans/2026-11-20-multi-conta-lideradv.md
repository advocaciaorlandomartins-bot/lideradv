# Multi-conta (banco por escritório) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the LiderAdv a way to serve more than one law firm, each firm's data living in its own Postgres database, with zero regression for Orlando's own existing account.

**Architecture:** A new, tiny, separate "control-plane" database holds one row per firm (`contas`: slug, encrypted connection string, flags). The app's existing `sql` import (used in 162 files) becomes a function that resolves which firm's database to use on every call — from the signed session cookie or the integration bearer token, both read via Next.js's own request-scoped `cookies()`/`headers()` (reliable across the whole request/render tree) — instead of from a module-level constant. A second, narrow mechanism (`comConta`, built on Node's `AsyncLocalStorage`, scoped to a single function call we control end-to-end) handles the cases that have no cookie/token to read: login itself, integration-token issuance, cron jobs, webhooks, and provisioning. Orlando's current production database becomes the first row in `contas` (flagged as the controlling account) — unmoved, unmigrated.

**Tech Stack:** Next.js (App Router, Server Actions), `@neondatabase/serverless`, Node `crypto` (AES-256-GCM, HMAC), Neon branching REST API, Vitest (new — this repo has no test runner today).

**Spec:** `docs/superpowers/specs/2026-11-20-lideradv-multitenant-design.md`

## Global Constraints

- Approach is C (physical database-per-firm via Neon branches) — never add a `conta_id` column/filter approach (A/B) anywhere.
- The control-plane database (`contas` table) lives in its own separate database — never inside Orlando's database or any rented firm's database.
- Login resolves the firm by a slug in the URL (`/login/<slug>`); no slug (`/login`) always resolves to the controlling account (`e_conta_controladora = true`) — Orlando's existing bookmark/habit must keep working unchanged.
- None of the 162 existing files that `import sql from "@/lib/db"` (or relative equivalents) get edited individually for this project.
- Scheduled cron routes (`lembretes`, `prazos`, `legislacao-sync`, `publicacoes`, `prevbot-retries`, `alertas-colaborador`, `orquestrador`, `limpeza`, `atualizacoes-legais`) run their existing logic once per active conta (same "loop over all contas" pattern as `/api/db/migrate`).
- Webhook receivers (`TramitaSign` contratos/publicações, inbound email) stay pinned to the controlling account only — explicitly out of scope, not silently broken.
- "Entrar como" always authenticates as a synthetic per-conta support user (`usuarios.e_suporte = true`), never as a real staff member's login.
- A new conta's Neon branch is always created from a clean template branch — never from Orlando's live production branch (no real client data ever reaches a new conta).
- `database_url_enc` is AES-256-GCM-encrypted with a key from `CONTAS_ENCRYPTION_KEY` (new env var) — never logged, never returned by any API response.
- No self-service signup, no automated billing, no change to `permissoes.ts` category/permission defaults — out of scope.

## Review Focus

- `sql` is called with no session cookie, no bearer token, and no `comConta` override active (a route that forgot auth, or a stray script) — must throw a clear error immediately, never silently fall back to any default/global connection.
- A conta with `ativo = false` must be refused both at login-by-slug time and on every subsequent `sql` resolution during that session — not just checked once at login (this exact class of gap was already found and fixed once in the PrevBot sibling project).
- Two requests for two different contas in flight at the same time, in the same server process (serverless instance reuse) — each must resolve strictly to its own conta's client, never the other's, even under concurrency.
- Login with a slug that doesn't exist, and login with the bare `/login` path when a slug-only (non-controlling) conta is what the person meant — must each fail clearly; the bare path must never silently fall back to the wrong conta, only ever to the controlling one.
- A conta whose Neon branch was created but whose migration run failed partway through must never end up `ativo = true` and visible to login — a half-migrated conta must not be reachable by a real new client.

---

## Phase 1 — Control-plane foundation

### Task 1: Connection-string encryption

**Files:**

- Create: `src/lib/contas-crypto.ts`
- Test: `src/lib/contas-crypto.test.ts`
- Modify: `package.json` (add `vitest` as a dev dependency; add `"test": "vitest run"` script)
- Create: `vitest.config.ts` (Node environment, no plugins needed for this task)

**Interfaces:**

- Produces: `cifrar(textoPlano: string): string`, `decifrar(textoCifrado: string): string` — both read the key from `process.env.CONTAS_ENCRYPTION_KEY` (32 raw bytes, base64-encoded in the env var) on each call, throw if the env var is missing or the wrong length.
- Produces: `hashApiKey(chave: string): string` — `crypto.createHash('sha256').update(chave).digest('hex')`. Used both when a new conta's PrevBot integration key is generated (Task 11, stores the hash) and when a key arrives on `/api/integracoes/auth/token` (Task 6, hashes the incoming key the same way before looking it up) — same function in both places so the two can never drift apart.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect, beforeEach } from "vitest";
import { cifrar, decifrar, hashApiKey } from "./contas-crypto";

describe("contas-crypto", () => {
  beforeEach(() => {
    process.env.CONTAS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  });

  it("decifra exatamente o texto original", () => {
    const original = "postgresql://user:pass@host/db?sslmode=require";
    expect(decifrar(cifrar(original))).toBe(original);
  });

  it("duas cifragens do mesmo texto produzem saídas diferentes (IV aleatório)", () => {
    const original = "postgresql://a";
    expect(cifrar(original)).not.toBe(cifrar(original));
  });

  it("lança erro claro se CONTAS_ENCRYPTION_KEY não estiver definida", () => {
    delete process.env.CONTAS_ENCRYPTION_KEY;
    expect(() => cifrar("x")).toThrow();
  });

  it("hashApiKey é determinístico e diferencia chaves diferentes", () => {
    expect(hashApiKey("chave-a")).toBe(hashApiKey("chave-a"));
    expect(hashApiKey("chave-a")).not.toBe(hashApiKey("chave-b"));
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/contas-crypto.test.ts`
Expected: FAIL — `contas-crypto` module not found.

- [ ] **Step 3: Implement `cifrar`/`decifrar`/`hashApiKey` in `src/lib/contas-crypto.ts`**

AES-256-GCM via Node's `crypto` module (same module this codebase already uses for `session.ts`'s HMAC signing — no new dependency). Encode as `iv:authTag:ciphertext`, each part base64, joined with `:`. Random IV per call (`crypto.randomBytes(12)`). `hashApiKey` is a plain `crypto.createHash('sha256')` digest, no key/salt (it's hashing a high-entropy generated key, not a human password).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/contas-crypto.test.ts`
Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add package.json vitest.config.ts src/lib/contas-crypto.ts src/lib/contas-crypto.test.ts
git commit -m "feat: cifra/decifra de connection string pra multi-conta"
```

---

### Task 2: Session cookie payload gains `contaId`, extracted to its own module

**Files:**

- Create: `src/lib/session-cookie.ts`
- Test: `src/lib/session-cookie.test.ts`
- Modify: `src/lib/session.ts` (use the new module instead of its own inline HMAC sign/verify; `createSession`/`getSession` pass/read `contaId`)

**Interfaces:**

- Produces: `interface SessionCookiePayload { id: string; login: string; contaId: string; exp: number }`, `signSessionCookie(payload: Omit<SessionCookiePayload, 'exp'>, maxAgeSec: number): string`, `verifySessionCookie(token: string): SessionCookiePayload | null` (checks HMAC signature with `timingSafeEqual` and `exp`, exactly the logic `session.ts` already has today — just relocated and typed to include `contaId`).
- Consumes (in `session.ts`): the above three exports, in place of the current inline `sign()`/manual base64url encode-decode.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect, beforeEach } from "vitest";
import { signSessionCookie, verifySessionCookie } from "./session-cookie";

describe("session-cookie", () => {
  beforeEach(() => {
    process.env.SESSION_SECRET = "test-secret";
  });

  it("verifica um token recém-assinado e devolve o payload com contaId", () => {
    const token = signSessionCookie(
      { id: "u1", login: "orlando", contaId: "c1" },
      3600
    );
    expect(verifySessionCookie(token)).toMatchObject({
      id: "u1",
      login: "orlando",
      contaId: "c1",
    });
  });

  it("rejeita token expirado", () => {
    const token = signSessionCookie(
      { id: "u1", login: "orlando", contaId: "c1" },
      -1
    );
    expect(verifySessionCookie(token)).toBeNull();
  });

  it("rejeita token com assinatura adulterada", () => {
    const token = signSessionCookie(
      { id: "u1", login: "orlando", contaId: "c1" },
      3600
    );
    const adulterado = token.slice(0, -2) + "zz";
    expect(verifySessionCookie(adulterado)).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/session-cookie.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `session-cookie.ts`**

Move the existing `sign()`/payload-encoding logic out of `src/lib/session.ts` verbatim (same HMAC-SHA256 + `timingSafeEqual` scheme already in production), add `contaId` to the payload type.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/session-cookie.test.ts`
Expected: PASS (3 tests)

- [ ] **Step 5: Update `src/lib/session.ts` to use the new module**

`createSession(user: SessionUser & { contaId: string })` calls `signSessionCookie`. `getSession()`'s signature-verification block is replaced by a call to `verifySessionCookie`; everything after (the DB lookup, `resolvePermissoes`, etc.) is unchanged. `SessionUser` gains `contaId: string`.

- [ ] **Step 6: Commit**

```bash
git add src/lib/session-cookie.ts src/lib/session-cookie.test.ts src/lib/session.ts
git commit -m "feat: cookie de sessão passa a carregar contaId"
```

---

### Task 3: Control-plane database and `contas-db.ts`

**Files:**

- Create: `migrations-controle/001_contas.sql` (DDL only — this database is never touched by the app's own `/api/db/migrate`, so it gets its own one-time, manually-applied script, documented here rather than auto-run)
- Create: `src/lib/contas-db.ts`
- Test: manual (documented below) — this needs a real Postgres; no test-database harness exists in this repo today, and building one is out of scope.

**Interfaces:**

- Produces:

  ```ts
  interface Conta {
    id: string;
    slug: string;
    nome: string;
    databaseUrlEnc: string;
    ativo: boolean;
    eContaControladora: boolean;
    prevbotApiKeyHash: string | null;
    createdAt: string;
  }
  function buscarContaPorId(id: string): Promise<Conta | null>;
  function buscarContaPorSlug(slug: string): Promise<Conta | null>;
  function buscarContaControladora(): Promise<Conta | null>;
  function buscarContaPorApiKeyHash(hash: string): Promise<Conta | null>;
  function listarContasAtivas(): Promise<Conta[]>;
  function criarConta(dados: {
    slug: string;
    nome: string;
    databaseUrl: string;
    prevbotApiKeyHash?: string;
  }): Promise<Conta>;
  function atualizarConta(
    id: string,
    campos: Partial<Pick<Conta, "nome" | "ativo" | "prevbotApiKeyHash">>
  ): Promise<Conta>;
  ```

  `criarConta` calls `cifrar()` (Task 1) on `databaseUrl` before the `INSERT`; every reader exposes `databaseUrlEnc` still encrypted — decryption happens only in `db.ts` (Task 4), never here.

- [ ] **Step 1: Write `migrations-controle/001_contas.sql`**

```sql
CREATE TABLE contas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  nome TEXT NOT NULL,
  database_url_enc TEXT NOT NULL,
  ativo BOOLEAN NOT NULL DEFAULT true,
  e_conta_controladora BOOLEAN NOT NULL DEFAULT false,
  prevbot_api_key_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX contas_controladora_unica ON contas (e_conta_controladora) WHERE e_conta_controladora;
```

(The partial unique index guarantees at most one controlling account can ever exist — guards Global Constraint 3 at the schema level, not just in app code.)

- [ ] **Step 2: Provision the control-plane database by hand**

Create a new, separate Neon project (or a minimal Postgres instance) for this. Run `migrations-controle/001_contas.sql` against it via the Neon SQL editor or `psql`. Add `CONTROLE_DATABASE_URL` to `.env.local` and to Vercel env vars (production + preview). Document the exact Neon project name/id in this plan file's own notes once created (fill in below once done):

> Control-plane Neon project: `___________` (fill in when provisioned)

- [ ] **Step 3: Implement `src/lib/contas-db.ts`**

Own module-level `neon(process.env.CONTROLE_DATABASE_URL!)` client (this is the one place in the whole system that is intentionally a single global connection — it only ever touches the `contas` table, never firm data). Straightforward `SELECT`/`INSERT`/`UPDATE` per function above; `buscarContaPorApiKeyHash` does `WHERE prevbot_api_key_hash = $1 AND ativo`. The table columns are `snake_case` (`database_url_enc`, `e_conta_controladora`, `prevbot_api_key_hash`, `created_at`) but the `Conta` interface above is `camelCase` — every reader function must alias columns in the `SELECT` (e.g. `database_url_enc AS "databaseUrlEnc"`) or map the row object before returning, so every caller in every later task can rely on the camelCase field names exactly as declared here.

- [ ] **Step 4: Manually verify against the real control-plane database**

Insert a throwaway row directly via SQL, call `buscarContaPorSlug` with a one-off script (`npx tsx` — same pattern already used elsewhere in this project for ad-hoc DB checks), confirm the row comes back with `databaseUrlEnc` still encrypted (compare against the raw column value — they must match, proving no accidental decryption happened here). Delete the throwaway row.

- [ ] **Step 5: Commit**

```bash
git add migrations-controle/001_contas.sql src/lib/contas-db.ts docs/superpowers/plans/2026-11-20-multi-conta-lideradv.md
git commit -m "feat: banco de controle e CRUD de contas"
```

---

### Task 4: `db.ts` becomes a per-conta resolver; `comConta()` for the no-cookie cases

**Files:**

- Modify: `src/lib/db.ts` (full rewrite)
- Test: `src/lib/db.test.ts`

**Interfaces:**

- Consumes: `buscarContaPorId` (Task 3), `decifrar` (Task 1), `verifySessionCookie` (Task 2).
- Produces:
  ```ts
  function comConta<T>(contaId: string, fn: () => Promise<T>): Promise<T>; // throws if the conta doesn't exist or `!ativo` — checked BEFORE entering the override, never trusts the caller to have checked already
  function contaIdAtual(): Promise<string>; // throws under the same conditions `sql` does
  export default sql; // callable as a tagged template, plus sql.query(text, params)
  ```
- Resolution order on every `sql` call, and on `contaIdAtual()`: (1) an active `comConta` override (via `AsyncLocalStorage`) if present; (2) else the session cookie (via `cookies()` from `next/headers` + `verifySessionCookie`), looking up that `contaId` via `buscarContaPorId` and refusing if `!conta.ativo`; (3) else the integration bearer token (via `headers()` + the integration JWT verify from Task 6), same `ativo` check; (4) else throw `Error("[db] Nenhuma conta resolvida para esta requisição.")`. `comConta` itself calls `buscarContaPorId` and refuses `!ativo` before calling `AsyncLocalStorage.run` — so every caller (Task 5 login, Task 6 token issuance, Task 7 cron loop, Task 8 webhooks) gets the `ativo` guard for free, even where the caller also happens to check it earlier for its own error-messaging purposes.
- A per-process `Map<contaId, NeonQueryFunction>` caches the constructed Neon client per conta (decryption + `neon()` construction happens once per conta per server instance, not per call).

- [ ] **Step 1: Write the failing tests**

Mock `next/headers`'s `cookies`/`headers`, and mock `./contas-db`'s `buscarContaPorId`, to test resolution order without a real database or real Next.js request:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));
vi.mock("./contas-db");
vi.mock("./session-cookie");

import { cookies, headers } from "next/headers";
import { buscarContaPorId } from "./contas-db";
import { verifySessionCookie } from "./session-cookie";

describe("db — resolução de conta", () => {
  beforeEach(() => vi.resetAllMocks());

  it("usa o override de comConta quando presente, ignorando cookie", async () => {
    const { comConta, contaIdAtual } = await import("./db");
    vi.mocked(buscarContaPorId).mockResolvedValue({
      id: "conta-override",
      ativo: true,
    } as any);
    await comConta("conta-override", async () => {
      expect(await contaIdAtual()).toBe("conta-override");
    });
  });

  it("resolve pelo cookie de sessão quando não há override", async () => {
    const { contaIdAtual } = await import("./db");
    vi.mocked(cookies).mockResolvedValue({
      get: () => ({ value: "token-valido" }),
    } as any);
    vi.mocked(headers).mockResolvedValue({ get: () => null } as any);
    vi.mocked(verifySessionCookie).mockReturnValue({
      id: "u1",
      login: "x",
      contaId: "conta-cookie",
      exp: 9e9,
    });
    vi.mocked(buscarContaPorId).mockResolvedValue({
      id: "conta-cookie",
      ativo: true,
    } as any);
    expect(await contaIdAtual()).toBe("conta-cookie");
  });

  it("lança erro claro sem override, sem cookie válido e sem bearer token", async () => {
    const { contaIdAtual } = await import("./db");
    vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as any);
    vi.mocked(headers).mockResolvedValue({ get: () => null } as any);
    await expect(contaIdAtual()).rejects.toThrow();
  });

  it("recusa conta com ativo=false mesmo com cookie válido", async () => {
    const { contaIdAtual } = await import("./db");
    vi.mocked(cookies).mockResolvedValue({
      get: () => ({ value: "token-valido" }),
    } as any);
    vi.mocked(headers).mockResolvedValue({ get: () => null } as any);
    vi.mocked(verifySessionCookie).mockReturnValue({
      id: "u1",
      login: "x",
      contaId: "conta-inativa",
      exp: 9e9,
    });
    vi.mocked(buscarContaPorId).mockResolvedValue({
      id: "conta-inativa",
      ativo: false,
    } as any);
    await expect(contaIdAtual()).rejects.toThrow();
  });

  it("comConta recusa conta inativa mesmo quando o chamador não checou antes", async () => {
    const { comConta } = await import("./db");
    vi.mocked(buscarContaPorId).mockResolvedValue({
      id: "conta-x",
      ativo: false,
    } as any);
    await expect(
      comConta("conta-x", async () => "nunca deveria rodar")
    ).rejects.toThrow();
  });

  it("duas chamadas comConta concorrentes nunca se misturam", async () => {
    const { comConta, contaIdAtual } = await import("./db");
    vi.mocked(buscarContaPorId).mockImplementation(
      async (id: string) => ({ id, ativo: true }) as any
    );
    const [a, b] = await Promise.all([
      comConta("conta-A", async () => {
        await new Promise((r) => setTimeout(r, 10));
        return contaIdAtual();
      }),
      comConta("conta-B", async () => contaIdAtual()),
    ]);
    expect(a).toBe("conta-A");
    expect(b).toBe("conta-B");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/db.test.ts`
Expected: FAIL (current `db.ts` exports a plain `sql` constant, no `comConta`/`contaIdAtual`).

- [ ] **Step 3: Implement the new `src/lib/db.ts`**

`AsyncLocalStorage<{ contaId: string }>` for the override. The Neon-client cache (`Map<string, NeonQueryFunction>`) is built lazily inside the module, keyed by `contaId`, constructed via `neon(decifrar(conta.databaseUrlEnc))` the first time a given conta is resolved. `sql` is a plain function (not `async function`, so it stays synchronously callable as a tagged template) that returns `resolverContaAtual().then(({ cliente }) => cliente(...args))`; attach `sql.query = (...args) => resolverContaAtual().then(({ cliente }) => (cliente as any).query(...args))` (the one non-tagged-template usage found in `biblioteca-juridica-db.ts`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/db.test.ts`
Expected: PASS (6 tests)

- [ ] **Step 5: Commit**

```bash
git add src/lib/db.ts src/lib/db.test.ts
git commit -m "feat: sql resolve a conta certa por request (comConta + cookie/token)"
```

- [ ] **Step 6 (added during task review — real gap, not anticipated in the design doc): fix `unstable_cache` call sites.**

Review found 4 functions wrapping `sql` in Next's `unstable_cache` — `src/lib/escritorio-db.ts` (`getEscritorioConfig`), `src/lib/dashboard-db.ts` (two functions), `src/lib/gerenciador-db.ts` (one function). `unstable_cache`'s execution context forbids calling `cookies()` (Next.js throws), so the cookie-path branch of `sql`'s resolver breaks these on every call — and if any of them ever runs under a `comConta` override instead (a cron iteration, say), the override path has no such restriction, so it succeeds and writes conta A's rows into a cache entry keyed with no `contaId` at all — a real cross-conta leak the next request for conta B would silently read back.

Fix, for each of the 4: resolve `const contaId = await contaIdAtual()` OUTSIDE the `unstable_cache`-wrapped function (in the exported wrapper that calls it), pass `contaId` as an argument to the inner cached function (Next.js folds call arguments into the cache key automatically — this alone fixes the leak), and wrap the inner function's own body in `comConta(contaId, async () => { ...existing sql calls... })` (this alone fixes the cookies()-inside-unstable_cache breakage). Also make each `tags` array per-conta (e.g. `[\`escritorio-config:${contaId}\`]`instead of the current static`["escritorio-config"]`), and update every `revalidateTag(...)`call site that invalidates these tags today (at minimum`escritorio-actions.ts`and the Íris "atualizar_escritorio" tool in`iris-tools.ts`for`escritorio-config`; find the equivalent write-sites for the `dashboard-db.ts`/`gerenciador-db.ts` tags the same way) so invalidation still fires correctly per-conta instead of either missing the real tag or over-invalidating every firm's cache at once.

- [ ] **Step 7 (added during task review): audit every `after()` call site for the same `cookies()`-unavailability problem.**

`src/lib/session.ts`'s `getSession()` calls `sql` inside `after()` during a Server Component render — confirmed broken the same way (`cookies()` throws inside `after()` during rendering, specifically; it's allowed inside `after()` from a Server Action). Fix it the same pattern as Step 6: capture `const contaId = await contaIdAtual()` before calling `after()`, wrap the callback body in `comConta(contaId, ...)`. There are 7 more files calling `sql` inside `after()` (`processo-full-actions`, `publicacoes-actions`, `iris-engine`, `controles-actions`, `contrato-parceria-actions`, `assinaturas-actions`, `cerebroJuridico`) — for each, determine whether that particular `after()` call happens during a Server Action (safe, `cookies()` works) or during rendering (unsafe, needs the same fix as session.ts). Fix whichever are unsafe; list the safe ones with why in the task report so the controller can ledger them instead of re-auditing later.

- [ ] **Step 8 (added during task review): add the tests the first pass skipped.**

None of the original 6 tests ever called `sql`/`sql.query` itself, so the client cache and the "conta A's query reaches conta A's client, never conta B's" guarantee were unexercised — the part of this file that matters most. Add: a test (mocking `neon` and `decifrar`) proving `comConta("A", () => sql\`...\`)`and`comConta("B", () => sql\`...\`)`reach two different mocked clients, and that resolving the same conta twice reuses one cached client (constructs it once, not twice). Add a bearer-token-path test (mirroring the existing cookie-path tests, but via the`headers()` mock) — today only the cookie path and the error/`comConta`paths are tested. While touching this file, also strengthen the existing concurrency test so it can't pass under a naive save/restore-global implementation by coincidence: have both`comConta`calls suspend at the same time (both on a short timer) before either reads`contaIdAtual()` again, not just one of them.

- [ ] **Step 9: Run the full test file again, commit the fixes**

Run: `npx vitest run src/lib/db.test.ts`
Expected: PASS (now more than 6 tests)

```bash
git add src/lib/db.ts src/lib/db.test.ts src/lib/escritorio-db.ts src/lib/dashboard-db.ts src/lib/gerenciador-db.ts src/lib/session.ts
git commit -m "fix: unstable_cache e after() resolvem conta antes de chamar sql"
```

(Add any other files touched by Step 7's audit to this commit's `git add` as needed.)

---

## Phase 2 — Cutover of Orlando's own account (must stay invisible to him)

### Task 5: Register Orlando's existing database as the controlling conta; wire `getSession`/`createSession`

**Files:**

- Modify: `src/lib/auth-actions.ts` (`loginAction`: resolve conta before querying `usuarios`; `session.ts` itself needs no further change — Task 2 already made `createSession` require `contaId`)
- Manual: insert Orlando's production `DATABASE_URL` (encrypted) as the controlling conta's row

**Interfaces:**

- Consumes: `buscarContaControladora()`, `buscarContaPorSlug()` (Task 3), `comConta()` (Task 4), `criarConta()` (Task 3, used once manually via a throwaway script, not from a route, since there's no admin UI yet — Task 5 only needs the row to exist, not a way to create more rows yet).

- [ ] **Step 1: Manually create the controlling conta row**

One-off `npx tsx` script: `criarConta({ slug: 'orlando', nome: 'Orlando Martins Advocacia', databaseUrl: process.env.DATABASE_URL! })`, then a direct `UPDATE contas SET e_conta_controladora = true WHERE slug = 'orlando'` (not exposed as an app function — this flag is set at most once, by hand, for this one row). Verify `buscarContaControladora()` returns it.

- [ ] **Step 2: Wrap `loginAction` to resolve the conta first**

Before the existing `usuarios` query: read an optional `slug` parameter (passed in from the page — wired in Task 6); resolve conta via `buscarContaPorSlug(slug)` if given, else `buscarContaControladora()`. If no conta found, or `!conta.ativo`, return the existing generic "Login ou senha incorretos" error (never reveal whether a slug exists — same information-disclosure posture the login form already has for wrong passwords). Wrap the rest of the existing function body (unchanged) in `comConta(conta.id, async () => { ...existing body... })`. On success, `createSession` now receives `contaId: conta.id`.

- [ ] **Step 3: Manually verify end-to-end on Orlando's own account**

Run the app pointed at production data (or a safe staging copy) locally, log in via `/login` (no slug yet — Task 6 adds the route param, but the server action change alone must not break the existing page), confirm login still works, confirm a page that reads `sql`-backed data (e.g. client list) still shows his real data. This is the regression gate for the whole project: if this breaks, nothing downstream should proceed.

- [ ] **Step 4: Commit**

```bash
git add src/lib/auth-actions.ts
git commit -m "feat: login resolve a conta controladora antes de autenticar"
```

- [ ] **Step 5 (added during Task 5's own manual verification — real regression found, blocks this task's definition of done): fix `getEscritorioConfig()` for anonymous visitors.**

`/login` itself (and the favicon/apple-icon/manifest routes, which also call `getEscritorioConfig()` via `getBrandingSrcs`/`getIconPng` in `src/lib/branding.ts`) 500s for EVERY visitor who has no session cookie yet — because Task 4's fix made `getEscritorioConfig()` resolve `contaIdAtual()` ambiently, and an anonymous visitor has no cookie, no bearer token, no `comConta` override to resolve from. This breaks the login page for literally everyone, including Orlando, not just future locação tenants — found by actually running the app, exactly the kind of regression Step 3 exists to catch.

Fix, in `src/lib/escritorio-db.ts`: inside the public `getEscritorioConfig()` wrapper (not the inner `unstable_cache`d function — leave that one's per-conta behavior from Task 4 untouched), catch the case where ambient resolution has nothing to go on and fall back to the controlling conta's id (`buscarContaControladora()`). This is safe specifically because this function only ever returns public branding/PDF-formatting data (logo URLs, fonts, margins) — never client/case data — so an anonymous visitor seeing the controlling conta's branding by default (matching the same "no slug → controlling conta" rule login already follows) has no confidentiality consequence, only a cosmetic one once Task 6's slug-aware login exists. Do not apply this same "fall back to controladora" fallback anywhere else in the project — every other `contaIdAtual()`/`sql` caller must keep failing closed.

- [ ] **Step 6: Manually re-verify `/login` (and ideally the favicon route) load without error for a request with no session cookie at all**, then commit:

```bash
git add src/lib/escritorio-db.ts
git commit -m "fix: getEscritorioConfig cai pra conta controladora sem sessão"
```

- [ ] **Step 7 (added during Task 5's task review — real gap in the Step 5 fix's own stated scope): narrow the fallback's `catch` so it can't also swallow "session present but conta inactive".**

Today `src/lib/db.ts` throws the exact same `Error(ERRO_SEM_CONTA)` message from 5 different sites (lines ~65/102/117/122/137 at review time): both "truly nothing to resolve from" (no override, no cookie, no bearer — `resolverContaAtual`'s final `throw` at the end of the function) AND "a cookie/bearer/override DID resolve to a contaId, but that conta is missing or `!ativo`". Step 5's `catch` in `escritorio-db.ts` can't tell these apart today, so it also falls back to the controlling conta's branding for the second case — meaning a deactivated firm's own (stale) session would silently see Orlando's logo instead of a clean failure. Low impact (branding only, every other `sql` call in that same request still fails closed), but it's broader than Step 5's own stated justification ("only when ambient resolution has nothing to go on").

Fix, in `src/lib/db.ts`: add `export class ContaInvalidaOuInativaError extends Error {}`. Throw `new ContaInvalidaOuInativaError(ERRO_SEM_CONTA)` at every site where a contaId WAS found (override/cookie/bearer all resolved to _something_) but that conta turned out missing/inactive — i.e. every throw site except `resolverContaAtual`'s final fallback, which keeps throwing the plain `Error(ERRO_SEM_CONTA)` it already does today (nothing was presented at all). In `src/lib/escritorio-db.ts`'s `catch`, re-throw immediately if `e instanceof ContaInvalidaOuInativaError`; only fall back to the controlling conta for anything else.

- [ ] **Step 8: Run `npx vitest run src/lib/db.test.ts` (must stay 9/9 — no behavior change for any existing test, just a more specific error type on already-covered paths) and re-verify Step 6's manual checks still pass**, then commit:

```bash
git add src/lib/db.ts src/lib/escritorio-db.ts
git commit -m "fix: distingue conta inexistente/inativa de ausência de sessão no fallback"
```

---

## Phase 3 — Bootstrap paths (login by slug, PrevBot integration token)

### Task 6: Login page accepts a slug; both PrevBot integration entry points carry `contaId`

**Files:**

- Modify: `src/app/login/page.tsx` → move to `src/app/login/[[...slug]]/page.tsx` (optional catch-all route; `/login` and `/login/<slug>` both render it)
- Modify: `src/components/login-form.tsx` (pass the slug through to `loginAction`, e.g. as a hidden field or bound argument — exact wiring left to the implementer, the server action's new parameter is the only fixed interface)
- Modify: `src/lib/integracoes-jwt.ts` (`IntegracoesTokenPayload` gains `contaId: string`; `jwtSign`/`jwtVerify` unchanged otherwise)
- Modify: `src/app/api/integracoes/auth/token/route.ts` (resolve conta by hashed `api_key` instead of comparing against the single `PREVBOT_API_KEY` env var)
- Modify: `src/app/api/integracoes/prevbot/usuario/route.ts` (found during Task 2's execution, not in the original design doc: a second, independent PrevBot-facing bootstrap route — WhatsApp messages from a colaborador get bridged to the Íris AI assistant here. It authenticates via its own `authOk()`, a raw `timingSafeEqual` against the single global `PREVBOT_API_KEY` — same problem `/api/integracoes/auth/token` had, just a different endpoint. It never calls `getSession()`/`getIntegracoesAuth()`; it builds a `SessionUser`-shaped object inline inside `resolverSessionPorTelefone()` from a direct, un-scoped `sql` query matching the sender's phone against `colaboradores`/`usuarios`. Once Task 4 ships, this route's `sql` calls have no cookie, no bearer JWT, and no `comConta` override — they will throw immediately. Fix: replace `authOk()`'s global-key check with the same `buscarContaPorApiKeyHash(hashApiKey(...))` lookup as the token route, then wrap the rest of the `POST` handler's body (the existing `resolverSessionPorTelefone` call, rate-limiting, `executarIris`, everything) in `comConta(conta.id, async () => { ...existing body... })`.)
- Test: `src/lib/integracoes-jwt.test.ts` (payload round-trip including `contaId` — likely already covered if this file had no tests before; write a minimal one)

**Interfaces:**

- Consumes: `buscarContaPorApiKeyHash` (Task 3), `comConta` (Task 4), `hashApiKey` (Task 1).
- Produces: `/api/integracoes/auth/token`'s success response is unchanged in shape; internally, the issued JWT now embeds `contaId`. `/api/integracoes/prevbot/usuario` keeps its exact request/response shape (PrevBot's webhook payload and the `{ok, acao, resposta}` reply) — only its internal auth check and db-context wrapping change; `resolverSessionPorTelefone`'s own logic and return type are untouched.

- [ ] **Step 1: Write the failing test for the JWT payload**

```ts
import { describe, it, expect, beforeEach } from "vitest";
import { jwtSign, jwtVerify } from "./integracoes-jwt";

describe("integracoes-jwt com contaId", () => {
  beforeEach(() => {
    process.env.SESSION_SECRET = "test-secret";
  });

  it("round-trips contaId", () => {
    const now = Math.floor(Date.now() / 1000);
    const token = jwtSign({
      sub: "colab-1",
      nome: "X",
      contaId: "conta-1",
      iss: "lideradv",
      iat: now,
      exp: now + 60,
    });
    expect(jwtVerify(token)).toMatchObject({ contaId: "conta-1" });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/integracoes-jwt.test.ts`
Expected: FAIL (type doesn't have `contaId` yet).

- [ ] **Step 3: Add `contaId` to `IntegracoesTokenPayload` and the route's hash lookup**

`integracoes-jwt.ts`: add the field to the interface only (sign/verify logic already round-trips whatever's in the object — no behavior change). `route.ts`: replace the `timingSafeEqual(api_key, PREVBOT_API_KEY)` check with `buscarContaPorApiKeyHash(hashApiKey(api_key))`; if found (the lookup itself implies `ativo`, per Task 3's query), wrap the existing `colaboradores` lookup in `comConta(conta.id, async () => { ...existing body... })`, and include `contaId: conta.id` in the `jwtSign(...)` call.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/integracoes-jwt.test.ts`
Expected: PASS

- [ ] **Step 5: Add the `[[...slug]]` route and pass the slug into `loginAction`**

Move `page.tsx` into the catch-all folder; read `params.slug?.[0]` and pass to `LoginForm`/`loginAction`.

- [ ] **Step 6: Apply the same fix to `/api/integracoes/prevbot/usuario/route.ts`**

Replace `authOk()`'s `timingSafeEqual(token, process.env.PREVBOT_API_KEY)` check with `buscarContaPorApiKeyHash(hashApiKey(token))` (same lookup Step 3 just used); on no match, keep returning the existing 401. Wrap the body of `POST` (everything from `resolverSessionPorTelefone(body.telefone)` onward) in `comConta(conta.id, async () => { ...existing body... })`.

- [ ] **Step 7: Manually verify**

Log in via `/login` (controlling conta, unchanged). Attempt `/login/nonexistent-slug` with any credentials — must fail with the generic error, never a stack trace or a distinguishing message. Separately, call `/api/integracoes/prevbot/usuario` with the controlling conta's PrevBot key and a known colaborador phone number — confirm it still resolves the session and gets an Íris reply, same as before this task.

- [ ] **Step 8: Commit**

```bash
git add src/lib/integracoes-jwt.ts src/lib/integracoes-jwt.test.ts src/app/api/integracoes/auth/token/route.ts src/app/api/integracoes/prevbot/usuario/route.ts src/app/login src/components/login-form.tsx
git commit -m "feat: login por slug e integrações PrevBot por conta"
```

- [ ] **Step 9 (added during Task 6's own review — a whole sub-namespace of production routes has the identical pre-existing bug, not just `prevbot/usuario`): fix the other 7 `prevbot/*` routes the same way.**

`src/app/api/integracoes/prevbot/{route.ts, agenda, cliente-por-telefone, colaboradores, compromisso-confirmar, contrato, documento-cliente}/route.ts` (7 files; `route.ts` itself is the main lead-intake webhook) all have the exact same `authOk()` function `prevbot/usuario/route.ts` had before this task: a Bearer token compared via `timingSafeEqual` against the single global `process.env.PREVBOT_API_KEY`, then calling `sql` with no cookie, no bearer JWT (it's a raw key, not the signed token `/api/integracoes/auth/token` issues), and no `comConta` override. Every one of these will throw "nenhuma conta resolvida" on first use once this branch ships — these are core, actively-used production endpoints (lead creation, contract generation, agenda, colaboradores sync, client-by-phone lookup), so this is a real deploy blocker, not a cosmetic gap. (For contrast: `src/app/api/integracoes/{agenda,colaboradores,financeiro/*}/route.ts` — a separate, non-`prevbot`-prefixed set of routes — already use `getIntegracoesAuth(req)`, the signed-JWT path, and need NO change here; they pick up `contaId` automatically once this task's JWT payload change ships.)

For each of the 7 files: replace `authOk()`'s `timingSafeEqual(token, PREVBOT_API_KEY)` check with the same `buscarContaPorApiKeyHash(hashApiKey(token))` lookup this task already added to `prevbot/usuario/route.ts`, then wrap each route's existing handler body (everything after the auth check — the logic itself must not change) in `comConta(conta.id, async () => { ...existing body... })`. This is the identical, mechanical fix repeated 7 times — no file-specific judgment needed, dispatch as one batch.

- [ ] **Step 10: Run `tsc --noEmit` and `npm run build` (must stay clean), manually verify at least one of the 7 routes against the real controlling-conta key (once backfilled — ask the controller if `contas.prevbot_api_key_hash` is set yet) actually returns success instead of 401**, then commit:

```bash
git add src/app/api/integracoes/prevbot
git commit -m "fix: as outras 7 rotas prevbot/* resolvem conta pela chave, não mais pelo segredo global"
```

---

## Phase 4 — Cron jobs and webhooks keep working, per the spec's split

### Task 7: Shared "run for every active conta" helper, used by `/api/db/migrate` and the 9 cron routes

**Files:**

- Create: `src/lib/contas-loop.ts`
- Create: `src/lib/migrations-lideradv.ts` (the existing `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` statement list, moved here verbatim from `route.ts`, unchanged)
- Modify: `src/app/api/db/migrate/route.ts` (now just resolves auth/scope and calls into `contas-loop.ts` + `migrations-lideradv.ts`)
- Modify: the 9 cron routes listed in Global Constraints
- Test: `src/lib/contas-loop.test.ts`

**Interfaces:**

- Produces (`contas-loop.ts`): `async function paraCadaContaAtiva<T>(fn: (conta: Conta) => Promise<T>): Promise<{ conta: Conta; resultado?: T; erro?: string }[]>` — fetches `listarContasAtivas()`, runs `comConta(conta.id, () => fn(conta))` for each **sequentially** (not `Promise.all` — keeps load on each conta's database predictable and keeps error attribution unambiguous), catches per-conta errors so one broken conta never stops the others, and returns a per-conta result/error list for logging.
- Produces (`migrations-lideradv.ts`): `async function rodarMigrations(): Promise<{ name: string; ok: boolean; error?: string }[]>` — runs against whichever conta is current in context (reads `sql` ambiently, same as every other file), so it only ever needs to be called from inside a `comConta(...)` scope (or a cookie/token-resolved request). Task 11 (Phase 5) imports this same function directly, wrapped in its own `comConta(novaContaId, rodarMigrations)` call, instead of duplicating the statement list for the single-new-conta case.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect, vi } from "vitest";
vi.mock("./contas-db");
vi.mock("./db", () => ({ comConta: (id: string, fn: () => any) => fn() }));
import { listarContasAtivas } from "./contas-db";
import { paraCadaContaAtiva } from "./contas-loop";

describe("paraCadaContaAtiva", () => {
  it("roda a função pra cada conta ativa e isola falhas", async () => {
    vi.mocked(listarContasAtivas).mockResolvedValue([
      { id: "c1" } as any,
      { id: "c2" } as any,
    ]);
    const resultados = await paraCadaContaAtiva(async (conta) => {
      if (conta.id === "c1") throw new Error("falhou c1");
      return "ok-c2";
    });
    expect(resultados[0].erro).toContain("falhou c1");
    expect(resultados[1].resultado).toBe("ok-c2");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/contas-loop.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `contas-loop.ts`**

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/contas-loop.test.ts`
Expected: PASS

- [ ] **Step 5: Wire `/api/db/migrate` and the 9 cron routes through `paraCadaContaAtiva`**

For `/api/db/migrate`: move the existing `ALTER TABLE...` statement list, unchanged, into `migrations-lideradv.ts`'s `rodarMigrations()`; `route.ts` becomes `paraCadaContaAtiva((conta) => rodarMigrations())`. For each of the 9 cron routes: their existing business-logic body moves, unchanged, inside the callback passed to `paraCadaContaAtiva`. `/api/db/migrate` additionally restricts to `session.contaId === (await buscarContaControladora()).id` (not just "any Administrador(a)" — a locação firm's own admin must never trigger a global migration run).

- [ ] **Step 6: Manually verify**

Trigger `/api/db/migrate` (as Orlando) against a setup with at least 2 contas (the controlling one + the throwaway test conta from Task 3/5) and confirm the response lists a per-conta result for both.

- [ ] **Step 7: Commit**

```bash
git add src/lib/contas-loop.ts src/lib/contas-loop.test.ts src/app/api/db/migrate/route.ts src/app/api/cron
git commit -m "feat: migrations e crons rodam pra toda conta ativa"
```

- [ ] **Step 8 (added during review — real, undisclosed regression in failure visibility): restore the aggregate-failure HTTP signal for `lembretes`, `prazos`, `prevbot-retries`.**

Before this task, each of these 3 routes' single `try/catch` returned an HTTP 500 on total failure. After wrapping in `paraCadaContaAtiva`, that same `catch` now lives INSIDE the per-conta callback and returns a plain object — the outer handler always responds `200`/`{ok:true,...}` regardless of whether every single conta's callback failed. This matters operationally: `src/app/api/cron/orquestrador/route.ts` reads the HTTP response's own `.ok` (2xx/not-2xx) to decide the heartbeat's `ok`/`erros` fields written to `cron_execucoes` — it will now log `ok:true` even when a sub-route failed for every conta. This codebase has already been burned once by exactly this class of silently-swallowed cron failure (see `orquestrador/route.ts`'s own `TIMEOUT_MS_POR_ROTA` comment about a prior 15-day silent `publicacoes` outage) — don't reintroduce it.

Fix, in each of the 3 routes: after `paraCadaContaAtiva` returns, derive whether ANY conta's callback actually failed (each route's per-conta callback shape differs slightly — check each one's own `catch` block to see exactly how it signals failure in its returned object, e.g. an `error` field vs. a missing `ok: true`) and return a non-2xx status (keep it simple — HTTP 500, matching the pre-task behavior) when at least one conta failed, while still including the full per-conta breakdown in the body so nothing already useful is lost. Do this for exactly these 3 files — the other 6 cron routes + migrate weren't flagged with this issue (confirm each of those 6 either never had this single-try/catch-to-500 pattern, or already preserves equivalent signaling, before assuming they're fine; if one of them has the same gap, fix it too).

- [ ] **Step 9: Run `tsc --noEmit` (clean) and manually trace through each of the 3 fixed routes' logic once more to confirm a single-conta failure among several contas still returns a clear per-conta breakdown (not just a blunt "something somewhere failed")**, then commit:

```bash
git add src/app/api/cron/lembretes/route.ts src/app/api/cron/prazos/route.ts src/app/api/cron/prevbot-retries/route.ts
git commit -m "fix: lembretes/prazos/prevbot-retries voltam a sinalizar falha agregada"
```

- [ ] **Step 10 (widening Step 8's fix — same root cause confirmed present project-wide, not just in the 3 routes that happened to have an explicit try/catch-to-500 before): `legislacao-sync`, `publicacoes`, `alertas-colaborador`, `limpeza` end with the exact same unconditional `return NextResponse.json({ ok: true, contas: resultadosPorConta.map(...) })` — confirmed by reading each file directly. `paraCadaContaAtiva` catches a thrown error from ANY of these routes' per-conta callbacks the same way it does for the 3 already fixed (populates `r.erro`), so an uncaught exception during one conta's processing is silently absorbed into the `contas` array with no effect on the top-level `ok` or the HTTP status, in every one of these 4 routes too — the exact same loss of aggregate-failure visibility Step 8 fixed, just via Next's own default-500-on-uncaught-exception safety net being neutralized instead of an app-level try/catch.**

Fix, identically, in these 4 files: after `paraCadaContaAtiva` returns, check `resultadosPorConta.some(r => r.erro)` (these 4 routes don't have their own internal `{error: ...}`-shaped soft-failure convention the way the Step 8 routes did — confirm this by reading each one; if one of them does, check that too, the same way Step 8 did) and return `ok:false` + HTTP 500 when true, keeping the full per-conta `contas` array in the body. Also check `atualizacoes-legais`'s scheduled (`CRON_SECRET`) response path specifically — it was split in the original Task 7 commit and may or may not share this exact response shape; read it and apply the same fix if it does. Do not touch `orquestrador` or `/api/db/migrate` — both already correctly compute their own aggregate status from what they call, this isn't the same gap.

- [ ] **Step 11: Run `tsc --noEmit` (clean), re-confirm per-conta breakdowns still appear in the body**, then commit:

```bash
git add src/app/api/cron/legislacao-sync/route.ts src/app/api/cron/publicacoes/route.ts src/app/api/cron/alertas-colaborador/route.ts src/app/api/cron/limpeza/route.ts src/app/api/cron/atualizacoes-legais/route.ts
git commit -m "fix: demais crons tambem voltam a sinalizar falha agregada"
```

---

### Task 8: Pin the 3 external webhook receivers to the controlling conta

**Files:**

- Modify: `src/app/api/webhooks/tramitasign/contratos/route.ts`
- Modify: `src/app/api/webhooks/tramitasign/publicacoes/route.ts`
- Modify: `src/app/api/webhooks/inbound-email/route.ts`

**Interfaces:**

- Consumes: `comConta` (Task 4), `buscarContaControladora` (Task 3).

- [ ] **Step 1: Wrap each route's existing body**

`const controladora = await buscarContaControladora(); if (!controladora) return 500; return comConta(controladora.id, async () => { ...existing body, unchanged... })`. This is the full change — these routes are explicitly out of scope for per-tenant behavior (Global Constraint), this task only keeps them from breaking once `sql` starts throwing without a resolved context.

- [ ] **Step 2: Manually verify**

Trigger each webhook against a test payload (or replay a recent real one in a safe way) and confirm it still writes to Orlando's own database as before.

- [ ] **Step 3: Commit**

```bash
git add src/app/api/webhooks
git commit -m "fix: webhooks externos continuam fixos na conta controladora"
```

---

## Phase 5 — Provisioning a new conta

### Task 9: Neon branch provisioning helper

**Files:**

- Create: `src/lib/neon-provisionamento.ts`
- Test: `src/lib/neon-provisionamento.test.ts` (mocks `fetch`, since this calls Neon's REST API)

**Interfaces:**

- Produces: `async function criarBranchParaConta(slug: string): Promise<{ branchId: string; databaseUrl: string }>` — calls Neon's branch-create API (`POST /projects/{NEON_PROJECT_ID}/branches`, `parent_id: NEON_BRANCH_MOLDE_ID`, `Authorization: Bearer ${NEON_API_KEY}`), then fetches the new branch's connection URI from Neon's response (or a follow-up `GET .../connection_uri` call per Neon's API). Env vars: `NEON_API_KEY`, `NEON_PROJECT_ID`, `NEON_BRANCH_MOLDE_ID` (new — document in `.env.local.example` if one exists, else note in this plan that Orlando needs to create these: a Neon API key, and a dedicated empty "molde" branch migrated to current schema with zero client rows).

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

describe("criarBranchParaConta", () => {
  beforeEach(() => {
    process.env.NEON_API_KEY = "k";
    process.env.NEON_PROJECT_ID = "p";
    process.env.NEON_BRANCH_MOLDE_ID = "molde";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          branch: { id: "br-novo" },
          connection_uris: [{ connection_uri: "postgresql://nova" }],
        }),
      }))
    );
  });

  it("cria o branch a partir do molde e devolve a connection string", async () => {
    const { criarBranchParaConta } = await import("./neon-provisionamento");
    const resultado = await criarBranchParaConta("silva-advogados");
    expect(resultado).toEqual({
      branchId: "br-novo",
      databaseUrl: "postgresql://nova",
    });
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining("/projects/p/branches"),
      expect.objectContaining({ method: "POST" })
    );
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/neon-provisionamento.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `neon-provisionamento.ts`**

Check Neon's current API docs for the exact branch-create request/response shape before implementing (the test above encodes a reasonable guess; adjust the implementation — and this test — to match Neon's real API if it differs).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/neon-provisionamento.test.ts`
Expected: PASS

- [ ] **Step 5: One-time manual setup (Orlando/infra, not code)**

Create a Neon API key. Create (or designate) a "molde" branch: fully migrated schema, zero client/case rows. Record its branch id as `NEON_BRANCH_MOLDE_ID`.

- [ ] **Step 6: Commit**

```bash
git add src/lib/neon-provisionamento.ts src/lib/neon-provisionamento.test.ts
git commit -m "feat: cria branch Neon novo a partir do molde pra conta nova"
```

---

### Task 10: Superadmin auth for the new contas panel

**Files:**

- Create: `src/lib/contas-admin-auth.ts`
- Test: `src/lib/contas-admin-auth.test.ts`

**Interfaces:**

- Produces: `signContasAdminToken(): string`, `verifyContasAdminToken(token: string): boolean` — same HMAC-token shape as `integracoes-jwt.ts` (short-lived, e.g. 8h), checked against a new `CONTAS_ADMIN_KEY` env var (mirrors how `PrevBot`'s own `admin.ts` already does this — same pattern, separate secret, separate from any firm's `usuarios`/`permissoes`).

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect, beforeEach } from "vitest";
import {
  signContasAdminToken,
  verifyContasAdminToken,
} from "./contas-admin-auth";

describe("contas-admin-auth", () => {
  beforeEach(() => {
    process.env.SESSION_SECRET = "test-secret";
  });

  it("aceita um token recém-emitido", () => {
    expect(verifyContasAdminToken(signContasAdminToken())).toBe(true);
  });

  it("rejeita string arbitrária", () => {
    expect(verifyContasAdminToken("qualquer-coisa")).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/contas-admin-auth.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `contas-admin-auth.ts`**

Same HMAC-signed, `exp`-bearing token shape as `integracoes-jwt.ts` (Task 6), keyed off a distinct derived secret (`createHmac('sha256', SESSION_SECRET).update('contas-admin').digest()`, mirroring how `integracoes-jwt.ts` already derives its own secret from `SESSION_SECRET` so this token can't be swapped for a session cookie or an integration token) and a fixed 8h expiry baked into `signContasAdminToken()`. No `CONTAS_ADMIN_KEY` check lives here — that's the separate `/api/contas-admin/login` route's job (Task 11), this module only signs/verifies the resulting token.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/contas-admin-auth.test.ts`
Expected: PASS (2 tests)

- [ ] **Step 5: Commit**

```bash
git add src/lib/contas-admin-auth.ts src/lib/contas-admin-auth.test.ts
git commit -m "feat: autenticação separada pro painel de contas (superadmin)"
```

---

### Task 11: Contas admin API routes — list, create (full provisioning), update, deactivate

**Files:**

- Create: `src/app/api/contas-admin/login/route.ts`
- Create: `src/app/api/contas-admin/route.ts` (GET list, POST create)
- Create: `src/app/api/contas-admin/[id]/route.ts` (PATCH update/deactivate)

**Interfaces:**

- Consumes: `verifyContasAdminToken` (Task 10), `criarConta`/`listarContasAtivas`/`atualizarConta` (Task 3), `criarBranchParaConta` (Task 9), `comConta` (Task 4), `rodarMigrations` (Task 7's `migrations-lideradv.ts` — called here as `comConta(novaConta.id, rodarMigrations)`, not the `/api/db/migrate` loop, since only the one new conta needs migrating).
- Produces: `POST /api/contas-admin` body `{ slug, nome }` → creates the Neon branch, registers the `contas` row (encrypted; also generates a random high-entropy PrevBot integration key with `crypto.randomBytes(32).toString('hex')`, stores only `hashApiKey(essaChave)` via `criarConta`'s `prevbotApiKeyHash`), runs the migration statements once against it, creates the firm's first `usuarios` row (categoria Administrador, temporary password or reset-link flow — reuse whatever `auth-actions.ts` already has for password reset) **and** the synthetic support user (`e_suporte = true`) from the design doc's "entrar como" section. Only marks the conta `ativo = true` after every step above succeeds — a failure partway must leave `ativo = false` (or no row at all) rather than a half-migrated conta reachable by login (Review Focus item 5). The response body includes the plaintext PrevBot integration key exactly once (same UX convention as most API-key issuance flows) — it is never retrievable again afterward, and never stored in plaintext anywhere.

- [ ] **Step 1: Write a failing integration-style test for the success path and the partial-failure path**

Mock `criarBranchParaConta` to succeed and the migration-runner to throw partway; assert the resulting conta (if a row exists at all) has `ativo: false`. Mock the inverse (everything succeeds) and assert `ativo: true` plus both `usuarios` rows created.

- [ ] **Step 2: Run test to verify it fails**
- [ ] **Step 3: Implement the three routes.** `login/route.ts` checks the posted key against `process.env.CONTAS_ADMIN_KEY` (new env var, `timingSafeEqual`, same pattern PrevBot's own `admin.ts` already uses for its `ADMIN_KEY`) and calls `signContasAdminToken()` on success. The other two routes (`route.ts`, `[id]/route.ts`) each start with `verifyContasAdminToken(req)` (reading the bearer token from the request) and return 401 otherwise.
- [ ] **Step 4: Run test to verify it passes**
- [ ] **Step 5: Manually provision one real throwaway conta end-to-end** against the real Neon API (not mocked) — this is the actual proof the whole project works: create it, log in at `/login/<slug>`, confirm it sees zero client data (not Orlando's), create a test client in it, confirm it does NOT appear in Orlando's own `/clientes` list.
- [ ] **Step 6: Commit**

```bash
git add src/app/api/contas-admin
git commit -m "feat: provisionamento completo de conta nova via painel admin"
```

- [ ] **Step 7 (added during Task 11's own self-review — a third confirmed, deploy-blocking gap in the same bootstrap-path family as Tasks 2/5/6's discoveries): fix `registerAction`, `requestPasswordResetAction`, `resetPasswordAction`.**

`src/lib/auth-actions.ts` exports 5 server actions. Task 5/6 already fixed `loginAction`. The other 3 (`registerAction` — public self-registration, pending-admin-approval; `requestPasswordResetAction` — "forgot password" by email; `resetPasswordAction` — the link clicked from the reset e-mail) are ALL anonymous, no-session entry points that call `sql` directly with nothing for the ambient resolver to resolve from (no cookie exists yet — that's the whole point of these flows). All 3 will throw "nenhuma conta resolvida" the moment this ships, breaking public registration AND password recovery for literally every user, including Orlando — confirmed by reading `auth-actions.ts:189-279` (`registerAction`), `:283-328` (`requestPasswordResetAction`), `:332-372` (`resetPasswordAction`) directly, not inferred.

Fix, mirroring `loginAction`'s own already-approved pattern exactly:

- `registerAction`: read an optional `slug` from `formData` (wired from the page, same convention as login), resolve conta via `buscarContaPorSlug(slug) ?? buscarContaControladora()`, wrap the existing `INSERT INTO usuarios` body in `comConta(conta.id, async () => { ...existing body... })`.
- `requestPasswordResetAction`: same slug resolution; wrap the `usuarios` SELECT + `password_reset_tokens` DELETE/INSERT in `comConta`. The generated reset URL must additionally carry the resolved conta's slug so the link itself is self-sufficient for the next step: `${baseUrl}/reset-senha/${conta.slug}?token=${token}` (every conta has a real slug — including the controlling conta's own, registered in Task 5 — so there's no "no slug" case to handle here, unlike login's bare `/login`).
- `resetPasswordAction`: read an optional `slug` from `formData` (wired from the page's URL param, same mechanism), resolve conta the same way, wrap the token lookup + `usuarios`/`password_reset_tokens` UPDATEs in `comConta`.
- `src/app/registro/page.tsx` → move to `src/app/registro/[[...slug]]/page.tsx` (optional catch-all, same pattern Task 6 used for `/login`); `src/components/register-form.tsx` passes the slug through to `registerAction`, same hidden-field convention as `login-form.tsx`.
- `src/app/reset-senha/page.tsx` → move to `src/app/reset-senha/[[...slug]]/page.tsx`; `src/components/reset-senha-form.tsx` passes the slug through to `resetPasswordAction` the same way.
- `logoutAction` (the 5th exported action) needs NO change — it only reads the existing session cookie (which is still present at that point) and calls `destroySession()`; it was already verified safe.

- [ ] **Step 8: Run `tsc --noEmit` (clean), manually verify `/registro` and `/reset-senha` (both bare and with a slug) render without throwing for a cookie-less visitor**, then commit:

```bash
git add src/lib/auth-actions.ts src/app/registro src/app/reset-senha src/components/register-form.tsx src/components/reset-senha-form.tsx
git commit -m "fix: cadastro publico e recuperacao de senha resolvem conta por slug"
```

- [ ] **Step 9 (added during Task 11's review — 3 cheap, real hardening gaps, all explicitly "worth fixing, not blocking" per the reviewer, fixed anyway rather than parked given how cheap each one is):**

1. **TOCTOU window on every provisioning call, not just failures.** `criarConta` (Task 3) has no `ativo` in its `INSERT`, so the row is born `ativo=true` (the schema default) for the brief window between that `INSERT`'s commit and `route.ts`'s very next statement (`atualizarConta(..., {ativo:false})`). Low practical impact (no `usuarios` row exists yet, so nothing can log in during that window) but worth closing precisely: extend `criarConta`'s `dados` parameter with an optional `ativo?: boolean` (default `true` if omitted, so every OTHER existing caller — Task 5's one-off script — keeps working unchanged), have the `INSERT` use that value, and have `route.ts`'s `POST /api/contas-admin` pass `ativo: false` directly in the `criarConta` call instead of a separate follow-up `atualizarConta`.
2. **Orphaned, untracked Neon branch on a `criarConta` DB-insert failure.** If `criarBranchParaConta` succeeds but the very next `criarConta` call then fails (slug race, control-DB hiccup), `route.ts`'s current catch around that call returns only `{error: "..."}`, with no `branchId`/slug — a real, billable Neon branch now exists with zero record anywhere in the system, unlike every other failure point in this same route (which does include `contaId`+`slug`+`detalhe`). Fix: add the already-known `branch.branchId` (and the attempted `slug`) to that one error response.
3. **No rate limiting on `POST /api/contas-admin/login`.** Internet-exposed, checks a long random secret rather than a password, but cheap insurance is still cheap. Add a basic IP-based limiter mirroring the pattern PrevBot's own `admin.ts` already uses for its equivalent login route (`rateLimit({ windowMs: 15 * 60 * 1000, max: 5, ... })`) — check `src/lib/rate-limit.ts` first for a reusable non-tenant-scoped primitive before adding a new one from scratch.

- [ ] **Step 10: Run the full suite (must stay green, same test count plus whatever covers the `criarConta` signature change), `tsc --noEmit` clean**, then commit:

```bash
git add src/lib/contas-db.ts src/lib/contas-db.test.ts src/app/api/contas-admin/route.ts src/app/api/contas-admin/login/route.ts
git commit -m "fix: fecha janela de ativo=true, rastreia branch orfao, limita tentativas de login admin"
```

---

### Task 12: "Entrar como" endpoint and minimal admin UI page

**Files:**

- Create: `src/app/api/contas-admin/[id]/entrar-como/route.ts`
- Create: `src/app/contas-admin/page.tsx` (list + create form + "entrar como" button; reuses existing UI components where reasonable — exact layout left to the implementer)

**Interfaces:**

- Consumes: `verifyContasAdminToken`, `buscarContaPorId`, `createSession` (now takes `contaId`).
- Produces: `POST /api/contas-admin/:id/entrar-como` → looks up that conta's `e_suporte` user (created in Task 11), calls `createSession({ id: suporteUser.id, login: suporteUser.login, nome: suporteUser.nome, categoria: suporteUser.categoria, permissoes: resolvePermissoes(suporteUser.categoria, suporteUser.permissoes), contaId: conta.id })` — the exact same shape `loginAction` already builds today, just sourced from the synthetic user instead of a real login. No new session type.

- [ ] **Step 1: Write a failing test** asserting the issued session's `contaId` matches the target conta and `id` matches that conta's `e_suporte` user, not any real staff id.
- [ ] **Step 2: Run test to verify it fails**
- [ ] **Step 3: Implement the route**
- [ ] **Step 4: Run test to verify it passes**
- [ ] **Step 5: Build the admin page** (list contas with health info already queryable — colaborador/cliente counts via `comConta(conta.id, ...)` same as Task 11's health check — create form, deactivate toggle, "entrar como" button).
- [ ] **Step 6: Manually verify**: from the admin page, "entrar como" the throwaway test conta, confirm the app shows that firm's data, confirm `audit_logs` in that conta's database attributes the session's actions to the support user, not to any real person.
- [ ] **Step 7: Commit**

```bash
git add src/app/api/contas-admin/[id]/entrar-como src/app/contas-admin
git commit -m "feat: entrar como escritório locado, pro suporte"
```

- [ ] **Step 8 (added during review — the route's own documented intent doesn't work): fix "entrar como" on an inactive conta.**

The route's comment says it deliberately doesn't check `conta.ativo` up front, specifically so support can "entrar como" a conta left inactive by a partially-failed provisioning (Task 11's own `ativo=false`-until-everything-succeeds guarantee) to investigate what went wrong. But the route then calls `comConta(conta.id, ...)` with no `try/catch` around it — and `comConta` (Task 4, already approved, do not weaken this invariant) unconditionally throws `ContaInvalidaOuInativaError` for any inactive conta. The result: exactly the one case this route's comment exists for produces an unhandled 500, not the clean diagnostic flow described.

Fix: wrap the `comConta(conta.id, ...)` call in a `try/catch`; on `err instanceof ContaInvalidaOuInativaError` (import it from `src/lib/db.ts`), return a clear, structured response (e.g. 409 with `{ error: "Esta conta está inativa — não é possível entrar como suporte até o provisionamento ser concluído ou a conta reativada.", contaId: conta.id, slug: conta.slug }`) instead of letting the exception propagate. Then fix the route's own comment to accurately describe this behavior (support gets a clear, actionable error for an inactive conta — it does NOT get a working impersonated session into a half-provisioned firm's data, since that would require weakening `comConta`'s invariant, which this fix does not do). Add a test that sets the mocked conta's `ativo: false` and asserts the 409 response — do not mock `comConta` as a bare pass-through for this test (the prior test suite's over-mocking of `comConta` as `(_id, fn) => fn()` is exactly why this gap went uncaught; this new test must exercise the real `ativo` check, e.g. by mocking `buscarContaPorId` to return `ativo: false` and letting the real `comConta` logic run, or by mocking `comConta` itself to faithfully replicate the throw for this one test case).

Also, two Minor items worth a one-line fix each while in this file: (a) `contas-admin/page.tsx` should hide/disable the "Entrar como" button for `eContaControladora` contas, mirroring how "Desativar" is already conditionally hidden (there's no synthetic support user for the controlling conta); (b) `route.ts`'s own `buscarContaPorId(id)` call right before `comConta` is redundant with the one `comConta` already does internally — remove the route's own redundant call and read whatever `comConta`'s own resolution already confirmed, if there's a clean way to do that, or leave a one-line comment explaining why both calls exist if removing one isn't straightforward.

- [ ] **Step 9: Run the full suite (must include a real, non-bypassed test for the inactive-conta path), `tsc --noEmit` clean**, then commit:

```bash
git add src/app/api/contas-admin/[id]/entrar-como src/app/contas-admin/page.tsx
git commit -m "fix: entrar como trata conta inativa sem crash e some pra conta controladora"
```

---

## Phase 6 — Final regression pass

### Task 13: Full regression check before calling this done

- [ ] Log in to Orlando's own account exactly as before (`/login`, no slug) — full smoke pass: clients list, processos, agenda, financeiro, modelos de documento all show his real data, nothing missing, nothing from the test conta leaking in.
- [ ] Run `/api/db/migrate` and confirm it now reports per-conta, including the test conta.
- [ ] Trigger one cron route manually (e.g. `lembretes`) and confirm it processed both contas (check logs/response for both conta ids).
- [ ] Confirm every remaining `PREVBOT_API_KEY` reference is one of the confirmed-safe OUTBOUND usages (`prevbot-outbound.ts`, `iris-tools.ts`, `prevbot-status.ts`, `cron/prevbot-retries/route.ts` — LiderAdv sending ITS OWN credential out to PrevBot, unrelated to the per-conta inbound fix) and not a reintroduced inbound auth-check (`grep -rn "timingSafeEqual.*PREVBOT_API_KEY" src/` should return nothing — all 8 inbound prevbot/\* routes now resolve per-conta via `hashApiKey`).
- [ ] Commit any final cleanup, then hand back to the `prevbot-f5` session with the exact new integration-token request shape (Task 6) so PrevBot's `lideradv.ts` can be updated on its side.
- [ ] (Carried from Task 11's review) Confirm the synthetic `suporte-lideradv` user doesn't appear in a firm's own Equipe/Usuários list (`usuarios-db.ts`'s `getAllUsuarios()` or equivalent should filter `e_suporte = true`) — check once the real throwaway test conta exists.
- [ ] (Carried from Task 11's review, explicitly parked — not blocking, but decide with Orlando before a real second paying tenant goes live) 10 files now (widened by the final review — also `src/proxy.ts` and `logoutAction`) redirect an expired/invalid session to the bare, slug-less `/login` — for a non-controlling conta's user this is a confusing dead-end (login then fails against the wrong conta, never a data leak) rather than a security issue. Reproduce it with the real throwaway test conta once Step 5 of Task 11 is unblocked, and decide then whether it needs fixing before a real tenant depends on it.

---

## Phase 7 — Final whole-branch review fixes

### Task 14: Fix the 4 Critical + 5 Important findings from the final whole-branch review

The final review (after all 12 code tasks were individually complete and clean) caught 4 Critical cross-task contract violations — exactly what a whole-branch review exists to catch, since no single task's own review could see across tasks. The controller independently re-verified C1 and C2 by reading the current code directly before ruling on any of this; both are 100% confirmed, not speculative.

**C1 — Provisioning is completely broken right now.** `POST /api/contas-admin` (Task 11) creates a new conta with `ativo: false` from the start (Task 11 round 2's own fix for the TOCTOU window), then immediately calls `comConta(novaConta.id, rodarMigrations)` (`route.ts:253`) — but `comConta` (`db.ts:73-76`, Task 4, an already-approved invariant that must NOT be weakened) unconditionally throws `ContaInvalidaOuInativaError` for any `!ativo` conta. Every single provisioning attempt throws here, every time, real Neon branch created and billed, conta row created but forever stuck `ativo:false` with no way to retry the same slug. `route.test.ts` never caught this because it mocks `comConta` as a bare passthrough — the same root-cause pattern (over-mocking a cross-task invariant) already seen once in Task 12.

Fix: add a new, narrowly-scoped, clearly-named function in `src/lib/db.ts`, exported alongside `comConta` but never confused with it: `comContaEmProvisionamento(contaId: string, fn: () => Promise<T>): Promise<T>` — checks only that the conta EXISTS (`buscarContaPorId(contaId)` is non-null; throw a plain `Error` if not), does NOT check `ativo`, then runs `contaOverride.run({ contaId }, fn)` exactly like `comConta` does. Document clearly, in a comment on this function, that it exists for exactly one caller (`POST /api/contas-admin`, provisioning a conta that is legitimately `ativo:false` by design during this window) and must never be imported anywhere else — `comConta` itself stays completely unchanged, its invariant intact for every other caller in the project. Update `route.ts` to call `comContaEmProvisionamento` instead of `comConta` for the `rodarMigrations` call and the `criarUsuariosIniciais` call (both of which run before the final `ativo:true` flip). Fix `route.test.ts`'s mock of this new function to faithfully replicate "exists → runs `fn`, doesn't exist → throws" rather than a bare passthrough, and add a test proving `rodarMigrations` actually gets invoked during provisioning (the exact thing that's broken right now and would have been caught by a non-bypassing mock).

**C2 — "Entrar como" produces a session `getSession()` immediately rejects.** The synthetic support user is created with `ativo: false` (`route.ts:157`) specifically to block normal password login. But `getSession()` (`session.ts:106`) unconditionally returns `null` for `row.ativo === false` — so the very first `getSession()` call after "entrar como" (on `/dashboard`'s own layout) treats the impersonated session as logged out.

Fix: create the synthetic support user with `ativo: true` instead (its password is already a random 32-byte secret, generated fresh, never stored in plaintext, never returned to any response — unguessable is still the real protection). Add an explicit, independent `e_suporte` rejection check in `loginAction` (`auth-actions.ts`) — reject login for any user row with `e_suporte = true` with the same generic "Login ou senha incorretos" error, regardless of password correctness — so normal password login is blocked by an explicit rule, not only by the password being unguessable (defense in depth, matching how this project already layers checks elsewhere).

**C3 — Outbound PrevBot/TramitaSign calls leak a second conta's real client data into Orlando's own accounts.** `src/lib/prevbot-outbound.ts` and `src/lib/prevbot-status.ts` read `PREVBOT_WEBHOOK_URL`/`PREVBOT_WEBHOOK_KEY`/`TRAMITASIGN_*` from env globally, with no per-conta resolution. Once a second conta's cron jobs run (`lembretes`, `alertas-colaborador` both call these), that conta's real client names/phones/case data get POSTed into Orlando's own PrevBot tenant and sent from his WhatsApp number; documents land in his TramitaSign account. The original design spec never scoped outbound integrations (only inbound auth) — a genuine gap in the original design, not an implementer mistake, caught only now because this is the first time all 12 tasks' outbound call sites are considered together.

Fix (interim, fail-closed — a full per-conta outbound config is new product work, out of scope for this plan): in `prevbot-outbound.ts` and `prevbot-status.ts`'s exported functions, resolve `contaIdAtual()` at the top and return early (logging "integração não configurada pra esta conta" instead of sending) unless the resolved conta is the controlling one (`buscarContaControladora()`). This makes a second real conta's outbound messages/signatures silently no-op (visible in logs) rather than silently leaking into Orlando's accounts, until real per-conta outbound config exists as its own future feature.

**C4 — A process-global firm-name cache leaks across contas.** `src/lib/lembretes.ts`'s `_nomeEscritorioCache` (module-level `let`, not keyed by conta) feeds `{{escritorio}}` in every scheduling function in that file plus `pericia-judicial-agendamento.ts`/`pericia-novo-agendamento.ts`. Under the Task 7 cron loop (which processes every active conta in one process), conta B's clients would receive WhatsApp messages naming conta A's firm — deterministic, not a rare race, given contas are processed in a fixed order. Same root-cause class as the `unstable_cache` bug Task 4 already fixed, just a plain variable instead of `unstable_cache`, so that earlier targeted sweep didn't catch it.

Fix: replace the single cached string with a `Map<string, string>` keyed by `contaIdAtual()`, or simplest — stop caching it separately at all and call `getEscritorioConfig()` directly wherever `{{escritorio}}` is built (it's already correctly cached per-conta since Task 4's fix).

**I1 — Legacy integration tokens (issued before this branch) get an unhandled 500 instead of a clean 401.** `getIntegracoesAuth` (`integracoes-jwt.ts`) accepts a token with no `contaId` field, and the route runs until the first `sql` call throws generically. Fix: have `getIntegracoesAuth` return `null` when the decoded payload has no `contaId`, so the caller's existing 401 path triggers cleanly and PrevBot re-authenticates the normal way.

**I2 — A newly provisioned conta has no `escritorio_config` row**, so `getEscritorioConfig()`'s hardcoded fallback (`nome: "Advocacia Orlando Martins"`) silently appears on a brand-new paying firm's own documents/branding until someone manually fixes Settings — and the Íris `atualizar_escritorio` tool's `UPDATE` silently does nothing (no row to update) while still reporting success. Fix: add `INSERT INTO escritorio_config (nome) VALUES (${nomeFirma})` to `criarUsuariosIniciais` (`route.ts`), inside the same `comContaEmProvisionamento` scope as the rest of provisioning.

**I3 — The superadmin token is readable (via `sessionStorage`) in the same browser tab that then renders the impersonated firm's dashboard.** `contas-admin/page.tsx`'s `entrarComo` navigates the SAME tab into `/dashboard` without clearing the token first — a stored-XSS vulnerability in ANY one rented firm's own tenant-controlled content could read a token that grants provisioning/deactivation of every firm. Fix: clear the superadmin token from `sessionStorage` immediately before navigating to the impersonated session.

**I4 — Every single `sql` call via the cookie/bearer paths pays its own control-plane round-trip** (`db.ts`'s cookie/bearer branches call `buscarContaPorId` fresh every time, no caching) — this adds real per-query latency to every page Orlando's own account loads too, in tension with Task 5's explicit "zero visible change" goal. Fix: wrap the lookup in React's `cache()` (already used elsewhere in this codebase, e.g. `getSession()`) keyed by the resolved `contaId`, so it's deduped within one request without introducing any cross-request staleness.

**I5 (partial) — `GET /api/contas-admin` only lists active contas**, so a conta that fails provisioning is invisible in the admin panel with no way to inspect what happened. Fix: list ALL contas (`listarTodasContas` or equivalent — check `contas-db.ts` for the right existing function, or add one if it doesn't exist, mirroring `listarContasAtivas`'s shape without the `ativo` filter), not just active ones. (The other half of I5 — refusing `PATCH {ativo:true}` on an incompletely-provisioned conta — is NOT required now; park it, since C1's fix should make an incompletely-provisioned-but-abandoned conta rare going forward.)

- [ ] **Step 1: Write failing tests for C1 (provisioning actually runs migrations) and C2 (entrar-como session passes a real getSession() check, not a mocked one)** — both must exercise the REAL invariants (comConta/comContaEmProvisionamento's real ativo check, session.ts's real ativo check), not bypassing mocks, per the exact reasoning above.
- [ ] **Step 2: Run tests to verify they fail against the current code** (proving C1/C2 are real, not already-passing).
- [ ] **Step 3: Implement C1, C2, C3, C4, I1, I2, I3, I4, I5(partial) as described above.**
- [ ] **Step 4: Run the full suite (must pass, including the new C1/C2 tests), `tsc --noEmit` clean, `npm run build` clean.**
- [ ] **Step 5: Commit.**

```bash
git add src/lib/db.ts src/app/api/contas-admin/route.ts src/app/api/contas-admin/route.test.ts src/lib/session.ts src/lib/auth-actions.ts src/lib/prevbot-outbound.ts src/lib/prevbot-status.ts src/lib/lembretes.ts src/lib/integracoes-jwt.ts src/app/contas-admin/page.tsx src/lib/contas-db.ts
git commit -m "fix: achados Critical e Important da revisão final do branch inteiro"
```

- [ ] **Step 6 (added mid-task — the implementer self-flagged a third real instance of C3's exact bug class, outside the original file list, correctly declined to fix without asking): widen C3's fail-closed guard to `src/lib/tramitasign.ts`.**

Confirmed by the controller directly: `tramitasign.ts` reads `TRAMITASIGN_API_KEY`/`TRAMITASIGN_BASE_URL` from `process.env` globally (lines ~32, 47, 56, 68), the identical unscoped pattern C3 already fixed in `prevbot-outbound.ts`/`prevbot-status.ts` — except this one is called from `assinaturas-actions.ts`, a user-initiated Server Action (someone clicking "assinar contrato" in the dashboard), not a cron loop. Once a second real conta exists, that firm's client signature envelope would be created inside Orlando's own TramitaSign account — same leak class as C3, just a different trigger.

Fix: apply the identical fail-closed guard already used for C3 — resolve `contaIdAtual()` at the top of `tramitasign.ts`'s exported functions, return/throw a clear "integração não configurada pra esta conta" result instead of calling the real TramitaSign API, unless the resolved conta is the controlling one (`buscarContaControladora()`). Since this is called from an authenticated Server Action, `contaIdAtual()` resolves via the existing cookie path with no new wiring needed.

- [ ] **Step 7: Run the full suite again (must still pass), `tsc --noEmit` clean**, then commit:

```bash
git add src/lib/tramitasign.ts
git commit -m "fix: tramitasign.ts tambem fica fixo na conta controladora"
```

- [ ] **Step 8 (added during the fix-wave's own re-review — the re-reviewer found 2 more Critical-class leaks in a sibling file, plus 1 real regression the C2 fix itself introduced): close `tramitasign-sync.ts` and the admin-count regression.**

**8a — `sincronizarTramitaSign`'s scraping fallback (Critical, same class as C3, confirmed by the controller reading the code directly):** once `tramitaBuscarPublicacoesAPI` is guarded (Step 6/7) and returns `[]` for a non-controlling conta, `tramitasign-sync.ts:344-354` reads that as "API found nothing, try scraping as a double-check" and falls back to a web-scraping login using the GLOBAL `TRAMITASIGN_LOGIN_EMAIL`/`PASSWORD` (Orlando's own TramitaSign login) — then inserts whatever publications that scrape finds (Orlando's own OAB's real publications: case numbers, parties, full text) into the OTHER conta's database via `inserirPublicacoes`, mislabeled as if they belonged to that firm. This is worse than a one-way leak — it actively contaminates a rented firm's own case data with Orlando's unrelated real cases, the instant their `publicacoes` cron runs. Fix: apply the same `contaIdAtual()` + `buscarContaControladora()` guard used everywhere else in this fix wave to `sincronizarTramitaSign` itself, skipping the ENTIRE function (both the API attempt and the scraping fallback) for a non-controlling conta, not just the inner API call.

**8b — `adicionarOabTramitaSign` (Critical, same class):** called from `publicacoes-actions.ts` inside `after()`, logs into Orlando's own TramitaSign account and registers the CALLING FIRM's lawyer OAB/name there — meaning a rented firm's own lawyer identity gets registered inside Orlando's third-party account. Fix: same guard, skip entirely for a non-controlling conta.

Leave `tramitaSignAtivo()`/`tramitaSyncAtivo()` unguarded (confirmed correct — sync env-var checks, no outbound call, no conta-specific data involved).

**8c — Important, a real regression introduced by C2's own fix (making the support user `ativo:true` instead of `ativo:false`):** the support user is now `categoria: 'Administrador(a)', ativo: true`, so it's counted by every "don't let the last active admin be removed" guard that filters on `ativo`/`categoria` alone, without also excluding `e_suporte`. Most serious: `src/lib/usuarios-actions.ts` lines ~161 and ~255 — a firm with exactly one real admin plus its own synthetic support user now shows a count of 2, silently defeating the "can't demote/delete the only admin" safety check and letting someone with `usuarios:editar`/`usuarios:excluir` permission (not necessarily an admin themselves) strip the firm's only real admin, leaving the firm with no one who can log in as an admin. Also cosmetic-but-real: the support user now shows up in `controles-db.ts` (assignable-responsible dropdown), `gerenciador-db.ts` (Equipe list), and `audit-db.ts` (presence list). Fix: add `AND e_suporte = FALSE` (or the equivalent `IS NOT TRUE` guard already used in `usuarios-db.ts`'s `getAllUsuarios`) to all 5 of these queries — the two count-guards in `usuarios-actions.ts` matter most, the other 3 are display-only but should match for consistency.

- [ ] **Step 9: Run the full suite (must still pass), `tsc --noEmit` clean**, then commit:

```bash
git add src/lib/tramitasign-sync.ts src/lib/usuarios-actions.ts src/lib/controles-db.ts src/lib/gerenciador-db.ts src/lib/audit-db.ts
git commit -m "fix: tramitasign-sync tambem fica fixo na controladora, exclui suporte das contagens de admin"
```
