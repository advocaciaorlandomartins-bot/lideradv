"use server";

import crypto from "crypto";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import sql, { comConta } from "./db";
import { buscarContaControladora, buscarContaPorSlug } from "./contas-db";
import { createSession, destroySession, getSession } from "./session";
import { resolvePermissoes } from "./permissoes";
import { logAction } from "./audit";
import { enviarEmailResetSenha } from "./email";
import {
  registroRateLimitExcedido,
  loginRateLimitExcedido,
  registrarLoginFalho,
} from "./rate-limit";

export type LoginState = { error: string } | null;

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(input: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts[0] === "scrypt" && parts.length === 3) {
    const [, salt, hash] = parts;
    try {
      const check = crypto.scryptSync(input, salt, 64).toString("hex");
      return crypto.timingSafeEqual(
        Buffer.from(hash, "hex"),
        Buffer.from(check, "hex")
      );
    } catch {
      return false;
    }
  }
  // Legacy sha256 — aceito mas migrado automaticamente no login
  if (parts[0] === "sha256" && parts.length === 3) {
    const [, salt, hash] = parts;
    const check = crypto
      .createHash("sha256")
      .update(input + salt)
      .digest("hex");
    try {
      const checkBuf = Buffer.from(check, "hex");
      const hashBuf = Buffer.from(hash, "hex");
      return (
        checkBuf.length === hashBuf.length &&
        crypto.timingSafeEqual(checkBuf, hashBuf)
      );
    } catch {
      return false;
    }
  }
  return false;
}

export async function loginAction(
  _prevState: LoginState,
  formData: FormData
): Promise<LoginState> {
  const login = ((formData.get("login") as string | null) ?? "")
    .trim()
    .toLowerCase();
  const senha = (formData.get("senha") as string | null) ?? "";

  if (!login || !senha) {
    return { error: "Preencha o login e a senha para continuar." };
  }

  // Resolve a conta (escritório) ANTES de qualquer acesso a `sql` (ambient)
  // — inclusive o rate limit abaixo, que já consulta o banco. Sem slug
  // (caminho atual de /login, intocado até a Task 6 adicionar a rota com
  // slug), sempre cai na conta controladora: o próprio Orlando. Erro
  // genérico aqui — nunca revela se um slug existe, mesma postura que o
  // restante desta função já tem para senha incorreta.
  const slug = ((formData.get("slug") as string | null) ?? "")
    .trim()
    .toLowerCase();
  const conta = slug
    ? await buscarContaPorSlug(slug)
    : await buscarContaControladora();

  if (!conta || !conta.ativo) {
    return { error: "Login ou senha incorretos." };
  }

  return comConta(conta.id, async () => {
    const hdrs = await headers();
    const ip =
      hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      hdrs.get("x-real-ip") ||
      null;

    if (await loginRateLimitExcedido(login, ip)) {
      return {
        error: "Muitas tentativas de login. Tente novamente em alguns minutos.",
      };
    }

    const rows = await sql`
      SELECT id::text, login, nome, categoria, senha_hash, ativo, validade, permissoes, e_suporte
      FROM usuarios
      WHERE login = ${login}
      LIMIT 1
    `;

    const user = rows[0];

    if (!user) {
      await registrarLoginFalho(login, ip);
      return { error: "Login ou senha incorretos." };
    }

    // Achado C2 da revisão final do branch inteiro: o usuário sintético de
    // suporte (e_suporte=true, criado em route.ts/criarUsuariosIniciais)
    // agora nasce ativo=true — necessário pra "entrar como" (Task 12) emitir
    // uma sessão que a checagem real de getSession() (session.ts) aceite.
    // Sem este bloco, ativo=true bastaria pra esse usuário logar pela tela
    // normal se alguém algum dia adivinhasse a senha aleatória de 32 bytes
    // (nunca devolvida nem guardada em texto puro — ver hashSenhaAleatoria
    // em route.ts). Esta checagem é INDEPENDENTE dessa senha ser
    // inadivinhável, não um substituto dela: defesa em profundidade, mesmo
    // padrão já usado no resto deste arquivo. Roda ANTES da checagem de
    // ativo/validade/senha — bloqueia incondicionalmente, não só quando a
    // senha estaria certa.
    if (user.e_suporte) {
      await registrarLoginFalho(login, ip);
      return { error: "Login ou senha incorretos." };
    }

    if (!user.ativo)
      return { error: "Usuário inativo. Contate o administrador." };

    if (user.validade) {
      const exp = new Date(String(user.validade));
      exp.setHours(23, 59, 59, 999);
      if (exp < new Date()) {
        return { error: "Acesso expirado. Contate o administrador." };
      }
    }

    if (!verifyPassword(senha, String(user.senha_hash))) {
      await registrarLoginFalho(login, ip);
      return { error: "Login ou senha incorretos." };
    }

    // Migração transparente sha256 → scrypt no próximo login
    const updates: Promise<unknown>[] = [
      sql`UPDATE usuarios SET ultimo_acesso = NOW() WHERE id = ${String(user.id)}::uuid`,
    ];
    if (String(user.senha_hash).startsWith("sha256:")) {
      updates.push(
        sql`UPDATE usuarios SET senha_hash = ${hashPassword(senha)} WHERE id = ${String(user.id)}::uuid`
      );
    }
    await Promise.all(updates);

    const permissoes = resolvePermissoes(
      String(user.categoria),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (user.permissoes as any) ?? null
    );

    await createSession({
      id: String(user.id),
      login: String(user.login),
      nome: String(user.nome ?? user.login),
      categoria: String(user.categoria),
      permissoes,
      contaId: conta.id,
    });

    await logAction({
      acao: "login",
      entidade: "usuario",
      descricao: `Login realizado — ${login}`,
      _login: login,
      _cat: String(user.categoria),
    });

    redirect("/dashboard");
  });
}

