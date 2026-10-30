# Plano de implementação — fluxo total e parcial entre setores

**Data:** 30/10/2026. **Referência:** TASK-048 no [plano ativo](IMPLEMENTATION_PLAN.md).
**Estado:** lógica validada conceitualmente pela usuária; mapeamento do processo real pendente; implementação da funcionalidade não iniciada.
**Branch desta entrega:** `feature/plano-fluxo-total-parcial`.

## 1. Objetivo e escopo

Acompanhar o fluxo físico existente, permitindo avanço parcial de material enquanto outros materiais continuam nos setores anteriores. O acompanhamento será declaratório, informado pelos colaboradores e pela gestão, sem cadastrar numerações, quantidades, percentuais ou volumes individuais.

Oferecer dois comportamentos simultaneamente, selecionáveis na ordem pela opção **Permitir avanço parcial**. A ordem é a unidade operacional; o modelo identifica o produto. Lote Principal e Caixa Teste continuam sendo contextos separados.

Este documento distingue decisões confirmadas, propostas técnicas e decisões abertas. O planejamento não equivale a código entregue, migrations aplicadas ou aceite funcional.

## 2. Decisões funcionais confirmadas

| Assunto | Definição |
|---|---|
| Fluxo total | O conjunto avança após todo o trabalho e as avaliações aplicáveis no setor. |
| Fluxo parcial | Parte do material avança, mantendo a origem aberta. |
| Identificação | Reutilizar ordem, setor e tipo de lote; não identificar numeração ou quantidade transferida. |
| Responsabilidade | Colaboradores e gestão declaram se ainda haverá envio da origem. |
| Momento da transferência | Uma movimentação registrada no recebimento no destino atualiza os dois setores. |
| Recebimento parcial | Abre o destino, se necessário, e mantém a origem aberta. |
| Recebimento final | Declara que não haverá mais envio daquela origem; encerra a origem somente se suas dependências permitirem. |
| Simultaneidade | A, B e C podem estar abertos na mesma ordem ao mesmo tempo. |
| Fechamento em cadeia | B não pode concluir integralmente enquanto A estiver aberto; C depende de B e, por encadeamento, de A. |
| Confirmação explícita | Encerrar A não encerra automaticamente B ou C. |
| Repetição do ticket | Recebimentos reais sucessivos usam o mesmo ticket e geram eventos distintos, preservando a primeira entrada. |

Uma bipagem de transferência significa não exigir saída em A e entrada em B separadamente. A identificação do responsável por sessão/crachá continua necessária; dispensar também a leitura do crachá é uma decisão distinta, ainda aberta.

## 3. Operação física, tickets e tela de bipagem

1. Material acompanha identificação legível da ordem e do tipo de lote. Grupos separados fisicamente precisam continuar identificados; cópia de identificação não cria um volume cadastrado.
2. No destino, o colaborador lê o ticket do seu setor, que fornece ordem, destino e tipo de lote.
3. A tela resolve a origem pela rota congelada. Se existir mais de uma origem válida, aplicar a regra definida para a rota e, quando necessário, solicitar sua escolha.
4. No parcial, apresentar **Recebimento parcial — ainda há material na origem** e **Recebimento final — não haverá mais envio da origem**.
5. Identificar o responsável e confirmar uma única operação, sem nova leitura do ticket para efetuar a transferência.
6. Gravar evento e atualização de origem/destino conjuntamente, retornando quais setores continuam abertos e quais foram encerrados.
7. No total, o recebimento representa o conjunto completo e aplica as mesmas verificações de dependência, autorização e qualidade.

Receber no destino confirma a chegada real. Sem bipagem de saída separada, não haverá horário real de expedição nem duração confiável do transporte. O horário de encerramento da origem será o da confirmação no destino e deve ser apresentado com esse significado.

Reaproveitar os tickets existentes sempre que suficientes. Revisar impressão, identificação de ordem/tipo de lote, cópias e instrução operacional, sem gerar tickets por numeração. A validação física A4 e dos códigos já pendente no plano ativo continua necessária.

## 4. Fechamento encadeado e exemplo obrigatório

Para encerrar um setor S, o backend deve conferir todos os predecessores obrigatórios aplicáveis de S, no mesmo contexto de ordem, planta, rota e tipo de lote. Uma sequência simples A → B → C permite verificar essa dependência em cadeia; em convergências, verificar todas as origens exigidas.

