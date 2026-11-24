# Calculadora de Prazo Fatal — design

## Intenção e por quê

Orlando conta prazo processual no calendário hoje, cria atividades soltas pra
vencimento e pra início da peça, a agenda não mostra o prazo fatal de forma
clara, e qualquer portaria de suspensão de expediente obriga a recontar tudo
na mão. Quer um motor de cálculo confiável (dias úteis/corridos, feriados,
recesso) que vira a fonte única de verdade pra toda data de prazo no
sistema — UI, Íris, e a integração com Publicações — nunca calculado "de
cabeça" em nenhum desses lugares.

## Achado importante do levantamento (muda o alvo da feature)

O conceito de "prazo fatal com alerta" **já existe** na tabela `controles`:
coluna `fatal boolean`, `tipo='prazos'` como um dos tipos permitidos, e a
ferramenta da Íris `criar_controle` (`src/lib/iris-tools.ts:768-842`) já
dispara alerta imediato por WhatsApp quando `fatal=true`. `tarefas_processo`
(a tabela por trás da tela `/dashboard/processos/atividades`) não tem nada
disso. Decisão: o motor de cálculo é um módulo puro, independente de
qualquer tabela — mas a integração de UI/alerta é feita em `controles`, não
num sistema paralelo. Isso corta a maior parte do trabalho de UI que o
documento original presumia (cartão do fatal, selo, alerta) porque já existe.

## Achado que muda o desenho dos feriados (consequência direta do multi-conta)

O projeto virou multi-tenant há poucos dias (banco separado por escritório
locado). Qualquer tabela nova que use o `sql` ambiente já nasce isolada por
conta automaticamente — **não precisa de coluna `escritorio_id`** pra
separar global de local, porque o banco inteiro já É daquele escritório.
"Feriado nacional" vs "feriado local" deixa de ser uma coluna de dono e
passa a ser só uma questão de **quem inseriu a linha**: feriados nacionais
entram via seed (rodado em toda conta ativa, pelo mesmo mecanismo que já
propaga migrations — `paraCadaContaAtiva`/`rodarMigrations`), feriados
locais o próprio escritório adiciona pela tela de Configurações. Mesma
tabela, sem coluna de conta.

## Objetivos

- Toda data de prazo do sistema (UI, Íris, importação de publicação) passa
  pelo mesmo motor — nunca uma segunda implementação de "conta dias".
- Calendário de feriados editável por escritório (nacional + federal +
  estadual + municipal), corrigindo a limitação do concorrente que só
  olha feriado nacional.
- Publicação → prazo deixa de ser só um número exibido na tela e passa a
  realmente criar o `controle` de prazo, com a origem (disponibilização →
  publicação → início) visível.
- Íris cria prazo por comando de texto, sempre chamando o motor.

## Não-objetivos

- Não migrar nada em `tarefas_processo` — essa tabela segue como está,
  fora do escopo desta feature (é alvo da feature "Aba Concluídas", um
  projeto separado).
- Não mexer no sistema de pontuação/gamificação (`registrarPontosConclusao`)
  — prazos em `controles` já não passam por ele hoje, continua assim.
- Sem cálculo automático de carência/decadência — fora de escopo, já era
  roadmap baixo no documento original.

## Restrições encontradas

- Nenhuma lib de data existe no projeto (`date-fns`/`dayjs` — zero
  ocorrências). Todo o projeto usa `Date` nativo. Manter esse padrão —
  não introduzir dependência nova pra isso, o motor é simples o
  suficiente pra não precisar.
- `src/lib/publicacoes-datas.ts` já existe e faz uma versão simplificada
  disso (só feriado nacional fixo, só exibição, nunca persiste nada) —
  vira redundante uma vez que o motor novo existir; será substituído, não
  duplicado (`publicacoes-content.tsx`/`[id]/page.tsx` passam a chamar o
  motor novo).
- `controles` já tem `prazo_interno`, `fatal`, `publicacao_id`,
  `tipo_demanda`, `checklist`, `dados jsonb` — a feature deve aproveitar
  essas colunas, não recriar.
