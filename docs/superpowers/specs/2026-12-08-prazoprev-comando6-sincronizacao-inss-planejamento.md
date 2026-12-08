# Planejamento — Extensão de navegador para sincronizar requerimentos do Meu INSS (PrazoPREV comando 6)

> Documento SÓ de planejamento. Nenhum código de coleta foi escrito. Objetivo: levantar os pontos que precisam de decisão do Orlando (advogado, responsável pelo escritório) antes de qualquer construção.

## 1. O que a extensão faria

Uma extensão de navegador (Chrome/Edge) que, enquanto o advogado está **logado no próprio Meu INSS** no navegador dele, lê a lista de requerimentos que ele já vê na tela (os mesmos dados que ele enxergaria manualmente) e manda isso pro LiderAdv. Não é um robô que loga no INSS por conta própria — ela só olha o que já está na tela de uma sessão que o advogado já abriu e autenticou.

## 2. Dados lidos (mínimo necessário)

Só os campos que já aparecem na listagem de requerimentos do Meu INSS e que o LiderAdv precisa pra alimentar o quadro "Prazos do INSS" (comando 1, já existente):

- Número do protocolo/requerimento
- Tipo de requerimento (benefício, recurso, exigência etc.)
- Situação atual e data da última atualização
- Nome do segurado/cliente (pra casar com o cadastro já existente no LiderAdv)

Explicitamente **fora de escopo** nesta fase: CPF completo do segurado (casar por nome + confirmação manual, não por CPF, reduz o que a extensão precisa capturar), extrato previdenciário/CNIS inteiro, dados bancários, qualquer dado de terceiros que não seja cliente do próprio escritório.

## 3. Onde ficam armazenados

Os dados lidos iriam pra tabela `controles` (tipo `prazos_inss`, já existente desde o comando 1 — mesma tabela, zero estrutura nova) ou para uma tabela de staging intermediária se precisar de revisão humana antes de virar um controle oficial (a decidir — ver pergunta 4 abaixo). Em nenhum momento o protocolo do INSS seria repassado a terceiros fora do próprio escritório-tenant que o capturou (mesma política de isolamento multi-conta já em produção no LiderAdv).

## 4. Consentimento do advogado

A extensão só funcionaria com **ação explícita** do advogado a cada sessão (ex.: clicar num botão "Enviar pro LiderAdv" depois de ver a lista), não captura automática e silenciosa em segundo plano. Pelo menos na primeira versão: sem sincronização automática/periódica sem ele estar olhando a tela.

## 5. LGPD

- **Base legal**: legítimo interesse do escritório na gestão dos próprios casos (art. 7º, IX da LGPD) — os dados já são do cliente do próprio escritório, só estão sendo copiados de uma tela pra outra tela do mesmo responsável.
- **Finalidade**: exclusivamente controle de prazos processuais do próprio escritório — não pode virar insumo pra nenhum outro uso (ex.: treinamento de modelo, venda de dado, estatística agregada entre escritórios).
- **Retenção**: mesma política de retenção já aplicada aos demais dados de processo/cliente no LiderAdv — não cria uma trilha de retenção paralela.
- **Exclusão**: se o processo/cliente for excluído no LiderAdv, o registro capturado da extensão some junto (sem tabela isolada que sobreviva à exclusão do cliente).

## 6. Riscos com os termos de uso do INSS

- O Meu INSS (gov.br) provavelmente proíbe scraping/automação de tela nos termos de uso — precisa confirmar o texto exato antes de construir, porque isso pode:
  - Gerar bloqueio/suspensão da conta gov.br do próprio advogado;
  - Ser lido como acesso não autorizado a sistema de terceiro, dependendo de como a extensão for implementada (ex.: ler o DOM da aba aberta é bem diferente de automatizar login/navegação).
- Mitigação proposta: a extensão **nunca loga por conta própria** nem clica em nada — só lê o DOM de uma aba que o próprio advogado já abriu e está vendo, de forma equivalente a "copiar e colar" manual, não automação de navegação.

## 7. Como evitar sobrecarregar o sistema do INSS

Como a extensão não faz requisições extras ao INSS (só lê a página que o navegador do advogado já carregou normalmente), o risco de sobrecarga é baixo por natureza — mas isso só é verdade se a implementação for estritamente "leitura passiva de DOM", sem nenhum `fetch`/recarregamento automático de página pra "atualizar" a lista. Essa restrição precisa ficar escrita no próprio desenho técnico, não só nesta intenção.

## 8. Plano de testes (antes de ir pra produção)

1. Testar manualmente com 2-3 contas reais do Meu INSS (ambiente de homologação se existir; senão, conta de teste do próprio escritório) verificando que a extração não falha silenciosamente se o layout da página mudar.
2. Testar o fluxo completo "advogado clica enviar → dado aparece em Controles → prazo calculado do jeito certo" de ponta a ponta antes de qualquer uso real.
3. Testar o que acontece se o Meu INSS mudar o HTML da tela (quebra visível e clara, não silenciosa — a extensão deve avisar "não consegui ler, layout pode ter mudado" em vez de mandar dado errado).
4. Teste de "zero captura automática": confirmar que nada é enviado sem o clique explícito do advogado.

## 9. Perguntas que o Orlando precisa responder antes de autorizar a construção

1. Você já leu os termos de uso atuais do Meu INSS/gov.br? Topa confirmar isso (ou pedir a um jurídico de confiança) antes de qualquer linha de código?
2. A extensão deveria exigir confirmação manual item por item antes de criar o controle em Prazos do INSS, ou pode criar direto (com possibilidade de editar/excluir depois)?
3. Faz sentido casar o requerimento lido com o cliente só por nome (com confirmação manual quando houver ambiguidade), ou você quer usar CPF completo pra casar automaticamente — sabendo que isso aumenta o dado sensível que a extensão precisa ler da tela?
4. Essa extensão seria de uso só do seu escritório, ou algo que outros escritórios/colaboradores vão instalar também (isso muda a complexidade de distribuição/gestão, ex.: precisar publicar na Chrome Web Store)?
5. Quer que isso comece como teste manual (você mesmo testando com sua própria conta por um tempo) antes de oferecer pra qualquer colaborador usar?