O **final de B recebido em C** solicita encerrar B, e só pode ocorrer se A e demais predecessores obrigatórios de B estiverem concluídos. C recebe material e continua aberto. O **parcial de B recebido em C** não encerra B e pode ocorrer enquanto A estiver aberto.

| Acontecimento | A | B | C | Resultado |
|---|---|---|---|---|
| Entrada inicial em A | Aberto | Não iniciado | Não iniciado | Início do fluxo. |
| B recebe parcial de A | Aberto | Aberto | Não iniciado | Trabalho simultâneo permitido. |
| C recebe parcial de B | Aberto | Aberto | Aberto | Os três trabalham. |
| C tenta receber final de B | Aberto | Aberto | Aberto | Rejeitar fechamento de B: A ainda aberto. |
| B recebe final de A | Concluído | Aberto | Aberto | Encerra somente A. |
| C recebe final de B | Concluído | Concluído | Aberto | Encerra somente B. |
| C declara conclusão final | Concluído | Concluído | Concluído | Permitido se qualidade e condições finais estiverem atendidas. |

Mesmo que B tenha terminado todo o material já recebido, ele continua aberto enquanto A puder enviar mais. A tela pode mostrar **Aguardando conclusão de A**, sem registrar fechamento completo.

Se uma solicitação final for impedida, informar o setor que bloqueia e permitir escolher explicitamente registrar um parcial. Não converter final em parcial silenciosamente nem gravar parte da operação rejeitada. Fechar A não completa automaticamente transferências finais anteriormente rejeitadas de B.

No total, B só inicia por transferência completa de A; não há sobreposição causada por parciais na sequência simples. A ordem só encerra após as etapas e condições finais aplicáveis serem cumpridas, sem confundir encerramento operacional com aprovação/liberação para produção.

## 5. Decisões abertas e propostas a consolidar

| Tema | Proposta / definição necessária |
|---|---|
| Configuração | Proposta: modo definido por ordem antes da primeira movimentação e fixado após o início. Definir perfil autorizado e padrão para novas ordens. |
| Ordens existentes | Preservar histórico; não converter automaticamente ordens em andamento para outro motor. Definir adesão, default e compatibilidade com códigos antigos. |
| Motivo | O plano anterior mencionava motivo obrigatório. A conversa confirmou parcial/final, mas não reconfirmou sua obrigatoriedade: decidir motivo obrigatório ou observação opcional. |
| Identificação do responsável | Definir permanência de ticket seguido de crachá ou uso de sessão individual. Não atribuir recebimentos a um operador genérico. |
| Qualidade | Definir liberação de cada envio parcial sem identificar numeração/quantidade. Inspeção antiga não deve liberar automaticamente todos os envios futuros. |
| Paralelos e convergências | Mapear predecessores, ramos condicionais e finalização de cada origem. Não inferir dependência apenas pela ordem visual dos setores. TASK-002 mantém decisão pendente em parte da rota. |
| Primeiro setor | Proposta: entrada inicial explícita, sem criar transferência de origem fictícia. |
| Último setor | Proposta: ação de conclusão final com as mesmas dependências/qualidade, pois não há próximo setor para registrar recebimento. |
| Encerramento sem nova remessa | Definir ação autorizada para informar que uma origem acabou quando seu último envio já havia sido registrado como parcial. Respeitar a cadeia e registrar autor/justificativa. |
| Estorno e retrabalho | Definir correção/reabertura controladas, preservando eventos. Não reabrir setor silenciosamente por nova leitura. Avaliar efeito nos sucessores já iniciados. |
| Setores auxiliares | Confirmar etapas de material físico versus tarefas de apoio, incluindo Navalha/Telas/Almoxarifado, sem forçar recebimento fictício. |
| Métricas | Definir apresentação de permanência, pausas e Lead Time com sobreposição; soma de durações simultâneas não representa tempo corrido. |

As decisões abertas limitam as etapas dependentes, sem bloquear a documentação ou análise independente. Não presumir autorização para ignorar qualidade/RBAC em nome de não travar a produção. O objetivo é remover controles de numeração/quantidade e dupla movimentação, preservando as regras de segurança e processo aplicáveis.

## 6. Código atual e áreas de adaptação

Inspeção direcionada em 30/10/2026, a partir do checkout de `main`, HEAD `cd50646`. Nenhuma aplicação ou consulta de banco foi executada nesta entrega.

