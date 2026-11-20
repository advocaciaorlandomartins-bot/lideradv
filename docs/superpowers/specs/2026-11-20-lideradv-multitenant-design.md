# LiderAdv multi-conta (locação) — banco por escritório

## Intenção e por quê

Orlando vai passar a alugar o LiderAdv (não só o PrevBot) para outros
escritórios de advocacia. Já existe pelo menos um escritório esperando
para contratar o LiderAdv completo (não o modo "só webhook de lead" que
o PrevBot já suporta hoje). Hoje o LiderAdv não tem NENHUM conceito de
"mais de um escritório": é um sistema de gestão jurídica single-tenant,
com 68 tabelas e 108 rotas de API que tratam o banco inteiro como se
houvesse apenas o escritório do Orlando. Esse design prepara o sistema
para servir vários escritórios, cada um só vendo seus próprios dados.

O dado em jogo é sensível por natureza — clientes reais, processos,
documentos, às vezes dados de saúde (casos de benefício) — sob sigilo
profissional (OAB) e LGPD. Esse projeto já teve, no passado, bugs reais
de autorização corrigidos (consulta que esquecia de checar permissão).
Isso pesou na escolha de abordagem abaixo.

## Objetivos

- Cada escritório locado só acessa seus próprios dados — nunca os de
  outro escritório, nem por acidente de código.
- O escritório do próprio Orlando continua funcionando exatamente como
  hoje, sem interrupção, sem precisar trocar URL de login nem perder
  dado.
- Toda atualização de schema/código feita para o sistema (migrations)
  se propaga para TODOS os escritórios automaticamente — não só pro do
  Orlando.
- Orlando consegue criar um escritório novo, ver status de saúde, e
  "entrar como" aquele escritório pra suporte — mesmo padrão que já
  existe no painel admin do PrevBot.
- A integração com o PrevBot (hoje usa UMA chave global de API) passa a
  ter uma chave por escritório, cada uma resolvendo pro banco certo.

## Não-objetivos

- Self-service signup (escritório se cadastrar sozinho sem o Orlando).
  Hoje o modelo de negócio é venda/onboarding manual — mantém assim.
- Cobrança/billing automatizado. Fora de escopo deste design.
- Mudar o modelo de permissões por papel (`permissoes.ts` / categorias)
  — isso já funciona por escritório e não precisa mudar.
- Migrar o escritório do Orlando para um banco novo. Ele continua no
  banco que já está em produção hoje.

## Anti-objetivos (o que seria falha mesmo "funcionando")

- Qualquer consulta que precise se lembrar manualmente de filtrar por
  escritório em meio a centenas de lugares. Já vimos essa classe de bug
  acontecer neste projeto.
- Qualquer vazamento, mesmo que só leitura, de metadado (nome de
  cliente, CPF, etc.) de um escritório pro painel/log de outro.
- Depender de um redeploy do Vercel para cada escritório novo.

## Restrições encontradas no código atual

- `src/lib/db.ts` exporta um client Neon (`sql`) único, montado uma vez
  no carregamento do módulo a partir de `DATABASE_URL`. **162 arquivos**
  importam esse `sql` diretamente.
- `src/lib/session.ts` tem `getSession()`, já chamado de ~200 lugares
  (comentário no próprio código confirma), e já é o único ponto onde a
  identidade é resolvida fresca a cada chamada. Isso é uma base ótima
  pra conectar o banco certo sem editar os ~200 call sites.
- `src/lib/auth-actions.ts` (`loginAction`) autentica contra a tabela
  `usuarios` (login + senha_hash + categoria + permissoes) usando uma
  busca direta por `login` — sem nenhum conceito de "de qual escritório
  é esse login".
- `src/app/api/integracoes/auth/token/route.ts` emite um token (HMAC,
  30 dias) validado contra uma única `PREVBOT_API_KEY` global, resolve
  um `colaborador_id` dentro do banco único.
