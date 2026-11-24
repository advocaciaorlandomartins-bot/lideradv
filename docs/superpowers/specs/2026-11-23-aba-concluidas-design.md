# Aba "Concluídas" nas Atividades — design

## Intenção e por quê

Hoje, ao concluir uma atividade atrasada, ela simplesmente desaparece da
tela de Atividades (`/dashboard/processos/atividades`) — a consulta já
filtra `status IN ('Pendente','Em andamento')` no SQL. Não existe lugar
pra ver "o que a equipe concluiu" nem "com quantos dias de atraso". Quer
uma aba Concluídas que agrupa por dia de conclusão, pra revisão de
segunda de manhã ou antes de reunião de equipe.

## Achados do levantamento que fixam o desenho

- A tabela certa é `tarefas_processo` (NÃO `controles`, que é o alvo da
  feature separada "Calculadora de Prazo Fatal"). Hoje só tem os status
  `'Pendente'` e `'Concluída'` em uso real (`'Em andamento'` existe no
  código mas nenhuma linha usa ainda).
- `getAtividadesPrazoDetalhe` (`src/lib/processos-db.ts:436-480`) já tem
  exatamente a estrutura de abas que a spec presume (Atrasadas/Hoje/
  Amanhã/Futuras/Sem data) — só falta a aba Concluídas, que precisa de
  um filtro novo e uma consulta que NÃO exclua concluídas.
- `concluida_em`/`concluida_por` não existem — confirmado direto no
  schema do banco real, não só por busca de texto.
- Três funções em `processo-full-actions.ts` já lidam com concluir/
  reabrir: `darBaixaTarefaProcessoAction` (conclui, também avança
  `processos.estagio_producao`), `updateTarefaStatusAction` (setter
  genérico), `reabrirTarefaProcessoAction` (já existe, já faz
  exatamente o que a spec pede pro botão "Reabrir"). As três chamam
  `registrarPontosConclusao`/`reverterPontosConclusao` — qualquer
  mudança aqui tem que continuar chamando essas funções, senão quebra a
  gamificação por pontos que já existe.
- `audit_logs` já registra cada conclusão/reabertura com timestamp real
  (`entidade='tarefa_processo'`, descrição "Deu baixa na tarefa" etc.) —
  é a fonte certa pro backfill (2.2.1 da spec original), melhor que
  `updated_at` (que uma edição não relacionada poderia sujar depois).
- Não existe convenção de "semana de calendário" em nenhum lugar do
  projeto hoje (só janela corrida de 7 dias, ex. `gerenciador-db.ts:354-355`)
  — não tinha como inferir do código, perguntei ao Orlando: **semana
  começa na segunda-feira** (confirmado).
- O padrão de fuso horário já usado no projeto pra "hoje"/janelas de
  data é `(NOW() AT TIME ZONE 'America/Sao_Paulo')::date` — usar o
  mesmo pro "dia da conclusão", não introduzir um segundo padrão.
- Permissão: mesmo padrão já usado (`hasPermission(session,"processos","ver")`,
  `processos_ver_todos`); financeiro usa `hasPermission(session,"financeiro","ver")`/
  `"meu_financeiro"` já calculado como `podeVerFinanceiro` em vários
  lugares — reaproveitar esse boolean, nunca criar um filtro paralelo.
- A ficha de processo (`processo-detail-client.tsx`) hoje mostra
  pendentes e concluídas juntas numa lista só (`isConcluida(t)` na
  linha ~2095) — não existe seção separada ainda, vai ser criada.

## Objetivos

- Concluir atividade atrasada/sem-data tira da lista na hora e manda
  pra Concluídas.
- Concluídas agrupa por dia de conclusão (hoje/ontem/dia da semana),
  com filtro de período (Hoje/Esta semana/Semana passada/Este mês/
  Intervalo) e dias de atraso **congelados** (não recalcula com o
  passar do tempo).
- Desfazer com toast de ~8-10s; reabrir também pela própria aba
  Concluídas (ação já existe como `reabrirTarefaProcessoAction`).
- Nada desaparece: ficha do cliente/processo ganha seção "Concluídas e
  arquivadas" no fim da lista de atividades.
- Permissão idêntica à que já existe hoje — sem caminho novo que possa
  vazar atividade privada/financeira.

## Não-objetivos

- Relatórios exportáveis / metas / bônus por conclusão — fase futura,
  fora de escopo.
- Mudar regra de recorrência de atividades.
- Qualquer coisa em `controles` — feature separada.

## Restrições