| Área / arquivos | Evidência atual e adaptação necessária |
|---|---|
| `entities/TicketSetor.ts`, `services/ticket-setor.service.ts` | Ticket estável por ordem/setor/tipo de lote, gerado pelo snapshot. Reutilizar identificação; origem não pode ser inferida só pelo ticket do destino em rotas com vários predecessores. |
| `entities/OrdemTeste.ts` | Possui snapshot e status agregado. Persistir modo e estratégia de compatibilidade; status único não deve representar localização exclusiva. |
| `entities/Rastreamento.ts` | Guarda entrada/saída, operadores, duração e status. Separar ciclo do setor do histórico de cada transferência parcial. |
| `controllers/rastreamentos.controller.ts` | Entrada exige anterior concluído, bloqueia retrocesso e trata registro existente. Saída conclui origem; alguns setores abrem os próximos automaticamente. Centralizar invariantes em serviço e evitar dois mecanismos executando o mesmo avanço. |
| `routes/rastreamentos.routes.ts`, middlewares RBAC | Novo contrato de recebimento, permissão do responsável e escopo por planta; backend resolve modo e dependências persistidos. |
| `views/BipagemView.vue` | Hoje escolhe entrada/saída e envia ticket/crachá. Adaptar recebimento parcial/final, mensagens da cadeia, idempotência e repetição de ticket. |
| `services/novo-teste.service.ts`, `controllers/lotes.controller.ts`, schemas e componentes de ordens | Revisar todos os caminhos de criação/configuração, persistir modo e controlar sua alteração. |
| Corte, Apoio, inspeções, ocorrências e retrabalho | Mapear caminhos que escrevem rastreamentos, pausas ou status, suas regras específicas e gates, evitando contornar a cadeia pelo endpoint antigo. |
| `views/RastreamentoOrdemView.vue` e gestão de ordens | Mostrar vários setores abertos e dependências pelo snapshot. Não restringir a apresentação a um único setor atual. |
| `controllers/dashboard.controller.ts`, tipos/telas gerenciais | Rever WIP, duração, gargalos e Lead Time; distinguir ordens de setores abertos e evitar dupla contagem. |
| `services/historico.service.ts`, auditoria e dossiê | Incluir eventos parciais/finais e responsáveis sem duplicá-los como acontecimentos diferentes. |
| `services/websocket.service.ts` e consumidores | Atualizar todos os setores afetados e suas dependências somente após commit da transação. |

Backend: caminhos relativos a `backend/src/`. Frontend: caminhos relativos a `frontend/src/`. Esta leitura não comprova todos esses fluxos em execução.

## 7. Proposta técnica: dados e contratos

### 7.1 Persistência e migrations

- Manter ciclo do setor e eventos de transferência separados: vários recebimentos/envios podem ocorrer antes do fechamento.
- Proposta de evento: ID, chave de idempotência, ordem, planta, tipo de lote, versão/etapas da rota, origem, destino, declaração parcial/final, responsável e timestamp do servidor; observação conforme decisão do motivo.
- Não incluir numeração, quantidade, saldo, percentual ou identificador de volume.
- Preservar primeira entrada; novos recebimentos acrescentam eventos. Não substituir autor da primeira entrada pelo último recebedor.
- Guardar fechamento e seu responsável separadamente. Representar pendência de predecessores sem fingir conclusão do setor.
- Criar migrations aditivas depois do contrato, com estratégia de compatibilidade e ensaio em desenvolvimento. Não reconstruir parciais antigos a partir de dados que não os identificam.

### 7.2 Recebimento transacional

Proposta de endpoint: `POST /rastreamentos/transferencias`, a consolidar na fase 048.1. Entrada: ticket do destino, origem quando necessária, declaração parcial/final e chave de idempotência; identificação do responsável conforme a política de sessão/crachá. Modo, planta, rota e dependências vêm do banco.

1. Validar ticket, ordem liberada, tipo de lote, operador, planta e permissão no destino.
2. Resolver transição pelo snapshot e pelos ramos ativos; exigir origem válida já iniciada, salvo entrada inicial específica.
3. Conferir liberação de processo/qualidade e, para final, todos os predecessores obrigatórios da origem a encerrar.
4. Em uma transação, proteger o contexto concorrente, registrar evento, abrir/atualizar destino e encerrar origem apenas quando permitido.
5. Responder com evento, estado dos setores e dependências. Emitir WebSocket após commit.