- `src/app/api/db/migrate/route.ts` é uma lista crescente e manual de
  `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` idempotentes, disparada à
  mão por um admin depois de cada deploy, contra o `sql` único.
- O Neon (banco usado hoje) suporta branching nativo — criar um branch
  novo (cópia completa de schema, e opcionalmente dados, em segundos,
  armazenamento copy-on-write) via API. É o mecanismo recomendado pelo
  próprio Neon para exatamente este caso: banco por tenant.

## Abordagens consideradas

**A — Filtro `conta_id` em cada consulta** (adicionar a coluna em cada
tabela, `WHERE conta_id = X` em cada uma das centenas de consultas
espalhadas pelas 108 rotas). Mais barato de iniciar, mas o risco real é
que uma única consulta esquecida vaza dado de um escritório pro outro —
e esse projeto já teve exatamente essa classe de bug.

**B — Mesma coisa, mas forçada por acesso único por tabela** (funções
tipo `clientesDaConta(contaId)` em vez de SQL cru espalhado). Reduz o
risco de A, mas ainda é um único banco: uma falha de isolamento lógico
ainda alcança todo mundo.

**C — Banco Postgres (branch Neon) separado por escritório.** Elimina a
classe de bug inteira: não existe consulta que _possa_ alcançar dois
escritórios ao mesmo tempo, porque cada escritório nunca está na mesma
conexão/banco que outro. Custo: criar e manter um banco por cliente
(barato e rápido via branching do Neon) e um provisionamento um pouco
mais manual.

**Escolhida: C**, confirmada com o Orlando. Poucos escritórios locados
(não é escala de "SaaS com milhares de contas") torna o isolamento
físico a opção com melhor relação risco/esforço — e corta o risco pela
raiz em vez de depender de disciplina de código em 108 arquivos.

## Desenho

### Banco de controle (novo, separado)

Um banco Postgres NOVO e minúsculo, separado de tudo — nem do Orlando,
nem de nenhum escritório locado — guarda só:

```sql
CREATE TABLE contas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,            -- ex: "orlando", "silva-advogados"
  nome TEXT NOT NULL,
  database_url_enc TEXT NOT NULL,       -- AES-256-GCM, chave só em env
  ativo BOOLEAN DEFAULT true,
  e_conta_controladora BOOLEAN DEFAULT false, -- true só pro Orlando
  prevbot_api_key_hash TEXT,             -- hash da chave que o PrevBot envia
  created_at TIMESTAMPTZ DEFAULT NOW()
);
```

Esse é o único lugar do sistema onde strings de conexão de MÚLTIPLOS
escritórios convivem — por isso fica isolado em seu próprio banco, só
acessível por um punhado de rotas internas (login, resolução de sessão,
auth de integração, provisionamento/migração), nunca por rota alguma
voltada a usuário final de um escritório.

`database_url_enc`: criptografado com AES-256-GCM, chave vinda de uma
env var nova (`CONTAS_ENCRYPTION_KEY`, 32 bytes, nunca no banco, nunca
logada). Decifrada só em memória no momento de abrir a conexão.

### Resolução do banco certo por request — sem editar 162 arquivos

`src/lib/db.ts` deixa de exportar um `sql` fixo. Em vez disso, expõe uma
função que lê a conta atual de um contexto por-request (Node
`AsyncLocalStorage`), populado em exatamente dois pontos de entrada já
existentes:

1. `getSession()` (`src/lib/session.ts`) — depois de validar o cookie,
   lê `contaId` do payload assinado, busca a connection string
   (decifrada) no banco de controle, monta/cacheia um client Neon pra
   aquela conta, e guarda no `AsyncLocalStorage` antes de seguir com a
   lógica atual (que não muda).
2. `getIntegracoesAuth()` (`src/lib/integracoes-jwt.ts`) — o token
   emitido por `/api/integracoes/auth/token` passa a carregar `contaId`
   também; ao validar o token, resolve e guarda o client da mesma forma.