- Vitest já configurado no projeto (pós multi-conta); rodar sempre de um
  caminho `D:\` maiúsculo — bug conhecido de case do Windows quebra a
  partir de `d:\` minúsculo nesse ambiente.
- Toda escrita nova (feriados, controles) usa o `sql` ambiente normal —
  nada de especial pra multi-conta, já funciona por construção.

## Abordagens consideradas

Só uma abordagem real aqui — não há trade-off de arquitetura como no
multi-conta. A única escolha real foi "onde integra" (controles vs.
tarefas_processo vs. um novo conceito), já decidida acima a favor de
`controles`, porque reaproveita o alerta que já existe e evita um segundo
sistema de "isso é importante, avise alguém" rodando em paralelo.

## Desenho

### Motor de cálculo (`src/lib/prazos/calcular-prazo.ts`)

Módulo puro, sem import de `sql`/React/Next. Datas como string `yyyy-mm-dd`
(nunca `Date` com fuso) pra evitar o bug de fuso horário que o próprio
documento original já alertava.

```ts
export interface DiaCalculado {
  data: string; // yyyy-mm-dd
  numero?: number; // só nos dias contados
  tipo: "util" | "fimDeSemana" | "feriado" | "recesso" | "desconsiderado";
}

export interface ResultadoPrazo {
  dataFatal: string;
  motivoProrrogacao?: string;
  dias: DiaCalculado[];
  avisos: string[];
}

export function calcularPrazo(params: {
  inicio: string; // dia 1
  dias: number;
  modo: "uteis" | "corridos";
  suspenderRecesso?: boolean; // default true
  diasDesconsiderados?: string[];
  calendario: { data: string; nome: string }[]; // feriados já resolvidos p/ a conta
}): ResultadoPrazo;

