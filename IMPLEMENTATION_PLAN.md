# Plano de implementação — ERP Modelagem

**Atualizado em 30/10/2026.** Esta lista mantém trabalho que ainda requer decisão, implementação, integração ou validação. Tarefas já integradas e validadas foram removidas. Quando o código está na `main`, mas falta validação funcional ou de banco, a pendência aparece explicitamente.

## Regras de negócio pendentes

### Bordado, Apoio e bifurcação (TASK-002)
**Estado: decisão pendente.** Definir com o processo se Bordado e Apoio são substitutos, etapas paralelas ou subprocessos; esclarecer como Serigrafia determina a bifurcação e a Conferência Inicial, preservando Navalha e Almoxarifado de Modelagem. A regra deve vir da rota, sem configuração duplicada na ordem.

## Implementação e validações pendentes

### Tickets por setor e possível transferência parcial

**Tickets — integrado; validação física pendente.** A impressão dos grupos Lote Principal, Caixa Teste (quando habilitada) e Corte já está disponível. A impressão combinada foi conferida em um teste de duas páginas; os builds do backend e frontend e o carregamento do DataSource passaram, e a usuária confirmou que o `npm run dev` iniciou após as migrations. Ainda falta ler fisicamente os códigos, conferir o PDF combinado com os três grupos e validar o alinhamento do gabarito A4 na folha.

**Transferências parciais — planejamento autorizado pela usuária em 30/10/2026; implementação pendente (TASK-048).** O requisito evoluiu para fluxo total/parcial selecionável, sem controle de numeração ou quantidade, com transferência registrada no recebimento e fechamento em cadeia. O registro anterior de decisão gerencial pendente e de motivo obrigatório fica preservado como histórico: a usuária autorizou o planejamento atual; obrigatoriedade de motivo e política de sessão/crachá ainda precisam de definição. Ver [PLANO_FLUXO_TOTAL_PARCIAL.md](PLANO_FLUXO_TOTAL_PARCIAL.md).

### Fluxo total/parcial e fechamento em cadeia (TASK-048)

**Estado: lógica validada conceitualmente pela usuária; mapeamento do processo real pendente; funcionalidade não implementada.** Permitir A/B/C abertos simultaneamente por informes parciais, sem rastrear numeração/quantidade. Uma movimentação no recebimento atualiza origem/destino. Um recebimento final encerra a origem somente quando seus predecessores obrigatórios estiverem concluídos: B não encerra enquanto A estiver aberto, e C depende de B. Encerrar A não encerra B automaticamente.

Contrato, diagnóstico, decisões confirmadas/abertas, etapas 048.1–048.7 e critérios de aceite estão no [plano detalhado da raiz](PLANO_FLUXO_TOTAL_PARCIAL.md). Dependências: base de execução por snapshot da TASK-014 antes ou junto do motor; regras da TASK-002 para ramos ainda indefinidos; diagnóstico da TASK-022 nos caminhos de Corte/Apoio; adaptar TASK-016 ao estado multissetorial e TASK-017 às métricas com sobreposição; ampliar jornada TASK-023. Nenhuma sucessora dependente de contrato indefinido está liberada por este registro. Próximo passo: 048.1, levantar o fluxo físico desde a abertura da ordem com operação/gestão, separar preparação de circulação do material e validar o mapa no trecho a implementar. A usuária confirmou a lógica da simulação, mas informou que seus setores/andamento não correspondem integralmente à fábrica. O seed não é rota operacional aprovada. Cenário e roteiro de levantamento registrados nas seções 11–12 do plano detalhado.

### Indicador de Lead Time por modelo com tênis (TASK-032)
**Estado: integrado via PR #14; validações visuais e dos dados pendentes.** Confirmar com dados reais se o Lote Principal mais recente por modelo, ordenado pelos maiores Lead Times e limitado a dez resultados, representa a comparação desejada. Validar modelos sem identificador, marca ou Lead Time positivo; apresentação, seleção e detalhes; teclado e rolagem horizontal em telas estreitas.

### Execução da rota da ordem no backend (TASK-014)
**Estado: implementação pendente.** Usar o snapshot da ordem para validar etapas permitidas, sequência e condições; associar cada bipagem à etapa da ordem e manter compatibilidade com ordens antigas.