Os 162 arquivos que hoje fazem `import sql from "@/lib/db"` continuam
exatamente iguais — `sql` passa a ser a função que lê do contexto atual
em vez de uma constante fixa. Rotas que tentarem usar `sql` fora de um
desses dois chokepoints (não deveria existir nenhuma hoje, mas o código
deve garantir isso) recebem um erro claro, não um banco errado por
acidente.

### Login por escritório

Login passa a precisar saber qual escritório, antes de poder validar
senha (a tabela `usuarios` com a senha mora dentro do banco de CADA
escritório, não no banco de controle). Resolvido com um slug na URL de
login: `/entrar/[slug]`. Sem slug (`/entrar`, a URL que o Orlando já usa
hoje), cai na conta marcada `e_conta_controladora = true` — ele não
precisa trocar bookmark nem hábito nenhum.

Fluxo: resolve `contas` pelo slug → decifra `database_url` → abre o
client daquela conta → roda a MESMA query que `loginAction` já faz hoje
contra `usuarios`, sem mudar a lógica de verificação de senha. Sucesso:
grava `contaId` (junto com `id`/`login`/`exp` que já existem) no cookie
assinado — mesma assinatura HMAC que já existe.

### Integração PrevBot por escritório

Cada conta ganha sua própria chave de integração (substituindo a
`PREVBOT_API_KEY` global única). `/api/integracoes/auth/token` passa a:
achar a conta pelo hash da chave recebida (busca no banco de controle,
não mais `timingSafeEqual` contra uma env var só), abrir o banco daquela
conta, validar `colaborador_id` nela, e emitir o token já com `contaId`
embutido — as demais rotas de integração (`agenda`, `colaboradores`,
`prevbot`, etc.) não mudam a lógica, só passam a resolver o banco certo
via `getIntegracoesAuth()` (chokepoint 2 acima).

### Provisionar um escritório novo

1. Orlando cria a conta num painel admin novo (mesmo padrão do painel
   admin do PrevBot: nome, slug, plano).
2. Sistema cria um branch Neon novo a partir de um branch-molde dedicado
   (schema migrado, SEM dado de cliente nenhum — nunca a partir do
   branch de produção do Orlando, pra nunca copiar dado real de cliente
   pra conta nova) via API do Neon.
3. Connection string do branch novo entra cifrada em `contas`.
4. Roda a lista de migrations (ver abaixo) contra o banco novo.
5. Cria o usuário inicial (`usuarios`, categoria Administrador) pro
   dono do escritório novo, com senha temporária ou link de definição.

### Migrations propagam pra todo mundo

`/api/db/migrate` passa a: buscar todas as `contas` ativas no banco de
controle, e pra CADA uma, abrir o client dela e rodar a mesma lista de
statements idempotentes que já existe hoje (não precisa reescrever a
lista — ela já é feita de `ADD COLUMN IF NOT EXISTS` e afins). Continua
restrito a admin, mas só da conta controladora (Orlando), não de
qualquer admin de qualquer escritório locado.

### Rotas que hoje não passam por nenhum dos dois chokepoints

Revisão independente encontrou 12 rotas que hoje usam `sql` direto sem
passar por `getSession()` nem por `getIntegracoesAuth()` — a afirmação
original deste doc de que só existem "dois pontos de entrada" estava
incompleta. São de dois tipos:

- **9 rotas de cron** (`lembretes`, `prazos`, `legislacao-sync`,
  `publicacoes`, `prevbot-retries`, `alertas-colaborador`,
  `orquestrador`, `limpeza`, `atualizacoes-legais`) — autenticam com um
  `CRON_SECRET` único, disparadas por agendador, sem nenhum `contaId`.
  **Decisão: entram no escopo do v1**, usando o mesmo padrão já usado
  em `/api/db/migrate` — buscar todas as `contas` ativas e rodar a
  mesma lógica de hoje pra cada uma, dentro do contexto daquela conta.
  É mecânico (a lógica de cada cron não muda, só passa a rodar N vezes
  em vez de 1) e importante: lembrete de prazo processual é exatamente
  o tipo de coisa que não pode ficar só no escritório do Orlando.