export function calcularLembrete(
  dataFatal: string,
  diasUteisAntes: number,
  hoje: string,
  calendario: { data: string; nome: string }[]
): { dataLembrete: string; aviso?: string };
```

Regras exatas (do documento original, validadas como corretas pelo
próprio Orlando antes de implementar — ver seção "O que fica pro
Orlando confirmar"):

- Dia de início conta como dia 1.
- `uteis`: ignora sábado, domingo, feriado do calendário, recesso 20/12–20/01
  (se `suspenderRecesso`), e dias desconsiderados.
- `corridos`: conta todos, exceto recesso (se ativo) e desconsiderados.
- Se o dia final cair sem expediente, avança pro próximo dia útil e
  preenche `motivoProrrogacao` com o motivo por extenso.
- Aviso fixo quando `modo==='corridos' && suspenderRecesso`: "Prazo do
  INSS e do CRPS não suspende no recesso. Confira se este prazo é de
  processo judicial."
- `calcularLembrete` sempre devolve um dia útil; se cair no passado,
  devolve hoje com aviso.

### Feriados (`feriados` — tabela nova, sem coluna de conta)

```sql
CREATE TABLE feriados (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  data DATE NOT NULL,
  nome TEXT NOT NULL,
  abrangencia TEXT NOT NULL CHECK (abrangencia IN ('nacional','federal','estadual','municipal')),
  uf TEXT,
  municipio TEXT,
  tribunal TEXT,
  origem TEXT NOT NULL DEFAULT 'manual', -- 'seed' | 'manual'
  ativo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

`getCalendario(tribunal?: string): Promise<{data,nome}[]>` em
`src/lib/feriados-db.ts` — lê `feriados WHERE ativo` e filtra por
abrangência/tribunal se informado. Seed de feriados nacionais 2026–2030
roda em `/api/db/migrate` (via `rodarMigrations`, já propaga pra toda
conta ativa — nenhum trabalho extra de multi-conta aqui). Tela em
Configurações pra cada escritório adicionar/remover feriado local —
nunca ativa o perfil "Justiça Federal" (Carnaval/Semana Santa/etc.) por
padrão, mostra a lista pro Orlando aprovar antes.

### Integração com `controles`

Na criação/edição de um `controle` com `tipo='prazos'`: botão "Calcular
prazo" abre painel com os campos do motor, mostra `dataFatal`/avisos ao
vivo, grava em `prazo_interno` (data final) — `fatal` continua sendo a
flag manual que já existe e já dispara o alerta, a calculadora só ajuda
a chegar na data certa, não cria um segundo mecanismo de alerta.
"Ver contagem": calendário com cada dia numerado, clique desconsidera/
reconsidera, recalcula ao vivo.

### Publicação → prazo (correção de recon: já persiste hoje)

Achado novo (não visto no levantamento original): a criação automática
**já existe e já está em produção** —
`CriarPrazoResumoButton` (`src/app/dashboard/publicacoes/[id]/criar-prazo-resumo-button.tsx`)
chama `criarControleComResponsavelDoProcessoAction`
(`src/lib/controles-actions.ts:478`) e cria o `controle` de verdade
sempre que a publicação já tem cliente+processo identificados (sem
isso, cai num link pro formulário manual pré-preenchido). Não é uma
feature nova pra construir — é código que já roda.

O que falta de fato: tanto `src/app/dashboard/publicacoes/[id]/page.tsx:76`
quanto `publicacoes-content.tsx:52` calculam a data que alimenta esse
botão (`prazos.inicio_prazo`/`prazos.prazo_final`) via `calcularPrazos`
— o motor antigo, só com os 8 feriados fixos, sem recesso, sem
calendário por escritório. Troca de motor: os dois call sites passam a
chamar `calcularPrazo` novo com o calendário real da conta
(`getCalendario()`), a mesma regra disponibilização→publicação→início
(cada etapa é 1 dia útil, migrada pro motor novo), suspensão de recesso
ativada por padrão. `publicacoes-datas.ts` é removido depois da troca.
Como a criação automática já está ativa, essa troca pode mudar a data
que chega pronta no botão "Criar prazo" de publicações já existentes —
é exatamente o ponto do checkpoint abaixo, só que o que se decide não é
"ligar ou não a automação" (já está ligada), é "trocar o motor de data
que a alimenta".

### Íris

Nova tool `calcular_e_criar_prazo` (mesmo padrão do `criar_controle`
existente) — chama `calcularPrazo`, nunca calcula data por conta
própria, cria o `controle` do mesmo jeito que o fluxo manual cria.

## O que fica pro Orlando confirmar antes de implementar (ele é advogado, eu não)

- Base legal de cada regra (CPC art. 219/220/224, regra do INSS/CRPS,
  Juizados) — o motor implementa exatamente o que ele validar, não o
  que o concorrente faz "às cegas".
- A lista final de feriados do perfil "Justiça Federal" antes de
  qualquer escritório poder ativá-lo.
- A regra de início de prazo a partir de publicação (disponibilização →
  publicação → início no próximo dia útil) — confirmar antes de trocar
  o motor de data que alimenta o botão "Criar prazo" já existente nas
  publicações (a criação automática em si já está em produção, ver
  achado na seção "Publicação → prazo" acima; o que pede confirmação é
  a regra de contagem que passa a decidir a data).

## O que fica pro builder decidir

- Nome exato dos componentes de UI (painel/modal da calculadora, "ver
  contagem").
- Onde exatamente na tela de criação/edição de `controle` o botão entra.
- Formato exato da seed de feriados 2026–2030 (uma migration por ano ou
  uma só com todas).

## Perfil "Justiça Federal" — lista proposta (não seedada, aguardando aprovação)

A Task 2 seeda só os 8 feriados nacionais fixos já em produção hoje em
`publicacoes-datas.ts` (`FERIADOS_FIXOS`). As datas abaixo são as que um
perfil "Justiça Federal" plausivelmente precisaria, mas nenhuma delas é
seedada nem fica acessível por nenhuma tela ou tool enquanto Orlando não
aprovar a lista explicitamente (ver "O que fica pro Orlando confirmar"
acima) — isto é só o parking lot documentado do Checkpoint B:

- **Carnaval** (segunda e terça) — móvel, depende da Páscoa daquele ano.
- **Quinta e Sexta-feira Santa** — móveis, idem.
- **Corpus Christi** — móvel, idem.

Nenhuma dessas datas é fixa por mês/dia como as 8 nacionais: cada ano
exige calcular ou buscar a data certa (ex: via algoritmo de Páscoa ou
tabela anual oficial do CNJ/TRF) antes de inserir qualquer linha em
`feriados`. Até essa aprovação, a tabela `feriados` não tem nenhuma linha
`abrangencia='federal'`, e nenhum código lê esta lista — ela existe apenas
como registro da investigação, para quando Orlando decidir ativar o
perfil.