**Dependência atualizada em 30/10/2026:** compartilhar as regras com TASK-048; conclusão anterior obrigatória distingue transferência total de parcial e não pode impedir setores simultâneos no modo parcial. Fechamento final continua dependente da cadeia.

### Bipagem orientada à rota da ordem (TASK-015)
**Estado: integrada via PR #18; validação funcional pendente.** No ambiente operacional, testar operador comum e administrador; leitura de ticket seguida de crachá; entrada e saída; ticket fora da rota; crachá não cadastrado; código antigo da ordem com setor de sessão pertencente à rota; e ordem sem snapshot. O build do backend e frontend e os testes automatizados já passaram. Nenhuma migration foi criada para esta tarefa.

### TV de rastreamento usando o snapshot da ordem (TASK-016)
**Estado: implementação pendente.** Exibir snapshot e progresso real da ordem em vez da rota atual do modelo, preservando o histórico quando o modelo for editado.

**Contrato adicional da TASK-048:** representar múltiplos setores abertos e dependências, sem inferir localização exclusiva ou percentual de material. Integrar após disponibilidade do contrato de estado/eventos.

### Dados reais da Torre de Controle (TASK-017)
**Estado: implementação disponível na branch `feature/dados-reais-torre-controle`; validação com dados de produção pendente.** A análise confirmou que `GET /api/dashboard/kpis` consulta entidades reais, sem fixtures, mas ignorava a planta do usuário, não recebia filtros, agrupava setores somente pelo nome, preenchia Lead Time sem bipagens com um tipo de lote presumido, devolvia `totalRastreamentos` igual a `totalInspecoes`, representava duração ausente como zero e não correspondia ao contrato Swagger. O frontend também registrava o payload integral no console e não atualizava os KPIs após inspeções/retrabalhos.

Escopo aprovado: aplicar o escopo de planta conforme `ACESSAR_TODAS_PLANTAS`; oferecer filtros de planta, setor e período com consulta sem filtros preservando o comportamento geral; manter identidade do setor nas agregações; não inferir tipo de lote para ordem ainda sem bipagem; representar duração indisponível sem convertê-la em zero; corrigir o contrato documentado, remover o log de payload e atualizar os KPIs após gravações relevantes. Manter as regras atuais de status do WIP e de aprovação por concessão até confirmação de negócio. A validação disponível é no banco local de testes; validação com dados de produção depende de uma fonte de leitura ou extrato aprovado, ainda não fornecido.

O FPY continua calculado por registro de inspeção `SAIDA_SETOR` (não por peça), e `APROVADO_CONCESSAO` continua no numerador. O WIP mantém a regra existente de incluir todos os status exceto `REPROVADO`. Não houve confirmação para alterar essas definições. O Lead Time continua baseado na soma dos tempos das bipagens existentes; ordens sem bipagem permanecem no total de WIP, mas não são classificadas artificialmente como lote principal ou caixa teste.

### Filtros compactos da Torre de Controle (TASK-046)
**Estado: implementação disponível na branch `feature/dados-reais-torre-controle`; validação funcional autenticada pendente.** Depende dos filtros e do escopo autorizativo da TASK-017. O painel foi compactado e recolhido inicialmente, o bloco informativo de planta foi removido para usuários sem acesso global, e o seletor agora apresenta estados de carregamento, erro com nova tentativa e ausência de setores. O banco local de testes contém 19 setores ativos na única planta. A captura da usuária mostrou `404` em `GET /api/erp-modelagem/dashboard/filters`. A configuração atual do Vite encaminha `/api` ao gateway, e o backend publica as rotas em `/api` e `/`. Requisições locais sem token para Vite, gateway e backend responderam `401`, comportamento esperado da camada de autenticação; isso não confirma a resposta do handler autenticado. Como o backend usa `ts-node` sem reinício automático, um processo antigo é a hipótese mais provável para o `404`, ainda sem confirmação autenticada. Reiniciar o backend iniciado deste checkout e conferir a chamada no navegador. Não houve alteração de backend ou de banco.