Retry da mesma chave retorna o mesmo evento; não registra outro recebimento. Um recebimento real posterior usa nova chave, mesmo ticket. A tela deve evitar disparo duplo acidental sem impedir novos recebimentos legítimos. Locks devem proteger também mudanças nas dependências, com aquisição em ordem estável para evitar deadlocks.

Setor encerrado, origem incompatível e fechamento fora da cadeia exigem retorno explícito. Endpoints antigos devem delegar às mesmas invariantes nas ordens aderentes ao novo motor. Não deixar um atalho de saída finalizar B enquanto A continua aberto.

## 8. Etapas, dependências e gates — TASK-048

| Etapa | Entrega | Dependência / gate de saída |
|---|---|---|
| 048.1 — Contrato e mapa da rota | Levantar o fluxo físico com operação/gestão conforme seção 12; fechar decisões abertas, transições, predecessores, autorização e mapear escritores de rastreamento. | Mapa operacional validado no trecho a implementar antes do código dependente; alinhar TASK-014 e ramos pendentes da TASK-002. |
| 048.2 — Banco e compatibilidade | Modo, eventos, idempotência e vínculos dos ciclos; migrations e índices justificados. | Contrato 048.1 e ensaio com dados antigos em desenvolvimento. |
| 048.3 — Motor e API | Serviço transacional, total/parcial, cadeia, entrada inicial/fim da rota e proteção dos endpoints antigos. | 048.2; testes de dependências, concorrência, idempotência e RBAC. |
| 048.4 — Operação e tickets | Opção na ordem, recebimento único, parcial/final, identificação física e feedback. | API 048.3; política de sessão/crachá e motivo definida. |
| 048.5 — Qualidade e casos especiais | Inspeções, Corte/Apoio, pausas, ocorrências, correção e retrabalho. | Regras da 048.1 e diagnóstico da TASK-022 nos caminhos afetados. |
| 048.6 — Visibilidade | Gestão/TV com vários setores, histórico, dossiê, eventos e indicadores corretos. | Contrato de eventos/métricas; alinhar TASK-016 e TASK-017. |
| 048.7 — Validação e entrega | Jornada total/parcial, compatibilidade, instrução operacional e PRs. | Checks técnicos e limitações registrados; ampliar TASK-023 com os novos cenários. |

TASK-014 e TASK-048 devem compartilhar a execução da rota: entregar a base antes ou junto da transferência, sem motores concorrentes. TASK-002 restringe os ramos cuja dependência ainda está indefinida; não inventar sua relação. TASK-016 deve consumir o mesmo snapshot e estado multissetorial. TASK-022 cobre os caminhos de Corte/Apoio afetados, sem ampliar para refatoração geral.

TASK-017 mantém suas definições históricas até decisão explícita; a sobreposição exige resolver métricas corretas antes da ativação das novas ordens. Dividir a implementação em PRs coerentes, mantendo partes incompletas fora da ativação operacional. Validação manual pendente não bloqueia automaticamente publicar PR; dependências técnicas e regras necessárias continuam sendo gates reais.

## 9. Critérios de aceite e verificações planejadas

- Total encerra origem e abre destino uma vez; não aceita parcial quando desativado.
- Parcial suporta A/B/C abertos e recebimentos sucessivos, sem quantidade/numeração ou porcentagem presumida.
- Com A aberto, C recebe parcial de B, mas não finaliza B; testar chamada direta na API e endpoints legados.
- Final A → B fecha apenas A. Final B → C depende de A concluído. C só conclui depois de B e demais condições finais.
- Paralelos/convergências verificam todos os predecessores obrigatórios aplicáveis; não misturam ramos, plantas ou tipos de lote.
- Caixa Teste não encerra Lote Principal e vice-versa.
- Retry, leitura dupla, dois operadores e conflito parcial/final não duplicam eventos nem produzem estado inconsistente; falha intermediária reverte tudo.
- Permissão ausente, ticket de outro contexto e modo adulterado são rejeitados pelo backend.
- Qualidade respeita liberação definida por envio; retrabalho/correção preservam histórico e cadeia.
- Ordens/códigos antigos seguem compatibilidade documentada; editar modelo não altera snapshot em execução.
- Validar fisicamente leitura e cópias dos tickets, materiais separados, rotina origem/destino, primeiro/último setor e fechamento sem nova remessa.
- Gestão, TV, histórico e dossiê mostram eventos e setores coerentes; WIP não duplica ordens e soma de sobreposição não vira tempo corrido.