- **3 webhooks de sistema externo** (TramitaSign assinatura/publicações,
  e-mail inbound) — quem dispara é um terceiro (TramitaSign, provedor
  de e-mail), não o próprio LiderAdv, e o payload que ele manda hoje não
  carrega `contaId` nenhum porque nunca precisou. **Decisão: ficam
  pinados na conta controladora (só o Orlando) no v1** — fora de
  escopo. Pra funcionar por escritório locado, cada um precisaria de
  identidade própria no sistema externo (TramitaSign: conta própria por
  escritório; e-mail: endereço/domínio de recebimento próprio por
  escritório) — produto novo, não só código, então fica pra quando um
  escritório locado pedir essa integração especificamente.

### Caminho de bootstrap (antes de existir sessão)

`loginAction` (`src/lib/auth-actions.ts`) e `POST
/api/integracoes/auth/token` rodam ANTES de qualquer identidade existir
— são o próprio mecanismo que estabelece `contaId` pela primeira vez
(por slug, ou por hash da chave de integração), então não podem
depender de `getSession()`/`getIntegracoesAuth()` pra saber qual conta
usar. São uma terceira categoria, explícita: usam um client dedicado do
banco de controle pra resolver a conta, e então populam o mesmo
`AsyncLocalStorage` manualmente antes de chamar a lógica que já existe
hoje (que não muda). Único lugar, junto com o banco de controle em si,
que toca mais de uma conta na mesma execução — por isso a validação ali
(hash da chave, rate limit de login) precisa continuar sólida.

### "Entrar como" — de quem é a sessão

O cookie de sessão de uma conta só é válido se `id` existir na tabela
`usuarios` DAQUELA conta — o `id` do próprio Orlando não existe dentro
do banco de um escritório locado. Provisionar uma conta nova cria,
além do usuário Administrador do dono, um segundo usuário sintético de
suporte (`usuarios.e_suporte = true`, categoria Administrador, sem
senha utilizável por login normal). "Entrar como" emite sessão pra esse
usuário sintético, não pra nenhum usuário real daquele escritório — toda
ação de suporte do Orlando fica no `audit_logs` atribuída a "Suporte
LiderAdv" daquela conta, nunca confundida com ação de alguém da equipe
do cliente.

### Painel admin (novo)

Espelha o que já existe no PrevBot: listar escritórios, criar escritório
novo (fluxo acima), ver saúde básica (login ok, contagem de
colaboradores/clientes), desativar, "entrar como" (emitir sessão com
aquele `contaId` sem senha, por tempo curto).

## O que fica pro builder decidir

- Biblioteca/forma exata de cifrar `database_url_enc` (Node `crypto`
  nativo com AES-256-GCM é suficiente e já é o padrão usado neste
  projeto para outras coisas sensíveis).
- Forma exata de cachear o client Neon por conta dentro do
  `AsyncLocalStorage` (por request é suficiente; não precisa de pool
  cross-request).
- UI exata do painel admin novo — pode reaproveitar componentes que já
  existem no painel atual.
- Nome exato do branch-molde no Neon e onde documentar como recriá-lo.
- Se o Neon precisa de um projeto/plano diferente para suportar N
  branches ativos simultaneamente — decisão de infra/custo do Orlando,
  não de código.

## O que NÃO fica pro builder decidir (já decidido aqui)

- Abordagem é C (banco por escritório), não A nem B.
- Banco de controle é separado, nunca dentro do banco de um escritório.
- Login por slug na URL, sem slug cai na conta controladora.
- Os 162 arquivos que usam `sql` hoje não são editados individualmente.