### Histórico global de auditoria e movimentações (TASK-047)
**Estado: etapas 1, 2 e 3 implementadas nesta branch `feature/historico-global-auditoria`; migrations aplicadas somente no banco local de testes; ajuste de espaçamento implementado; SQL do histórico corrigido e executado com sucesso em leitura no banco local; validação visual/autenticada pela interface ainda pendente.** Reunir em uma tela as alterações relevantes de cadastros e as movimentações operacionais, mantendo autor, data, entidade, valores alterados e escopo de planta.

**Execução em três etapas:**
- **Etapa 1 — Fundação e cobertura dos eventos (implementada nesta branch):** adicionar escopo opcional de planta ao `audit_log`; criar serviço de gravação append-only dentro da transação da operação; registrar criação de modelos, alterações de previsão, alterações de peças do modelo e criação/alteração de rotas nos fluxos existentes. Guardar snapshots limitados aos campos de negócio necessários. Backfill somente para auditorias de ordens cuja planta possa ser identificada pela própria ordem. Inclui o preenchimento da planta nos eventos de SLA e remanejamento já existentes.
- **Etapa 2 — API unificada (implementada):** `GET /historico/movimentacoes` consolida e ordena eventos antes de paginar, com filtros de período inclusivo, planta, setor, categoria e busca; `GET /historico/filtros` entrega opções autorizadas. Fontes: `audit_log`, criação de ordens, entradas/saídas de rastreamento, inspeções, ocorrências/resoluções, checklists, validações, aprovações, divergências/resoluções, retrabalhos e etapas datadas de Corte/Apoio. Detalhes de inspeção, checklist e fechamento de Corte incluem itens e avaliações de peças persistidos. A permissão `TELA_HISTORICO_MOVIMENTACOES` protege a API; usuários com `ACESSAR_TODAS_PLANTAS` podem consultar todas ou filtrar uma planta, e os demais ficam limitados à própria planta. Não duplicar rastreamentos no `audit_log`.
- **Etapa 3 — Tela (implementada):** view `/dashboard/historico` e navegação RBAC com cronologia, filtros, paginação, estados de carregamento/erro/vazio e detalhes dos snapshots antes/depois. Validação funcional autenticada ainda pendente.

**Política confirmada pela usuária:** criar permissão de leitura dedicada; concedê-la inicialmente aos perfis `ADMIN` e `ADMIN_AUTOMACAO`, permitindo delegação pela gestão RBAC. Usuários sem acesso global veem apenas eventos da própria planta e eventos globais de modelos/catálogo de peças; eventos operacionais sem planta identificada não são tratados como globais. Usuários com `ACESSAR_TODAS_PLANTAS` podem consultar todas as plantas ou selecionar uma.

**Migrations e desempenho:** as migrations `1792604703742-AdicionaEscopoDePlantaNaAuditoria` e `1792604800000-AdicionaPermissaoHistoricoMovimentacoes` foram aplicadas em 21/10/2026 no banco local de testes, schema `erp_modelagem`. `migration:show` confirmou ambas aplicadas; consulta RBAC confirmou `TELA_HISTORICO_MOVIMENTACOES` permitido para `ADMIN` e `ADMIN_AUTOMACAO`. A consulta usa contagem de janela para evitar uma segunda varredura na paginação comum. Nenhum índice novo foi criado sem plano de consulta e volume representativo; medir com `EXPLAIN` antes de decidir novos índices.

**Limites e riscos:** mudanças anteriores sem auditoria não podem ser reconstruídas com precisão; registros existentes de rastreamento continuam sendo a fonte das bipagens e não são copiados ao `audit_log`. Algumas fontes guardam apenas o estado atual, então a tela não pode reconstruir transições antigas; marcos só são exibidos quando há timestamp persistido. O código atual não possui endpoint de edição manual do catálogo de peças; a cobertura se refere à composição de peças do modelo e ao remanejamento por ordem. Não registrar leituras HTTP, IPs nem dados sensíveis em snapshots.

### Auditoria de Corte, Apoio e dados simulados (TASK-022)
**Estado: análise pendente.** Identificar como telas e endpoints de Corte e Apoio são usados, localizar respostas fictícias e dados hardcoded, e registrar mudanças necessárias sem ampliar a auditoria para uma refatoração geral.