- `status = 'concluida'` (minúsculo) aparece em código defensivo
  (`isConcluida`) ao lado de `'Concluída'` — sinal de inconsistência
  histórica de case. Não "corrigir" dados existentes como parte desta
  feature; só garantir que a query nova trata os dois casos do mesmo
  jeito que o código já trata hoje.
- `registrarPontosConclusao`/`reverterPontosConclusao` são invariantes:
  toda conclusão/reabertura nova continua chamando exatamente essas
  funções.
- Multi-conta já está em produção: `tarefas_processo`/`audit_logs` já
  vivem isoladas por conta automaticamente (banco separado por
  escritório) — migração e backfill rodam via `/api/db/migrate`
  (`rodarMigrations`, já propaga pra toda conta ativa). Nenhum trabalho
  extra de isolamento necessário, só não esquecer de rodar a migração
  em todas as contas (o mecanismo já faz isso).

## Desenho

### Dados

```sql
ALTER TABLE tarefas_processo ADD COLUMN IF NOT EXISTS concluida_em TIMESTAMPTZ;
ALTER TABLE tarefas_processo ADD COLUMN IF NOT EXISTS concluida_por UUID REFERENCES usuarios(id);
CREATE INDEX IF NOT EXISTS idx_tarefas_concluida_em ON tarefas_processo (concluida_em DESC);
```

Regra de consistência: `status = 'Concluída'` (ou `'concluida'`, ver
restrição acima) ⇔ `concluida_em IS NOT NULL`. Reabrir limpa
`concluida_em`/`concluida_por`.

**Backfill** (script único, reversível, SQL mostrado antes de aplicar):
pra cada tarefa já concluída sem `concluida_em`, usar nesta ordem:

1. `audit_logs` mais recente com `entidade='tarefa_processo'`,
   `entidade_id=<id>` e descrição de conclusão (`created_at` desse log).
2. Se não achar: `tarefas_processo.updated_at`.
3. Se nem isso: `tarefas_processo.prazo` (data prevista) como último
   recurso — registrar quais linhas usaram esse fallback, pra auditoria
   manual depois se precisar.

### Serviço de conclusão/reabertura

`darBaixaTarefaProcessoAction`/`updateTarefaStatusAction` passam a
gravar `concluida_em = NOW()`, `concluida_por = session.id` quando o
novo status é concluído; `reabrirTarefaProcessoAction` (já existe)
passa a limpar os dois campos também. Nenhuma das três perde a chamada
a `registrarPontosConclusao`/`reverterPontosConclusao` que já fazem.

### Dias de atraso (congelado)

`dias_de_atraso = max(0, dia(concluida_em, America/Sao_Paulo) - dia(prazo))`,
calculado na leitura a partir das duas datas já persistidas — nunca
depende de "hoje", então fica congelado por construção, sem precisar
gravar um valor separado.

### Nova aba + filtros

`FiltroAtividadePrazo` (`processos-db.ts`) ganha `'concluidas'`.
`getAtividadesPrazoDetalhe` pra esse filtro: remove o
`status IN ('Pendente','Em andamento')` e troca por
`status IN ('Concluída','concluida')`, ordena por `concluida_em DESC`,
com filtro de período aplicado sobre `concluida_em` (nunca sobre
`prazo`). Página agrupa por dia (cabeçalhos "Concluídas hoje" /
"Concluídas ontem" / dia da semana por extenso + dd/mm, ano se não for
o corrente) e mostra os botões de período (semana = segunda a domingo,
conforme confirmado).

### Toast de desfazer

Ao concluir: toast com botão Desfazer (~8-10s) que chama
`reabrirTarefaProcessoAction` direto — reaproveita a ação que já existe,
não cria um caminho novo.

### Ficha de cliente/processo

`processo-detail-client.tsx`: nova seção "Concluídas e arquivadas" no
fim da lista, mostrando dias de atraso; a lista de pendentes
(`isConcluida(t)` atual) para de misturar concluídas junto.

## O que fica pro Orlando confirmar

- Nada de legal aqui (diferente da calculadora de prazo) — só uma
  checagem de produto antes da Tarefa 5 do plano: confirmar que o toast
  de desfazer deve valer também pra conclusão em lote, se/quando essa
  tela tiver ação em lote (hoje não tem, então isso só importa se for
  adicionado depois).

## O que fica pro builder decidir

- Nome exato dos componentes novos (badge, toast, cabeçalho de grupo).
- Se o agrupamento por dia é feito em SQL (`GROUP BY`) ou em memória
  depois da query — qualquer um é aceitável, a query já devolve pouco
  volume por filtro de período.
