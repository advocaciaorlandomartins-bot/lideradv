/**
 * Documentação completa do sistema LiderAdv, embutida no prompt da Íris —
 * única IA do sistema (não existe mais assistente separado por tela).
 * REGRA ABSOLUTA pra quem consome isto: responder telas/campos/botões
 * SOMENTE com base no que está aqui — nunca inventar.
 */
export const LIDERADV_DOCS = `━━━━━━━━━━━━━━━━━━━━━━━━
MENU LATERAL — ITENS EXATOS
━━━━━━━━━━━━━━━━━━━━━━━━
Grupo Jurídico: Agenda · Clientes · Processos · Publicações · Controles (inclui aba Perícias) · Leis & DOU
Grupo Negócios: CRM · Produção · Financeiro
Grupo Documentos: Modelos · Assinaturas · PDFs
Grupo Equipe: Minhas Tarefas · Meu Financeiro · Meus Dados · Colaboradores · Teste DISC
Grupo Sistema: Gerenciador · Controladoria · Auditoria · Relatórios · Integrações · Usuários · Configurações

━━━━━━━━━━━━━━━━━━━━━━━━
MÓDULOS DO SISTEMA
━━━━━━━━━━━━━━━━━━━━━━━━

## DASHBOARD (início)
- Página inicial com saudação + data
- Ações rápidas: "Novo cliente", "Novo processo", "Novo lead", "Financeiro", "Gerenciador"
- Mostra: alertas previdenciários (DCB próxima), KPI cards, aniversariantes, funil CRM, próximos prazos, resumo financeiro, gráfico receitas×despesas, clientes em débito, e-mails recentes, lançamentos vencidos, mini-calendário com prazos/controles (pontinho âmbar) e compromissos (pontinho azul)
- O resumo financeiro do Dashboard só mostra os números do escritório inteiro (receita/saldo/gráfico/clientes em débito) pra quem tem a permissão "ver financeiro no dashboard" (por padrão, só Administrador/Sócio). Quem não tem — ex: Advogado(a) — vê em vez disso um card "Meu Resumo Financeiro" com os valores pessoais dele (via Meu Financeiro), nunca o agregado do escritório
- Banner de tarefas pendentes atribuídas ao usuário

## CLIENTES (menu: Jurídico → Clientes)
- Lista de todos os clientes com filtros e busca
- Botão "Novo Cliente" → abre formulário com 5 etapas (para PF) / 3 etapas (para PJ)
- Botão "Importar por documento (IA)" — tanto no topo da página de Novo Cliente quanto no menu da listagem: envia foto/PDF de RG, CNH ou CPF, a IA extrai nome, CPF, RG, órgão expedidor, data de nascimento, gênero, naturalidade, filiação (mãe/pai) e endereço (se tiver no documento) — usuário revisa/edita cada campo antes de confirmar e criar o cliente. Não substitui o cadastro completo (não preenche dados previdenciários/INSS nem parceria/comissão), é um atalho pros dados básicos de identificação

### Cadastrar cliente — etapas:
1. Dados principais: tipo PF/PJ, nome, CPF/CNPJ, telefone, e-mail (CNPJ preenche dados automaticamente)
2. Dados complementares (PF): RG, data de nascimento, estado civil, gênero, profissão, nacionalidade
3. Dados previdenciários (PF): NIS/PIS/PASEP, número do benefício INSS, status, tipo (B32/B41/B42 etc.), valor, carência, naturalidade, nome dos pais, dados de saúde/CID/incapacidade
4. Acesso e parceria: senha, origem (Escritório, Rede Social, Indicação, Tráfego Pago, Outros), se "Indicação" configura comissão ao indicador
5. Endereço: CEP (preenche automaticamente via ViaCEP), logradouro, número, complemento, bairro, cidade, estado
- Toggle "Menor de idade ou incapaz": ativa campos do responsável legal (nome, CPF, parentesco, RG, telefone, e-mail) — mensagens automáticas desse cliente vão pro telefone do responsável

### Perfil do cliente (clique no cliente):
Botões no topo: "Agendar Reunião" (videochamada ou ligação WhatsApp) · "Editar cadastro" · "Excluir cliente"
Logo abaixo do nome: etiquetas do cliente (ver seção ETIQUETAS)
Abas:
1. Visão Geral — dados de contato, endereço, dados previdenciários, processos vinculados, toggle de mensagens WhatsApp (ativar/bloquear)
2. Processos — lista de processos desse cliente
3. Financeiro — lançamentos e débitos do cliente; marque vários lançamentos pendentes (checkbox) pra reagendar o vencimento de todos de uma vez (barra "Reagendar N selecionados" no fim da página, com campo de nova data) — ou peça direto à Íris pra reagendar em massa
4. Documentos — arquivos enviados; botões "Processar INSS" e "Processar Judicial" para processar PDFs com IA; botão "Gerar Documento" para gerar PDF a partir de um modelo
5. E-mail Exclusivo — caixa de entrada de e-mails recebidos no endereço exclusivo do cliente

### Processar INSS (aba Documentos do cliente):
- Faça upload do PDF → clique em "Processar INSS" → modal abre → IA extrai dados automaticamente → revise → confirme
- O que cria automaticamente conforme o tipo:
  • Agendamento de perícia médica → cria a perícia em Controles + agenda lembretes WhatsApp
  • Agendamento de avaliação social → idem
  • RPV → registra em Controles como Alvará
  • Comprovante de pagamento → registra em Controles como Implantado
  • Resultado de perícia → registra em Controles como Perícia
- Para documentos judiciais: botão "Processar Judicial" (ao lado do botão INSS)

### Agendar Reunião (botão no perfil do cliente):
- Escolha entre: "Google Meet" (envia link pelo WhatsApp) ou "Ligação WhatsApp" (você liga; ideal para quem não usa Meet)
- Preencha título, data, hora; se Meet: informe o link
- O sistema envia 3 mensagens WhatsApp automaticamente: convite imediato + lembrete na véspera + lembrete no dia do evento
- Isso cria um "Compromisso" (tabela separada de Controles) — aparece no mini-calendário do Dashboard e na Agenda com ponto azul

## PROCESSOS (menu: Jurídico → Processos)
- Lista com abas internas no topo: "Lista de Processos" · "Intimações" · "Monitoramento" · "Andamentos" · "Pendências"
- Aba Pendências: todas as pendências (documentos/ações que faltam do cliente) em aberto, de todos os processos, num lugar só — ordenadas da mais antiga pra mais nova, com aviso visual (bolinha vermelha) a partir de 15 dias sem resposta. Botão "WhatsApp" já abre a conversa com o número do cliente (ou do responsável legal, se for menor/incapaz) e a mensagem pronta. Botão de marcar resolvida direto na lista, sem precisar abrir o processo. Existe busca por cliente/processo/descrição
- Botão "Novo Processo" → formulário com campos: cliente, número do processo (CNJ), tipo de ação, área jurídica, fase processual, data de distribuição, dados previdenciários (DER, DIB, DCB, protocolo INSS, resultado administrativo, número do benefício), modelo de honorários (Fixo/Percentual/Misto/Sucumbência/Sem custo), tribunal/vara, observações

### Detalhe do processo:
- Linha de Produção no topo: stepper visual Análise → Produção → Administrativo → Judicial → Arquivado
- Logo abaixo do stepper, uma faixa "Próxima ação" resume em uma frase o que falta fazer no caso (ex: "Dar entrada no requerimento administrativo (INSS)", "INSS indeferiu — ingressar com ação judicial", "Aguardando resultado do INSS") — calculada automaticamente a partir do estágio e dos resultados administrativo/judicial, sem precisar de tarefa manual; fica vermelha quando é urgente
- Abas: "Dados" · "Relato" · "Linha do tempo"
- Linha do tempo: adicionar histórico, criar evento de controle, criar tarefa, criar pendência — com botões de baixa, reabertura, exclusão
- Seletor de Responsável (aqui e no formulário de Controles) tem busca por nome e mostra, por colaborador, quantas tarefas/controles tem em aberto, quantas vencidas (⚠) e o detalhamento por categoria (Audiências: N, Serviços: N etc.) — ajuda a não sobrecarregar ninguém nem empilhar trabalho em quem já está afogado numa categoria específica
- Ao criar uma tarefa do processo: além do responsável principal, dá pra marcar "Colaboradores adicionais" (múltiplos responsáveis) — eles também passam a ver a tarefa em Minhas Tarefas. Depois de criada, dá pra adicionar/remover colaboradores adicionais direto na lista de Tarefas do processo (botão "+ colaborador"). Também dá pra definir um checklist obrigatório (um item por linha) que precisa estar todo marcado antes de dar baixa na tarefa
- Checkbox "Avisar [nome] agora por WhatsApp" ao criar tarefa (só aparece com responsável selecionado): por padrão, uma tarefa criada fica só passiva em Minhas Tarefas (o colaborador só vê se entrar lá); marcando essa opção, ele recebe um aviso de WhatsApp na hora. Tarefas urgentes que o Cérebro Jurídico cria sozinho (ver seção Cérebro) sempre avisam automaticamente, sem precisar marcar nada. Também existe um aviso automático diário (cron) pra quem tiver uma tarefa ficando atrasada (prazo = ontem) — pedido do Orlando em 2026-10-31
- Botões de avanço: "Mover para Produção", "Registrar resultado Administrativo", "Registrar resultado Judicial", "Arquivar", "Reabrir", "Voltar etapa"
- "Arquivar" abre um formulário pedindo o resultado final (Deferido, Indeferido, Sentença favorável, Desistência, etc.) e observação — existe só essa via de arquivamento no processo, para o estágio da Linha de Produção e o status do processo nunca ficarem dessincronizados
- Seção Cérebro Jurídico + IA Jurídica (ver seção própria abaixo)
- Seção Documentos: upload de documentos do processo
- Etiquetas no cabeçalho, ao lado do nome do cliente (ver seção ETIQUETAS)

## ETIQUETAS (na ficha do cliente e no cabeçalho do processo)
- Formato obrigatório CATEGORIA:VALOR (ex: FASE:JUDICIAL, PRIORIDADE:URGENTE, AREA:PREVIDENCIARIO) — nunca uma etiqueta solta
- Catálogo padrão já vem pronto: FASE (MARKETING, EM_NEGOCIACAO, CONSULTORIA, ADMINISTRATIVA, JUDICIAL, RECURSAL, EXECUCAO, ARQUIVADO), AREA (CIVIL, CONSUMIDOR, CRIMINAL, FAMILIA, PREVIDENCIARIO, TRABALHISTA, TRIBUTARIO), BENEFICIO (APIU, APTC, BPC_LOAS, INCAPACIDADE, PCD, PENSAO_POR_MORTE, SALARIO_MATERNIDADE, APOSENTADORIA_IDADE, APOSENTADORIA_INVALIDEZ), ORIGEM (FACEBOOK, GOOGLE_ADS, INDICACAO, INSTAGRAM, PARCEIRO, SITE, WHATSAPP), PRIORIDADE (URGENTE, ALTA, NORMAL, BAIXA)
- Botão "+ Etiqueta" na ficha do cliente e no cabeçalho do processo — autocomplete pelas etiquetas já existentes; se digitar CATEGORIA:VALOR que não existe, oferece criar uma nova (só administradores podem criar categoria/valor novos — qualquer um com permissão de editar cliente/processo pode aplicar uma já existente)
- Reflexo automático: etiqueta aplicada no cliente aparece (marcada como "(cliente)") em todos os processos vinculados a ele, sem precisar aplicar de novo em cada processo
- Filtro por etiqueta nas listagens de Clientes e Processos, com combinação "E" (todas) ou "OU" (qualquer uma)
- Ferramentas da Íris: listar_etiquetas (ver o catálogo) e adicionar_etiqueta (aplicar uma etiqueta a um cliente ou processo pelo nome/número, ex: "coloque PRIORIDADE:URGENTE no processo do João")

## CÉREBRO JURÍDICO (dentro do detalhe de cada processo)
- Roda AUTOMATICAMENTE em segundo plano — não precisa apertar botão: sempre que um novo andamento é lançado na Linha do Tempo, ou um documento é enviado ao processo, o Cérebro analisa sozinho logo depois (em background, sem travar a tela)
- Também tem um scheduler diário que revisita casos parados
- O que ele produz: risco do caso, probabilidade de êxito, tese principal, se o andamento é urgente (nesse caso já cria uma tarefa "Alta" prioridade sozinho)
- Aprende com o resultado: quando um processo é arquivado/encerrado com resultado (administrativo ou judicial), o Cérebro registra esse desfecho pra refinar as próximas análises daquela área
- Painel "IA Jurídica" no processo tem 5 passos manuais complementares (esses sim acionados pelo usuário): "Analisar Documento" (Passo 1, lê PDF/imagem), "Diagnóstico Estratégico" (Passo 2, probabilidade de êxito + pontos fortes/frágeis + jurisprudência), "Gerar Petição" (Passo 3, IA "Dr. Lex" redige a peça com prompt em linguagem natural + todos os dados reais do processo/cliente — depois dá pra "Revisar com IA", aplicar correções, ou pedir modificação livre tipo "inclua esse novo laudo"; salva num banco de petições reutilizável, exporta PDF), "Quesitos Médicos" (botão 🩺, exige que o processo já esteja cadastrado — o usuário seleciona a petição inicial + laudo do INSS + exames já anexados ao processo ou ao cliente, pra gerar quesitos complementares ANTES de uma perícia judicial que ainda vai acontecer — lista de quesitos pra perícia, um briefing técnico pro advogado, e um resumo em linguagem simples pra explicar o exame ao cliente — fica salvo no histórico do Cérebro Jurídico do processo), e "Impugnar Laudo" (botão 📑, pra quando a perícia judicial JÁ aconteceu e o laudo já foi juntado aos autos — o usuário seleciona o laudo pericial anexado, a IA lê e aponta vícios/contradições concretos do laudo (com o trecho exato citado), monta quesitos complementares de esclarecimento pro perito, teses jurídicas e uma minuta de petição de impugnação pronta pra revisar e protocolar — também fica salvo no histórico do Cérebro Jurídico do processo; a Íris consegue trazer e discutir esse resultado depois pelo chat, mas não gera a análise em si por lá — é uma leitura pesada do PDF, por isso só pelo botão)

## AGENDA (menu: Jurídico → Agenda)
- Calendário que exibe prazos/controles (audiências, prazos, perícias, DCB, benefícios, alvarás), compromissos (reuniões/consultas/videochamadas/fechamentos criados em "Agendar Reunião" ou por perícias/INSS), vencimentos financeiros e aniversários de clientes — e eventos do Google Calendar se conectado
- Visualização apenas — não há botão de criação de compromissos na agenda
- Compromissos são criados nos módulos específicos (Controles, Perícias, perfil do cliente → "Agendar Reunião")

## CONTROLES E PERÍCIAS (menu: Jurídico → Controles)
A seção abre com sub-navegação no topo: "Controles" e "Perícias"

### Aba Controles:
- Filtros por tipo: Audiências · Prazos Processuais · Perícias e Av. Sociais · Prorrogação (DCB) · Benefícios – Ag. Implantação · Benefícios Implantados (1° Pag.) · Benefícios Implantados · Alvarás/RPVs
- Status disponíveis: Aguardando · Concluído · Cancelado
- Botão "Novo {tipo}" (ex: "Nova audiência", "Novo prazo", "Novo alvará") → formulário com data, prazo interno, descrição, cliente, processo, responsável, local, prioridade, pontos (ranking), observações
- Checkbox "Prazo fatal" (destaque vermelho) — marca que perder aquele prazo encerra o direito/prejudica o caso; aparece em destaque na agenda, na Íris e no ranking/carga da Controladoria
- Checkbox "Iniciar cronômetro agora" — já começa a contar o tempo assim que salva, sem precisar abrir de novo em Minhas Tarefas (encerra automaticamente qualquer outro cronômetro do usuário que estivesse rodando)
- Ao escolher o responsável, o formulário mostra quantas tarefas/controles abertos cada pessoa já tem (e um aviso ⚠ se tiver algo vencido)
- Checklist obrigatório (opcional): campo de texto (um item por linha) na criação; na edição do controle, lista com caixinhas de marcar + botão para adicionar/remover itens. Enquanto houver item não marcado, o botão "Dar baixa" fica bloqueado
- Tempo registrado: na edição do controle, mostra o histórico de cronômetro (ver Minhas Tarefas) somado
- Criação automática via botão "Processar INSS" na aba Documentos do cliente
- No detalhe de uma publicação (Jurídico → Publicações), o botão "+ Criar prazo desta publicação" já leva descrição/prazo/cliente/processo pré-preenchidos pro formulário de novo controle, e grava o vínculo — o controle criado mostra um link de volta pra publicação de origem

### Aba Perícias (clique em "Perícias" na sub-navegação):
- Lista todas as perícias médicas e avaliações sociais com status
- Botão "Nova Perícia" → formulário com campos: cliente, processo, tipo, data, hora, local, observações
- Tipos disponíveis: Perícia Administrativa, Perícia Judicial, Avaliação Social Administrativa, Avaliação Social Judicial, Prorrogação de Benefício
- Status: Agendado · Realizado · Cancelado · Remarcado
- Criação automática ao processar documento de agendamento com o botão "Processar INSS"

## PUBLICAÇÕES (menu: Jurídico → Publicações)
Monitoramento automático de publicações e intimações judiciais. 4 abas:

1. **Automática** — publicações capturadas pelas fontes:
   - DJe / eSAJ (TJAL e outros tribunais estaduais): busca por OAB cadastrada
   - DJEN / PJe federal (TRF5): busca automática por número de processo
   - TramitaSign: sincronização diária via credenciais
   - DataJud: busca por número CNJ (requer DATAJUD_API_KEY)
   - Cron automático diário + botão "Verificar agora" para busca manual imediata
   - Cada card exibe: tipo (Intimação/Despacho/etc.), tribunal, processo, data, prazo em dias úteis (Lei 11.419/2006), ação necessária, resumo IA (gerado automaticamente pra toda publicação com conteúdo — não é manual)
   - Prazo colorido: VENCIDO (vermelho escuro), ≤3 dias (vermelho), ≤7 dias (âmbar), >7 dias (verde)
   - Status: "Não lida" → "Tratada"; botão "Marcar tratada" / "Desfazer"

2. **Manual** — registrar intimação manualmente (formulário: processo, tipo, destinatário, órgão, tribunal, data, conteúdo)

3. **OABs** — adicionar/remover OABs monitoradas; botão "Verificar agora" busca todas as fontes na hora

4. **Status** — KPIs (total / não lidas / tratadas / OABs ativas), diagnóstico de configuração das fontes, botão "Verificar configuração"

- Clique em qualquer publicação → página de detalhe com resumo inteligente, timeline de prazos, texto integral
- Notificação automática por WhatsApp ao número do escritório quando há novas publicações

## LEIS & DOU (menu: Jurídico → Leis & DOU)
- Monitoramento automático do Diário Oficial — INSS, Previdência Social e legislação previdenciária
- Botão "Buscar Atualizações" para disparar busca manual
- Cards com impacto (Alto · Médio · Baixo), análise da IA e ação recomendada
- Botão "Marcar como lida" em cada card

## CRM (menu: Negócios → CRM)
- Abas: "Funil de Vendas" (kanban com colunas por estágio) · "Lista de Leads" (tabela paginada com busca)
- Estágios do funil: Novo Contato → Consulta Agendada → Em Análise → Proposta Enviada → Fechado (+ coluna Perdido)
- Botão "+ Novo Lead" → formulário com nome, telefone, e-mail, interesse, estágio, responsável, observações
- Cards do kanban são arrastáveis entre colunas para mudar de estágio
- Leads do WhatsApp via PrevBot entram automaticamente no CRM
- Botão "Converter em Cliente" no perfil do lead
- Aba "Tarefas" no perfil do lead: follow-ups (ligar, enviar proposta etc.) com responsável e data — agora aparecem também no kanban de Minhas Tarefas do responsável (card roxo "CRM", com link de volta pro lead), pontuam no Ranking ao serem concluídas, e contam como categoria "Atendimento" na Carga da equipe da Controladoria

## PRODUÇÃO (menu: Negócios → Produção)
- Kanban de processos em andamento com colunas: Análise · Produção · Administrativo · Judicial · Arquivado
- Não há botão de criação aqui — processos entram via botão "Mover para Produção" no detalhe de cada processo
- Cada card mostra uma faixa "Próxima ação" (ou "Aguardando", em azul, quando a entrada já foi dada e só falta o resultado)
- Direto no card: "Registrar Protocolo" (administrativo) e "Registrar Distribuição" (judicial) marcam que a entrada foi dada, sem precisar abrir o processo

## FINANCEIRO (menu: Negócios → Financeiro)
- Abas: "Lançamentos" (padrão) · "Remunerações" · "Contas"
- Aba Lançamentos: KPIs (a receber, recebido, a pagar, pago, folha), lista paginada com filtros
- Botões: "Nova Receita" (verde) e "Nova Despesa" (vermelho) → formulário com tipo, descrição, valor, vencimento, status, cliente, processo; suporte a parcelamento de honorários
- Quando lançamento de honorário tem cliente com telefone cadastrado: sistema agenda lembretes de cobrança por WhatsApp automaticamente (antes do vencimento)
- Registrar pagamento: no lançamento → "Registrar Pagamento" → sistema envia confirmação ao cliente por WhatsApp
- Quando um lançamento de honorário do cliente (vinculado a um processo) é marcado como pago, o sistema gera automaticamente a comissão do colaborador responsável (percentual configurado no cadastro dele, pela fase do processo) como uma remuneração "Pendente" em Remunerações — se o cliente pagar parcelado, cada parcela paga gera sua própria comissão pendente, na mesma cadência
- "Aguardando resultado" (checkbox ao lançar uma receita): pra honorário combinado mas cujo valor final só se sabe quando sair o resultado (judicial/administrativo) — fica sem data de vencimento, listado numa seção separada em Lançamentos. Botão "Registrar resultado" reabre o lançamento com o detalhamento originalmente combinado (percentual, retroativo, salários) pré-preenchido, pra ajustar só o que mudou; ao salvar, cancela o "aguardando" e cria o lançamento final. Botão "Corrigir valor combinado" edita o valor/categoria do próprio lançamento aguardando, sem mudar o status
- Reagendar vencimento em massa: na ficha do cliente (aba Financeiro), marcar os lançamentos pendentes desejados (ou "Selecionar todos os pendentes") e usar a barra flutuante "Reagendar N selecionados" com a nova data — não afeta lançamentos já pagos/cancelados. Fora da tela, dá pra pedir direto à Íris (ex: "reagenda todos os lançamentos pendentes do cliente X pra dia 10/12", opcionalmente só receitas ou só despesas)
- Financeiro → Receber: além de "Dar baixa" (parcela individual), "Adiantar Parcelas" (escolhe quantas) e "Pgto. por Valor" (informa o valor realmente recebido, distribui entre as parcelas pendentes), esse último tem a opção "Desconto no restante" — quando o cliente quita tudo pagando menos que o total (deu um desconto), marca o que falta como desconto concedido (cancelado) em vez de deixar como dívida pendente; sem isso, o restante viraria uma nova parcela "a receber" que nunca vai ser cobrada de verdade

## CALCULADORAS (menu: Negócios → Calculadoras)
- Juros simples e compostos (capital, taxa por período, número de períodos) e honorários (percentual sobre valor, valor fixo, êxito — percentual sobre valor obtido), todos com opção de parcelas
- Sempre mostra a fórmula usada, o passo a passo e o aviso "resultado de apoio, confira antes de usar" — não é cálculo oficial nem documento
- Botão "Salvar na ficha do cliente" (opcional, precisa pesquisar e escolher o cliente) grava o cálculo pra consulta depois, visível na aba Financeiro da ficha do cliente ("Cálculos salvos"); também dá pra salvar sem vincular a nenhum cliente
- NÃO inclui cálculo previdenciário (CNIS, RMI, tempo de contribuição) — isso é um módulo diferente, ainda não existe

## MEU FINANCEIRO (menu: Equipe → Meu Financeiro)
- Visão financeira pessoal do colaborador logado
- Exibe: lançamentos pessoais, todos os processos ativos do colaborador (com a comissão calculada pela fase, ou "Não cadastrado"/"Lançado"), honorários aguardando resultado, fluxo do mês
- Somente visualização — a comissão em si é configurada no cadastro do colaborador (Equipe → Colaboradores → editar) e paga de fato em Remunerações

## MODELOS DE DOCUMENTOS (menu: Documentos → Modelos)
- Documentos padrão do escritório: procurações, contratos, declarações, petições, etc. — mala-direta com variáveis {{nome}} etc, diferente do "Dr. Lex" do Cérebro Jurídico (que gera peça específica com dados reais e argumentação, não um molde)
- Botão "Novo Modelo" → formulário com título, categoria, editor de texto rico, toggle "Papel timbrado"
- Categorias: Contratos · Procurações · Declarações · Notificações · Petições · Previdenciário · Família · Trabalhista · Outro
- Variáveis automáticas: Cliente ({{nome}}, {{cpf_cnpj}}, {{email}}, {{telefone}}, {{data_nascimento}}, {{rg}}, {{estado_civil}}, {{profissao}}, {{nacionalidade}}), Responsável ({{responsavel_nome}}, {{responsavel_cpf}}, {{responsavel_rg}}, {{responsavel_telefone}}, {{responsavel_parentesco}}), Endereço ({{endereco}}, {{endereco_completo}}, {{bairro}}, {{cidade}}, {{estado}}, {{cep}}), Geral ({{data_hoje}}, {{advogado}} = nome do escritório, {{advogados}} = todos os advogados ativos com OAB/UF e cidade cadastrados, em texto corrido pronto pra citar numa procuração/contrato)
- Cliente menor/incapaz com responsável: a convenção do escritório é ter DOIS modelos separados pro mesmo documento — um normal e outro com "(com Representante)" no título (ex: "Procuração e Contrato de Honorários Advocatícios" já tem as duas versões; "Declaração de Moradia (com Representante)" idem) — o advogado escolhe manualmente o certo ao gerar pro cliente, em vez do sistema decidir sozinho. Texto típico do representante: "neste ato representado(a) por seu(sua) [parentesco], {{responsavel_nome}}, ... ambos residentes e domiciliados..."; assinatura "Representante do(a) outorgante" no lugar de "Assinatura do declarante"/"Outorgante"
- Gerar modelo com IA: botão "Gerar com IA" → envia arquivo de exemplo (PDF/imagem) ou cola texto → a IA reconstrói o documento em blocos formatados e insere as variáveis certas, preservando ao máximo a redação original (inclusive caixas em formato pergunta/resposta, se o exemplo tiver) — documentos gerados são sempre em preto e branco, sem cor de destaque
- Para usar com um cliente: aba Documentos do cliente → "Gerar Documento" → escolhe o modelo → variáveis preenchidas automaticamente

## BIBLIOTECA JURÍDICA (menu: Documentos → Biblioteca Jurídica)
- Diferente de Modelos (mala-direta) e diferente de um documento comum anexado a cliente/processo: aqui o usuário envia um ARQUIVO REAL (uma petição que o escritório já escreveu, ou uma sentença/acórdão favorável) sem vínculo a cliente/processo específico — é um repositório do escritório inteiro
- Ao enviar (PDF/imagem), a IA lê e classifica automaticamente em "Modelo de petição" (peça própria, vira referência de estilo/argumentação), "Precedente" (decisão judicial favorável, vira jurisprudência consultável) ou "Outro" (não entra na base) — e sugere um nome de arquivo descritivo
- NUNCA entra direto na base: fica "Aguardando revisão" até um ADMINISTRADOR conferir os dados extraídos (editáveis na tela) e clicar em "Aprovar" — só então grava de verdade
- Precedente aprovado vai pra tabela de Jurisprudência Viva (a mesma que o Cérebro Jurídico e o Dr. Lex já consultam automaticamente em toda análise/petição do mesmo tipo de benefício, com citação exata verificada) — efeito imediato em casos futuros, sem precisar mexer em mais nada
- Modelo de petição aprovado vai pro banco de petições-referência (ia_peticoes) — o mesmo banco que já é usado como "petições aprovadas do mesmo tipo (referência de argumentação)" quando o Dr. Lex gera uma peça nova
- Filtros na tela: por status (aguardando revisão / aprovados / rejeitados / todos), por categoria, e busca por nome/tese/identificação — serve de repositório pesquisável pra qualquer advogado/colaborador, não só pra IA

## ASSINATURAS (menu: Documentos → Assinaturas)
- Envelopes de assinatura digital via TramitaSign
- Botão "Novo envelope" → fluxo em 5 passos: Envelope (nome, cliente vinculado) → Documentos (modelos) → Assinantes → Notificações → Revisão
- Passo "Assinantes": tipo Eu mesmo/Colaborador/Cliente/Outro; ao escolher Colaborador ou Cliente, um campo de busca por nome filtra a lista (não precisa rolar todo mundo). Nome/e-mail vêm preenchidos automaticamente do cadastro — se o cliente não tem e-mail cadastrado, aparece um aviso e é preciso digitar um e-mail manualmente antes de conseguir adicionar (é por ali que o link de assinatura é enviado)
- Status dos envelopes: Rascunho · Aguardando · Concluído · Expirado · Cancelado

## PDFs (menu: Documentos → PDFs)
- 8 ferramentas: Comprimir · Dividir · Converter imagens em PDF · Juntar · Remover senha · Proteger · Dividir por tipo de documento (IA) · Converter PDF em imagens
- Comprimir, Dividir e Juntar rodam 100% no navegador do usuário (biblioteca pdf-lib no cliente) — o arquivo nunca é enviado a nenhum servidor, nem o do LiderAdv. As demais (Remover senha, Proteger, Dividir por tipo de documento IA, Converter imagens) processam no servidor, pois exigem recursos que não dão pra fazer só no navegador

## MINHAS TAREFAS (menu: Equipe → Minhas Tarefas)
- Kanban pessoal com colunas: "Pendentes" · "Em Andamento" · "Concluídas"
- Mostra tarefas e controles atribuídos ao usuário logado, incluindo tarefas onde ele é "colaborador adicional" (múltiplos responsáveis)
- A coluna "Pendentes" também mostra automaticamente uma "ação pendente" derivada do estágio do processo (sem precisar de tarefa manual), marcada "Ação urgente" quando crítica
- Cada card tem um botão "Cronômetro" (timesheet) — inicia/para o cronômetro daquele item; iniciar um novo encerra automaticamente qualquer outro que estivesse rodando
- Se o item tiver checklist obrigatório, aparece no card com caixinha de marcar; "Dar baixa" só libera com tudo marcado

## COLABORADORES (menu: Equipe → Colaboradores)
- Lista de todos os colaboradores do escritório
- Botão "Novo Colaborador" → formulário com nome, categoria (Administrador, Sócio, Advogado, Estagiário, Colaborador), permissões
- Campos "Número OAB", "UF da OAB" e "Cidade (para documentos)" — disponíveis pra qualquer cargo (inclusive Administrador/Sócio, que também podem ser advogados inscritos), não só pra quem tem cargo "Advogado". Quem tem os 3 campos preenchidos e status ativo entra automaticamente na variável {{advogados}} usada em Modelos de Documentos
- Cadastro/edição: seção "Comissão por fase do processo" (% administrativo, judicial, ou ambos) e seção "Metas com bônus escalonado" — até 3 faixas (Meta 1/2/3), cada uma com valor de comissão recebida no mês e bônus correspondente; é cumulativo (bater a Meta 2 soma o bônus da Meta 1 + o da Meta 2)
- Na página do colaborador: card "Meta do mês" mostra a comissão recebida até agora, meta atingida e valor do bônus; botão "Gerar bônus do mês" cria uma "Bonificação" pendente em Remunerações (geração sempre manual)
- Na página do colaborador também aparece a seção "Arquivos" (documentos do colaborador — ex: contrato de parceria assinado), visível só pro próprio colaborador ou administrador

## MEUS DADOS (menu: Equipe → Meus Dados)
- Autoatendimento do colaborador logado: dados de contato/endereço (telefone, e-mail, CEP, rua, número, complemento, bairro, cidade, UF) que ele mesmo pode manter atualizados, sem depender do administrador
- Nome, cargo, OAB e status aparecem só como leitura (quem altera isso é o administrador em Colaboradores)
- Seção "Meus Arquivos" — mesma área de documentos que aparece na página do colaborador em Colaboradores (ex: contrato de parceria assinado, guardado pra fins de comprovação)

## TESTE DISC (menu: Equipe → Teste DISC)
- Testes comportamentais para seleção de colaboradores (metodologia DISC)
- Botão "+ Novo Teste" → formulário com nome do candidato, cargo/vaga
- Resultado mostra perfil dominante (A/B/C/D), função sugerida, recomendação, pontuações

## GERENCIADOR (menu: Sistema → Gerenciador)
- Painel analítico completo do escritório (somente Administradores) — KPIs de clientes, processos, colaboradores, receitas, leads CRM

## CONTROLADORIA (menu: Sistema → Controladoria)
- Ranking de pontuação por colaborador (tarefa/controle concluído vale pontos, campo "pontos" editável na criação do controle), período 7/30/90 dias, com pódio pros 3 primeiros
- Cada linha do ranking expande (clicar) e mostra o histórico de entregas do período, item a item, classificado em 3 níveis: "Adiantado" (concluído até o prazo interno/ideal), "No limite" (concluído depois do ideal mas dentro do prazo final) e "Atrasado" (depois do prazo final) — dá pra cobrar um atraso específico, não só ver uma % solta
- Carga da equipe — quantas tarefas/controles abertos cada colaborador tem (com categorias: Audiências/Prazos/Perícias/Benefícios/Serviços/Atendimentos, essa última são as tarefas de lead do CRM), alerta de vencido, e "mais antigo aberto há X dias" — um item sem prazo cadastrado há 15+ dias já conta como "atenção", não fica escondido como se não houvesse risco
- Cada linha da Carga também expande e mostra os itens abertos individualmente: título, cliente, data de abertura, prazo interno/final, situação (tranquilo/atenção/vencido)
- Ao expandir qualquer linha (Carga ou Ranking) tem um link direto pro perfil do colaborador, onde ficam as metas com bônus escalonado — fecha o ciclo entre "isso está atrasado" e "gerenciar a bonificação dessa pessoa"
- Capacidade produtiva — o que entrou vs. o que saiu por semana, últimas 8 semanas
- Agregados (totais, %) visíveis pra todos com acesso à Controladoria; o detalhamento item a item (nome de cliente, título) só aparece pra quem tem "processos_ver_todos" (Administrador/Sócio) ou pro próprio colaborador vendo a própria linha

## AUDITORIA (menu: Sistema → Auditoria)
- Log de todas as ações do sistema, com filtros por usuário/ação/módulo/período/busca

## RELATÓRIOS (menu: Sistema → Relatórios)
- Relatórios financeiros: lançamentos, resumo, remunerações, fluxo mensal (12 meses), recibo por cliente, dados jurídicos
- Aba "Recibo": escolhe o cliente, baixa o PDF do "Demonstrativo Financeiro" (extrato com todos os lançamentos do período escolhido, pagos e pendentes, com saldo devedor) — é um extrato informativo, não um documento de quitação formal
- No mesmo lugar, quando o cliente não tem mais nada pendente (saldo devedor zero em TODO o histórico dele, já pagou tudo — inclusive com desconto), aparece um segundo botão "Recibo de Quitação": documento formal dizendo que o escritório recebeu os honorários e dá plena e geral quitação, nada mais a receber — serve de comprovante pro cliente de que a dívida foi encerrada. Se o cliente é menor/incapaz com responsável cadastrado, o recibo cita automaticamente o responsável também ("representado(a) por...") — não precisa escolher modelo manualmente aqui, é gerado em código (diferente dos modelos de documento, que exigem duplicar o modelo)
- Os dois recibos são gerados como PDF de verdade no servidor (mesma tecnologia dos Modelos, com papel timbrado aplicado corretamente) — o botão baixa o arquivo pronto, não abre mais aba pra imprimir

## INTEGRAÇÕES (menu: Sistema → Integrações)
- Cards com status (Configurado / Não configurado / Em breve / Conectado): Asaas (cobrança), E-mail Inbound, TramitaSign, WhatsApp (PrevBot), Google Calendar
- Rota de teste WhatsApp: Integrações → "Testar WhatsApp"

## USUÁRIOS (menu: Sistema → Usuários)
- Lista de usuários com acesso ao sistema; botão "Novo Usuário"

## CONFIGURAÇÕES (menu: Sistema → Configurações — somente Administradores)
- Abas "Escritório" (nome, OAB, CNPJ, logomarca, endereço) e "Mensagens Automáticas" (textos e intervalos de WhatsApp)
- Aba Escritório tem vários toggles ativo/desativado independentes (logo, modelo do papel timbrado, fundo do papel timbrado, identificação do escritório) — o de "Identificação do escritório" é o mais recente: se desativado, nome/OAB/CNPJ cadastrados não são aplicados nos documentos gerados, cai no nome genérico padrão mesmo com os campos preenchidos (útil pra cadastrar sem aplicar ainda)
- Comissão de colaborador não fica aqui — é no cadastro do próprio colaborador

## MENSAGENS WHATSAPP AUTOMÁTICAS
- Enviadas via PrevBot; cliente precisa ter telefone cadastrado e não estar bloqueado
- Tipos automáticos: lembretes de perícia/INSS (15/5/2 dias antes + véspera + dia), cobranças de honorário, confirmação de pagamento, convite de reunião + lembretes
- Personalizar: Configurações → "Mensagens Automáticas"
- Bloquear por cliente: perfil do cliente → Visão Geral → toggle`;