### Jornada integrada (TASK-023)
**Estado: validação pendente.** Validar o fluxo completo de modelo, peças, rota, ordem, bipagem e Torre, incluindo cadastros individuais, permissões, anexos, horários e integridade dos dados.

**Ampliação da TASK-048:** incluir fluxo total/parcial, cadeia A/B/C, recebimentos repetidos, qualidade, retrabalho, autorização, compatibilidade e leitura física; depende das respectivas etapas implementadas, não apenas do documento de planejamento.

## Verificação de migrations por ambiente

As migrations abaixo foram confirmadas somente no PostgreSQL local. O estado em outros ambientes não foi consultado; verificar cada ambiente antes de implantação:

- TASK-026: 1791980400000, 1791980500000, 1791980600000 e 1791980700000.
- TASK-027: 1791980800000.
- TASK-028: 1791981000000.
- TASK-030: 1791981100000 e 1791981200000.
- TASK-045: 1792161500000, aplicada no banco local de testes (`postgres`, schema `erp_modelagem`). O estado em outros ambientes não foi consultado; confirmar banco e schema antes de aplicar.

### Renovação da sessão DASS (TASK-031)
**Estado: integrada via PR #15; validação funcional pendente.** Confirmar no navegador e em HTTPS o comportamento dos cookies; testar renovação após expiração, retry HTTP único, reconexão do WebSocket após interrupção de rede e logout. Não houve teste de integração com o DASS.

### Preservar sessão em falhas transitórias de autenticação (TASK-033)
**Estado: integrado na `main` (commit `778d743`); validação funcional pendente.** Verificar timeout, falha de rede e resposta `5xx` com perfil em cache e sem perfil em cache; tentativa de recuperação; rejeição definitiva do refresh token; e reconexão da TV. Confirmar os códigos de resposta da sessão real antes de atribuir causas a logout observado.

### Corrigir resolução de `pg_trgm` na migration de índices (TASK-043)
**Estado: integrada via PR #18; validação de banco pendente.** O diagnóstico anterior confirmou erro PostgreSQL `42704` ao resolver `gin_trgm_ops`, que impedia a migration e, por encadeamento do comando `dev`, a inicialização da API. A migration `1792161400000-OtimizacaoIndicesEBuscaTrigram` foi ajustada para criar a extensão no schema configurado e qualificar a classe de operadores pelo schema real da extensão. Próximo passo: validar em banco de desenvolvimento o registro da migration, a extensão `pg_trgm`, a classe de operadores e os índices no schema `erp_modelagem`.

### Verificar aderência do índice trigram à busca do catálogo (TASK-044)
**Estado: análise pendente; depende da validação de TASK-043.** A busca de `GET /catalogo-pecas` usa `LOWER(p.nome)`, `LOWER(p.numero)` e `LOWER(p.codigo_original)`, enquanto a migration declara índice trigram sobre `nome` sem `LOWER` e não declara índices trigram nos outros dois campos. Usar `EXPLAIN` para confirmar se a busca server-side usa o índice esperado e registrar eventual ajuste em escopo próprio.

## Registro da revisão anterior — PR #21

- Escopo desta entrega: remover da lista ativa os trabalhos concluídos e manter decisões, implementações, integrações e validações ainda pendentes.
- Nenhum código de aplicação, configuração ou migration foi alterado; nenhuma migration foi criada ou aplicada nesta revisão.
- `git diff --check` aprovado. Builds e testes da aplicação não foram executados por se tratar de uma alteração documental.
- Próximo passo: seguir as pendências acima, sem tratar validação manual ou de banco como já executada.

## Registro desta revisão

- Escopo: verificar a aplicação da migration da TASK-045 no banco de testes e corrigir o status desatualizado no plano.
- A conexão configurada identificou o banco `postgres`, schema atual `erp_modelagem` e `search_path` `erp_modelagem,public`; a usuária já havia confirmado este alvo como banco de testes.
- A tabela `erp_modelagem.migrations` contém `RemoveSetoresCorteRecebimentoSeparacao1792161500000`. A consulta somente de leitura encontrou zero opções correspondentes em `config_opcoes` e zero setores correspondentes em `setores`.
- A verificação anterior à revisão registrou zero referências de rota após a limpeza; referências de rota não foram reconsultadas nesta revisão.
- Nenhuma migration foi executada e nenhum arquivo de aplicação foi alterado. O registro em `TASK-045` foi removido da lista ativa; a migration permanece registrada acima como aplicada somente no ambiente local de testes, com demais ambientes pendentes de verificação.
- `git diff --check` aprovado. Builds e testes não foram executados por se tratar de uma alteração documental.
- Próximo passo: antes de aplicar a migration em outro ambiente, confirmar o banco e o schema de destino; seguir as demais pendências do plano.