export async function logoutAction(): Promise<void> {
  const session = await getSession();
  await destroySession();
  await logAction({
    acao: "logout",
    entidade: "usuario",
    descricao: `Logout — ${session?.login ?? "usuário"}`,
    _login: session?.login ?? "sistema",
    _cat: session?.categoria,
  });
  redirect("/login");
}

export type RegisterState =
  | { error: string }
  | { success: true; pendingApproval: true }
  | null;

export async function registerAction(
  _prevState: RegisterState,
  formData: FormData
): Promise<RegisterState> {
  // Resolve a conta (escritório) ANTES de qualquer acesso a `sql` (ambient)
  // — mesmo padrão e mesmo motivo de loginAction (Task 6): sem isso, TODO
  // cadastro público anônimo, em QUALQUER escritório (inclusive o do
  // próprio Orlando, via /registro sem slug), caía num `sql` ambiente sem
  // nada pra resolver e lançava uma exceção não tratada — mesma classe de
  // bug já achada e corrigida 3 vezes antes neste projeto (ver loginAction,
  // requestPasswordResetAction, resetPasswordAction). Slug explícito no
  // formData identifica o escritório; sem slug, cai na conta controladora.
  const slug = ((formData.get("slug") as string | null) ?? "")
    .trim()
    .toLowerCase();
  const conta = slug
    ? await buscarContaPorSlug(slug)
    : await buscarContaControladora();

  // Erro genérico — nunca revela se um slug existe, mesma postura que o
  // restante deste arquivo já tem para login/senha incorretos.
  if (!conta || !conta.ativo) {
    return { error: "Não foi possível completar o cadastro." };
  }

  return comConta(conta.id, async () => {
    // Rate limit por IP: máx 5 cadastros por IP em 24h
    const hdrs = await headers();
    const ip =
      hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      hdrs.get("x-real-ip") ||
      "unknown";
    if (await registroRateLimitExcedido(ip)) {
      return {
        error: "Muitas tentativas de cadastro. Tente novamente em 24 horas.",
      };
    }

    const name = ((formData.get("name") as string | null) ?? "").trim();
    const email = ((formData.get("email") as string | null) ?? "").trim();
    const oabEstado = (formData.get("oab_estado") as string | null) ?? "";
    const oabNumero = (
      (formData.get("oab_numero") as string | null) ?? ""
    ).trim();
    const password = (formData.get("password") as string | null) ?? "";
    const confirmPassword =
      (formData.get("confirm_password") as string | null) ?? "";

    if (
      !name ||
      !email ||
      !oabEstado ||
      !oabNumero ||
      !password ||
      !confirmPassword
    ) {
      return { error: "Preencha todos os campos obrigatórios." };
    }

    if (name.trim().split(/\s+/).length < 2) {
      return { error: "Informe nome e sobrenome." };
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return { error: "Informe um e-mail válido." };
    }

    if (!/^\d{4,6}$/.test(oabNumero)) {
      return { error: "O número da OAB deve ter entre 4 e 6 dígitos." };
    }

    if (password.length < 8) {
      return { error: "A senha deve ter pelo menos 8 caracteres." };
    }

    if (password !== confirmPassword) {
      return { error: "As senhas não coincidem." };
    }

    const login = email.toLowerCase();
    const senhaHash = hashPassword(password);

    try {
      // Conta criada inativa (ativo = false) e SEM sessão automática: o
      // cadastro público não pode mais conceder acesso imediato ao sistema
      // (era possível ler/editar clientes, processos, CRM e financeiro reais
      // em segundos, já que o banco é single-tenant). Um administrador
      // precisa ativar a conta manualmente em Usuários antes do primeiro
      // login — loginAction já rejeita ativo = false.
      await sql`
        INSERT INTO usuarios (login, nome, senha_hash, categoria, ativo)
        VALUES (${login}, ${name}, ${senhaHash}, 'Advogado(a)', false)
        RETURNING id::text, login, categoria
      `;
      await logAction({
        acao: "criar",
        entidade: "usuario",
        descricao: `Cadastro público recebido, aguardando aprovação — ${login}`,
        _login: login,
        _cat: "Advogado(a)",
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("unique") || msg.includes("duplicate")) {
        return { error: "Este e-mail já está cadastrado." };
      }
      console.error("registerAction:", err);
      return { error: "Erro ao criar conta. Tente novamente." };
    }

    return { success: true, pendingApproval: true };
  });
}

export type ResetRequestState = { error: string } | { success: true } | null;

export async function requestPasswordResetAction(
  _prevState: ResetRequestState,
  formData: FormData
): Promise<ResetRequestState> {
  const email = ((formData.get("email") as string | null) ?? "")
    .trim()
    .toLowerCase();

  if (!email) return { error: "Informe o e-mail cadastrado." };

  // Mesma resolução de conta de loginAction/registerAction — sem isso, todo
  // pedido de recuperação de senha, em qualquer escritório, caía num `sql`
  // ambiente sem nada pra resolver e lançava uma exceção não tratada.
  const slug = ((formData.get("slug") as string | null) ?? "")
    .trim()
    .toLowerCase();
  const conta = slug
    ? await buscarContaPorSlug(slug)
    : await buscarContaControladora();

  // Sem conta resolvida não há usuário nenhum pra procurar — termina aqui
  // como sucesso, pela mesma razão de não revelar nada (ver comentário
  // abaixo sobre o e-mail): um slug inválido não pode ser diferenciável de
  // um e-mail não cadastrado.
  if (!conta || !conta.ativo) return { success: true };

  return comConta(conta.id, async () => {
    const rows = await sql`
      SELECT id::text, login, ativo FROM usuarios WHERE login = ${email} LIMIT 1
    `;

    // Não revela se o e-mail existe (segurança)
    if (!rows[0] || !rows[0].ativo) return { success: true };

    const userId = String(rows[0].id);
    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hora

    await sql`DELETE FROM password_reset_tokens WHERE usuario_id = ${userId}::uuid`;
    await sql`
      INSERT INTO password_reset_tokens (token, usuario_id, expires_at)
      VALUES (${token}, ${userId}::uuid, ${expiresAt.toISOString()})
    `;

    const baseUrl =
      process.env.NEXT_PUBLIC_BASE_URL ?? "https://lideradv.vercel.app";
    // Toda conta tem um slug real (até a controladora, cadastrada na
    // Task 5) — por isso o link sempre carrega o slug, sem o caso "sem
    // slug" que /login tem (lá, ausência de slug tem um significado
    // próprio: cai na controladora por padrão).
    const resetUrl = `${baseUrl}/reset-senha/${conta.slug}?token=${token}`;

    // Sem try/catch aqui, uma falha de envio (rate limit do provedor, domínio
    // não verificado, etc.) derrubava a Server Action com uma exceção não
    // tratada — diferente do branch de e-mail inexistente acima, que sempre
    // retorna { success: true } cedo. Isso criava um canal lateral: e-mail
    // inexistente → tela de sucesso; e-mail existente com envio falho → tela
    // de erro genérica do Next.js. Ambos os casos agora terminam no mesmo
    // { success: true }, preservando a garantia de não revelar se o e-mail existe.
    try {
      await enviarEmailResetSenha({ para: email, resetUrl });
    } catch (err) {
      console.error("requestPasswordResetAction: falha ao enviar e-mail:", err);
    }

    return { success: true };
  });
}

export type ResetPasswordState = { error: string } | { success: true } | null;

export async function resetPasswordAction(
  _prevState: ResetPasswordState,
  formData: FormData
): Promise<ResetPasswordState> {
  const token = ((formData.get("token") as string | null) ?? "").trim();
  const senha = (formData.get("senha") as string | null) ?? "";
  const confirmar = (formData.get("confirmar") as string | null) ?? "";

  if (!token) return { error: "Token inválido." };
  if (senha.length < 8)
    return { error: "A senha deve ter pelo menos 8 caracteres." };
  if (senha !== confirmar) return { error: "As senhas não coincidem." };

  // Mesma resolução de conta das outras três Server Actions acima — o slug
  // vem do segmento da própria URL de /reset-senha/<slug> que
  // requestPasswordResetAction gerou (ResetSenhaForm repassa como campo
  // oculto). Sem slug, cai na controladora — cobre qualquer link antigo já
  // enviado antes desta mudança, que apontava pra /reset-senha sem slug.
  const slug = ((formData.get("slug") as string | null) ?? "")
    .trim()
    .toLowerCase();
  const conta = slug
    ? await buscarContaPorSlug(slug)
    : await buscarContaControladora();

  // Mesma mensagem genérica já usada abaixo pra token não encontrado — um
  // slug inválido não pode ser diferenciável de um token inválido.
  if (!conta || !conta.ativo) {
    return { error: "Link inválido ou já utilizado." };
  }

  return comConta(conta.id, async () => {
    const rows = await sql`
      SELECT t.usuario_id::text, t.expires_at, t.used
      FROM password_reset_tokens t
      WHERE t.token = ${token}
      LIMIT 1
    `;

    const tokenRow = rows[0];
    if (!tokenRow) return { error: "Link inválido ou já utilizado." };
    if (tokenRow.used)
      return { error: "Este link já foi utilizado. Solicite um novo." };
    if (new Date(String(tokenRow.expires_at)) < new Date())
      return { error: "Link expirado. Solicite um novo." };

    const userId = String(tokenRow.usuario_id);
    const senhaHash = hashPassword(senha);

    await sql`UPDATE usuarios SET senha_hash = ${senhaHash} WHERE id = ${userId}::uuid`;
    await sql`UPDATE password_reset_tokens SET used = TRUE WHERE token = ${token}`;

    await logAction({
      acao: "editar",
      entidade: "usuario",
      descricao: `Senha redefinida via link de recuperação`,
      _login: userId,
      _cat: "sistema",
    });

    // Sempre com o slug (até a controladora tem um real) — redirecionar
    // pra /login sem slug faria loginAction cair de volta na controladora
    // por padrão, quebrando o login de quem acabou de redefinir a senha
    // de uma conta locatária.
    redirect(`/login/${conta.slug}?redefinido=1`);
  });
}