Na implementação: executar Vitest do backend, testes de integração com PostgreSQL de desenvolvimento para transações/locks/migrations, builds backend/frontend e `git diff --check`. Validar autorização permitida/negada em API/interface e fluxo físico. Mocks não comprovam SQL, locks nem migrations. O backend atual já configura Vitest, apesar da orientação antiga de testes no AGENTS.md.

## 10. Registro da entrega e próximo passo

- Entregue: documentação funcional/técnica e vínculo com TASK-048 no plano ativo.
- Não implementado: código, contrato HTTP definitivo, telas, impressão ou banco.
- Nenhuma migration criada/aplicada; nenhuma consulta/escrita de banco. Builds e testes de aplicação não executados nesta entrega documental.
- Verificação documental: conferir cadeia A → B → C, distinguir decisões de propostas e executar `git diff --check`; registrar resultado real no plano ativo antes da entrega.
- Remoção local preexistente de `backend/trator.ts` preservada e excluída da entrega.
- Próximo passo: iniciar 048.1 pelo levantamento do chão de fábrica da seção 12, fechar decisões por área e atualizar os dois planos junto de cada entrega. Não marcar TASK-048 como concluída pela existência deste documento.

## 11. Aprendizado da simulação e validação conceitual — 30/10/2026

A usuária confirmou que a lógica e o funcionamento esperados são os da simulação, mas informou que os setores e o andamento apresentados não correspondem integralmente à realidade. Portanto, **a lógica total/parcial está validada conceitualmente; a sequência de setores, o fluxo físico e suas dependências ainda não estão validados**. Isso não representa aceite de funcionalidade implementada ou teste em produção.

### 11.1 Origem e limites do exemplo

- Modelo usado: Fila Disruptor II Heritage, código `3060908`, presente em `backend/src/database/seed.ts`.
- Planta Padrão e nomes dos setores também vieram do seed. Sua existência nesse arquivo não comprova cadastros atuais no banco nem sua aplicação à rotina real.
- Ordem `SIM-001`, horários e movimentações foram fictícios; não foi consultado o banco em execução.
- A rota do seed usada como contexto foi: Almoxarifado da Modelagem → Navalha → Corte Dublagem → Corte Ponte → Corte Lectra → Corte Atom → Corte Laser → Telas → Serigrafia → Apoio → Costura → Montagem → Laboratório.
- Essa sequência é referência de dados de preparação/teste, **não um mapa aprovado da fábrica**. Não utilizá-la para fixar predecessores ou implementar bloqueios sem o levantamento operacional.
- O exemplo assumiu etapas anteriores à Serigrafia concluídas e liberações de qualidade aplicáveis atendidas. Essas condições não foram verificadas em uma ordem real.

### 11.2 Memória do cenário apresentado

| Horário fictício | Acontecimento simulado | Efeito esperado |
|---|---|---|
| 08h | Apoio recebe parcial da Serigrafia. | Serigrafia e Apoio abertos. |
| 08h40 | Costura recebe parcial do Apoio. | Serigrafia, Apoio e Costura abertos. |
| 09h | Montagem recebe parcial da Costura. | Quatro setores abertos simultaneamente. |
| 09h15 | Montagem tenta receber final da Costura enquanto Apoio está aberto. | Fechamento da Costura impedido; colaborador pode confirmar explicitamente recebimento parcial para o material continuar trabalhando. |
| 09h30 | Apoio recebe final da Serigrafia. | Fecha somente Serigrafia. |
| 10h | Costura recebe final do Apoio. | Fecha somente Apoio, com seus predecessores concluídos. |
| 10h40 | Montagem recebe final da Costura. | Fecha somente Costura. |
| 11h30 | Laboratório recebe parcial da Montagem. | Montagem e Laboratório abertos. |
| 12h15 | Laboratório recebe final da Montagem. | Fecha somente Montagem. |
| 13h | Laboratório declara conclusão final. | Proposta de encerramento da última etapa, condicionada às regras de qualidade/fechamento ainda a detalhar. Não equivale à liberação automática para produção. |