## Registro da implementação — TASK-017

- Escopo: adicionar escopo por planta, filtros de planta/setor/período e corrigir a leitura/agregação dos indicadores da Torre de Controle.
- `GET /api/dashboard/kpis` aplica `ACESSAR_TODAS_PLANTAS` ou a planta do usuário, aceita filtros validados, usa o snapshot de rota quando disponível para o filtro de setor e mantém os dados agrupados por identidade de setor e planta. `GET /api/dashboard/filters` fornece opções dentro do mesmo escopo.
- Inspeções continuam medidas por registro de inspeção; reworks sem duração completa são apresentados como indisponíveis; ordens sem bipagens continuam no WIP, mas não entram nos Lead Times por lote. Status de WIP e aprovação por concessão preservam as fórmulas existentes.
- O frontend não registra mais o payload integral e recebe atualização via WebSocket após salvar inspeções/retrabalhos. A documentação Swagger foi alinhada ao contrato retornado.
- Sem migrations e sem alteração do banco. Não houve consulta ao banco de produção. O banco local de testes analisado tem poucos registros de qualidade e nenhum volume suficiente de ocorrências/retrabalhos para validar esses indicadores de produção.
- Validações técnicas: builds backend e frontend; `npm test` (8 arquivos, 51 testes); `git diff --check`. A validação funcional em navegador e a conferência dos resultados com registros de produção permanecem pendentes.
- Próximo passo: disponibilizar extrato anonimizado ou conexão somente leitura aprovada para validar os indicadores de produção; revisar a definição de status do WIP e tratamento de concessão se o negócio desejar alterar as regras atuais.

## Registro da implementação — TASK-046

- Escopo: reduzir o espaço ocupado pelos filtros da Torre de Controle e esclarecer por que o seletor de setor não apresenta opções.
- Em `frontend/src/views/DashboardGerencialView.vue`, os filtros passaram a iniciar recolhidos com um resumo das seleções ativas. A área expandida usa espaçamento menor e não exibe o bloco de planta não interativo para usuários restritos. O seletor apresenta carregamento, falha com ação para tentar novamente e lista vazia no escopo autorizado.
- Consulta somente leitura ao banco de testes: banco `postgres`, schema `erp_modelagem`, uma planta e 19 setores ativos. O código atual de `GET /dashboard/filters` consulta setores vinculados às plantas autorizadas; a resposta HTTP da sessão da usuária não pôde ser inspecionada porque não havia navegador disponível nesta sessão. Portanto, falha do endpoint/processo antigo permanece hipótese, não confirmação.
- O script `backend/package.json` executa `ts-node src/server.ts` sem watcher; um processo iniciado antes da atualização não carrega alterações do backend automaticamente. Reiniciar a API e conferir a chamada de rede é necessário para validar a causa em execução.
- Sem alteração no backend, sem migration e sem escrita no banco. Validações: `frontend: npm run build` aprovado; `git diff --check` aprovado. Builds do backend e testes automatizados não foram executados porque não houve alteração de backend e o projeto não configura testes de frontend.
- Próximo passo: validar no navegador a resposta de `/api/dashboard/filters` e a lista de setores para usuário restrito e administrador, após reiniciar o backend; se a resposta continuar vazia ou falhar, investigar o status e payload retornados antes de alterar a API.

## Registro da implementação — TASK-047, Etapa 1

- Escopo: estabelecer gravação transacional de auditoria e cobrir os fluxos existentes de criação de modelo, previsão de corte, composição de peças e rotas.
- Adicionados `planta_id` nullable em `audit_log`, o serviço central `registrarAuditoria` e a migration `1792604703742-AdicionaEscopoDePlantaNaAuditoria`. O backfill associa somente logs de `ordens_teste` às ordens existentes no schema `erp_modelagem`; a migration foi criada, mas não aplicada a nenhum banco.
- Eventos gravados na mesma transação de negócio: criação simples e completa de modelos, modelo e rota no fluxo de novo teste, alteração da previsão de corte, alteração da composição de peças, criação/atualização versionada de rota e criação de item do catálogo. Eventos de SLA e remanejamento por ordem também recebem o escopo da planta. Alterações globais usam planta nula.
- Snapshots incluem campos de negócio necessários para identificar a alteração; peças são ordenadas por ID e não geram evento quando não houve mudança. O evento e a operação principal falham juntos se a gravação de auditoria falhar.
- Validações: `backend npm run build` aprovado; `backend npm test` aprovado (10 arquivos, 54 testes); `git diff --check` aprovado. Nenhuma migration ou escrita de banco foi executada; não houve validação funcional autenticada.
- Limitação confirmada no código: não existe endpoint de edição manual de itens do catálogo de peças. A etapa cobre edição da composição do modelo, além da criação no catálogo; alterações por importação de catálogo não são registradas como eventos de usuário.
- Fora desta etapa: endpoint unificado/paginado e tela de histórico. A política de visibilidade e a permissão RBAC foram confirmadas pela usuária; etapas 2 e 3 estão em implementação nesta branch.

## Registro da implementação — TASK-047, Etapas 2 e 3

- A usuária confirmou a política de acesso: permissão de leitura dedicada, escopo por planta e visibilidade de eventos globais de modelos/catálogo para usuários sem acesso global. A permissão será concedida inicialmente aos perfis `ADMIN` e `ADMIN_AUTOMACAO` e poderá ser delegada pela gestão RBAC.
- Entregues `GET /historico/filtros`, `GET /historico/movimentacoes`, a view cronológica e navegação protegidas por `TELA_HISTORICO_MOVIMENTACOES`; o escopo de planta e a visibilidade de eventos globais são aplicados no backend. O SQL une as tabelas operacionais existentes e pagina por data/id; entradas e saídas do rastreamento são mostradas como eventos sem criar registros duplicados de auditoria. Os detalhes incluem avaliações individuais de peças e respostas dos itens de checklist.
- Migrations criadas: `1792604703742-AdicionaEscopoDePlantaNaAuditoria` e `1792604800000-AdicionaPermissaoHistoricoMovimentacoes`. No momento desta implementação, ainda não haviam sido aplicadas.
- Validações técnicas: backend `npm test` aprovado (12 arquivos, 59 testes); backend `npm run build` aprovado; frontend `npm run build` aprovado; `git diff --check` aprovado. Os testes de autorização e query usam mocks; não foi executada consulta autenticada ao PostgreSQL nem validação visual no navegador.
- Limitação de desempenho: não há `EXPLAIN` ou volume representativo nesta revisão; índices adicionais ficam para depois da medição, pois criá-los sem conhecer tamanho/carga das tabelas pode adicionar custo de escrita e de migration.
- Próximo passo: validar usuários restritos/admin, filtros, paginação e os eventos de modelo, rota, peça, bipagem, qualidade e ocorrência. Conferir `EXPLAIN` com dados representativos para decidir índices.

## Registro da habilitação do histórico no banco de testes — 21/10/2026

- Branch confirmada: `feature/historico-global-auditoria`; o item **Histórico de Movimentações** já está no menu lateral sob o cabeçalho **Administração** e usa a permissão `TELA_HISTORICO_MOVIMENTACOES`.
- A consulta somente leitura `migration:show` identificou as duas migrations como pendentes. Depois de aplicadas no banco local de testes confirmado pela usuária (banco `postgres`, schema `erp_modelagem`), a mesma consulta listou ambas como executadas: `1792604703742-AdicionaEscopoDePlantaNaAuditoria` e `1792604800000-AdicionaPermissaoHistoricoMovimentacoes`.
- Consulta RBAC pós-migration confirmou a permissão global `TELA_HISTORICO_MOVIMENTACOES` como `permitido = true` para os perfis `ADMIN` e `ADMIN_AUTOMACAO`.
- Nenhum build ou teste automatizado foi repetido nesta operação, pois o código não foi alterado. A validação autenticada e visual da tela permanece pendente; ao reabrir a aplicação, atualizar a sessão para carregar as permissões atuais.
- Não foram executadas migrations em produção nem em outros schemas.
- Próximo passo: acessar `/dashboard/historico` com perfil autorizado e validar renderização, filtros, paginação e consulta autenticada; medir `EXPLAIN` com volume representativo antes de avaliar índices.