Aprendizados preservados: terminar o material recebido até agora não significa terminar o setor; o anterior ainda pode enviar mais. Uma declaração final exige fechamento da cadeia anterior. Cada fechamento é explícito, nunca uma cascata automática. Recebimentos reais sucessivos geram eventos próprios com o mesmo ticket, sem quantificar o material. No total, o conjunto aguarda conclusão antes de avançar.

### 11.3 Decisões que continuam abertas

A validação da lógica não resolve automaticamente as escolhas da seção 5: identificação por crachá/sessão, motivo, inspeção por envio, configuração do modo, primeiro/último setor, paralelismo, correção/retrabalho, encerramento sem nova remessa e métricas. Também não define a relação real entre Bordado, Apoio, Serigrafia, Telas e demais tarefas preparatórias.

## 12. Próximo passo — entender o chão de fábrica (048.1)

### 12.1 Método proposto

1. Acompanhar uma ordem real do início ao fim com pelo menos um representante da operação e alguém da gestão, ou reconstruir esse percurso com seus relatos e documentos. Registrar a origem de cada informação; não afirmar visita, entrevista ou validação que não aconteceu.
2. Começar na abertura da ordem: quem abre, quem recebe a solicitação, quais preparações são necessárias e quando o material chega ao primeiro setor produtivo.
3. Levantar o caminho físico do material separadamente das tarefas de preparação. Produzir navalha ou preparar telas pode acontecer em paralelo e não representar recebimento do lote; confirmar com os responsáveis em vez de presumir essa relação.
4. Identificar setores efetivos, destinos permitidos, divisões e reuniões do material, dependências de término, responsáveis e exigências de qualidade.
5. Desenhar o mapa operacional com setas e condições reais, incluindo o que varia por modelo, planta, processo e Lote Principal/Caixa Teste.
6. Revisar com operação/gestão uma ordem comum e uma com exceções: avanço parcial, atividades paralelas, atraso, inspeção/reprovação ou retrabalho. Corrigir o mapa antes de adotá-lo como contrato.
7. Atualizar este plano e o plano ativo com evidências, regras confirmadas e perguntas ainda abertas. Escolher um trecho pequeno e representativo, com dependências compreendidas, para o primeiro piloto.

### 12.2 Roteiro para cada atividade/setor

| Informação a levantar | O que registrar |
|---|---|
| Nome usado na operação | Nome real e correspondência com o cadastro atual; registrar divergências. |
| Natureza da atividade | Material físico, preparação, aprovação ou outra tarefa; o que circula efetivamente. |
| Recebimento | De quem vem, quem recebe, como comunica e como identifica ordem/tipo de lote. |
| Trabalho realizado | Atividade e condição para considerar pronto o material recebido. |
| Saídas e destinos | Quem transporta, para quais setores e em quais condições. |
| Parcial e último envio | Quando pode enviar parte; quem sabe que não haverá mais envio e quem pode declarar isso. |
| Dependências de fechamento | Quais tarefas/setores realmente precisam terminar, incluindo ramos paralelos e convergências. |
| Validação e exceções | Inspeções, aprovações, retrabalho, retorno de material e como corrigem informes equivocados. |
| Identificação física e bipagem | Ticket que acompanha o material, local do leitor e rotina de identificação do colaborador. |
| Variações | Diferenças por modelo/planta e entre Lote Principal e Caixa Teste. |
| Evidência e estado | Fonte, responsável consultado, data, confirmado ou pendente; sem guardar credenciais/dados sensíveis. |

### 12.3 Resultado esperado e gate técnico

Entregar mapa do fluxo real, matriz de dependências de fechamento, correspondência com os cadastros/tickets atuais, decisões de responsabilidade e exceções, além dos cenários de validação. Não cadastrar uma ordem linear artificial apenas para encaixar a operação no sistema.

O código de execução dependente de setores/predecessores exige que esse trecho esteja compreendido e validado com o processo. O registro documental pode ser publicado enquanto o mapeamento continua pendente; a dependência bloqueia a implementação da regra desconhecida, não a publicação da documentação.

**Ponto de retomada:** solicitar a descrição real desde a abertura da ordem até a chegada do material ao primeiro setor produtivo, identificando pessoas por função, atividades e documentos/materiais que acompanham o processo. Levantamento ainda não realizado; nenhum fluxo real ou piloto foi aprovado nesta sessão.