## Registro do 404 e ajuste visual — TASK-047, 22/10/2026

- A captura mostrou `404 Not Found` em `GET /api/erp-modelagem/historico/filtros`. O frontend usa esse prefixo; o Vite encaminha `/api` ao `GATEWAY_URL` (padrão local `http://localhost:2399`), e o backend desta branch monta as rotas em `/api` e `/` e registra `/historico/filtros`.
- A branch atual é `feature/historico-global-auditoria`; `origin/main` não contém a rota e o PR #24 continua aberto. O processo que atendia a porta `3001` era `node .../ts-node src/server.ts` no diretório deste backend; antes do reinício, GET sem token a `/historico/filtros` retornou `404`. Isso confirmou que o processo em memória não havia carregado a rota da branch atual. A falta de permissão não era a causa: o middleware retorna `403` quando nega acesso.
- O espaçamento visual excessivo vinha do padding do container geral somado ao padding próprio da tela, além da margem do cabeçalho. Ajustado o container da tela para reutilizar as gutters do layout e reduzida a distância entre cabeçalho e filtros.
- Nenhuma rota de API, proxy ou permissão foi alterada, pois o contrato do código atual é consistente. O backend foi reiniciado com `npm run dev`; o comando informou que não havia migrations pendentes e a API iniciou na porta `3001`.
- Após o reinício, GETs sem token a `/historico/filtros` no backend, a `/api/erp-modelagem/historico/filtros` no gateway e a `/api/erp-modelagem/historico/filtros` no Vite retornaram `401`, comportamento esperado sem credenciais e evidência de que a rota agora é encontrada em toda a cadeia. Nenhuma migration foi executada nesta correção.
- Validação de código: `frontend npm run build` aprovado e `git diff --check` aprovado. Nenhuma rota de backend foi alterada e não foram repetidos build/testes do backend. A validação com sessão autenticada e revisão visual no navegador ainda não foi executada.
- Próximo passo: recarregar `/dashboard/historico` com a sessão autenticada e conferir os filtros e a lista de movimentações.

## Registro da análise do 404 — TASK-046

- A captura reportou `404 Not Found` para `http://localhost:5173/api/erp-modelagem/dashboard/filters`. O frontend usa esse prefixo; o Vite encaminha `/api` para `GATEWAY_URL` (padrão local `localhost:2399`), e o Express monta as rotas em `/api` e `/`.
- O código fonte da branch registra `/dashboard/filters` protegido por autenticação e permissão `TELA_TORRE_CONTROLE`. Consultas locais GET sem token ao Vite (`:5173`), gateway (`:2399`) e backend (`:3001`) retornaram `401`, não `404`. A autenticação executa no prefixo `/dashboard` antes do roteamento da ação; portanto, esse resultado só confirma que as requisições alcançam a camada protegida e não prova o retorno autenticado do handler.
- A ausência de reinício automático no script `backend: npm run dev` torna um processo iniciado antes da atualização a hipótese mais provável para a captura, mas a resposta da sessão autenticada ainda não foi verificada. Não alterei código neste diagnóstico.
- Próximo passo: reiniciar a API a partir deste checkout e conferir no navegador a resposta autenticada e o array `setores`; se persistir o `404`, confirmar qual `GATEWAY_URL` está carregado pelo Vite e qual instância/branch do backend atende a porta `3001`.

## Registro da correção do 500 — TASK-047, 22/10/2026

- A chamada autenticada a `GET /historico/movimentacoes?pagina=1&limite=25` retornou `500`; o backend registrou SQLSTATE `42703` porque o SQL referenciava `rastreamento.tipo_lote`, enquanto o schema define a coluna como `"tipoLote"`. O endpoint de filtros respondeu `200` na mesma sessão.
- A inspeção da migration inicial e das entidades confirmou mais referências com nome incompatível no mesmo SQL: `inspecao.tipo_inspecao` e `inspecao.tipo_lote`; as colunas são `"tipoInspecao"` e `"tipoLote"`.
- A primeira execução de validação somente leitura, após corrigir essas quatro referências, revelou outra coluna inexistente: `estacao.nome`. A entidade/migration definem `descricao` opcional e `codigo` obrigatório; os três usos agora empregam `COALESCE(estacao.descricao, estacao.codigo)`.
- Uma nova execução revelou que `LOWER(etapa.etapa)` recebe um enum (`etapas_corte_etapa_enum`) e não texto; os três rótulos de Corte/Apoio agora convertem `etapa.etapa::text` antes de normalizar.
- Sem alteração de rotas, autorização ou banco; nenhuma migration necessária. `npm test` direcionado aos testes de serviço e controller: 2 arquivos e 5 testes aprovados. `npm run build` do backend aprovado.
- Consulta somente leitura via `buscarMovimentacoes` no banco local executou sem erro; retornou 1 item na amostra e total de 141 registros. O processo da API foi reiniciado com `ts-node src/server.ts` sem executar migrations e iniciou na porta `3001`.
- `git diff --check` aprovado. Não foi feita chamada autenticada à interface após o reinício; validação visual/autenticada continua pendente. Nenhum registro ou migration foi alterado nesta correção.
- Próximo passo: conferir `/dashboard/historico` com uma sessão renovada e atualizar a descrição do PR #24.

## Registro do planejamento — TASK-048, 30/10/2026

- Escopo: documentar fluxo total/parcial declaratório, sem numeração/quantidade, transferência única no recebimento e fechamento em cadeia. Criado `PLANO_FLUXO_TOTAL_PARCIAL.md` na raiz; decisões abertas, contratos propostos, módulos afetados, etapas 048.1–048.7 e critérios de aceite registrados.
- Branch documental: `feature/plano-fluxo-total-parcial`, criada a partir do checkout `main` em `cd50646`. A remoção preexistente de `backend/trator.ts` foi preservada e está fora desta entrega.
- Revisão documental da sequência A → B → C e vínculos relativos realizada; `git diff --check` aprovado nesta revisão. Conferir também o diff preparado antes do commit.
- Nenhum código de aplicação alterado, nenhuma migration criada/aplicada e nenhuma consulta ou escrita no banco. Builds/testes não executados por se tratar de documentação; o plano registra os checks necessários para a implementação futura.
- TASK-048 permanece com implementação pendente. As dependências de execução da rota, visibilidade, qualidade e jornada estão registradas; decisões abertas não foram tratadas como aprovadas.
- Próximo passo: executar 048.1 e consolidar as regras pendentes antes do código dependente. Publicação desta documentação segue commit/push/PR, sem presumir revisão, merge ou aceite da funcionalidade.

## Aprendizado da simulação — TASK-048, 30/10/2026

- A usuária validou conceitualmente a lógica total/parcial e o fechamento em cadeia, mas apontou divergências entre os setores/andamento do exemplo e o chão de fábrica. Isso não é aceite de implementação, teste funcional ou aprovação da rota do seed.
- Atualizado `PLANO_FLUXO_TOTAL_PARCIAL.md` com origem e limites dos dados, memória da simulação fictícia SIM-001, decisões ainda abertas e roteiro para mapear uma ordem real, distinguindo tarefas preparatórias de movimentações de material.
- Mapeamento/entrevistas ainda não realizados. Próximo passo: levantar da abertura da ordem ao primeiro setor produtivo, depois validar dependências reais e escolher trecho para piloto. Código dependente de uma relação desconhecida aguarda a definição dessa relação.
- Entrega somente documental na branch `feature/plano-fluxo-total-parcial`; PR #25 aberto na entrega anterior, sem pressupor merge/revisão. Remoção preexistente de `backend/trator.ts` preservada e fora do escopo.
- Nenhum código ou banco alterado; nenhuma migration criada/aplicada. Builds/testes de aplicação não executados por ser documentação. Verificação desta revisão: leitura cruzada de decisões, exemplo e próximo passo realizada; `git diff --check` aprovado.
