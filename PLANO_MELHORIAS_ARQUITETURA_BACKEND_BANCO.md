# Plano Mestre de Arquitetura, Backend, Banco de Dados e Otimização — ERP Modelagem (v2.0)

> **Documento Estratégico e Roteiro Técnico de Evolução**  
> **Frameworks Aplicados**: *Architecture Decision Framework*, *Trade-off Analysis*, *API Security Best Practices*, *Database Design*, *KPI Dashboard Design* e *Business Analysis*.  
> **Ambiente**: Chão de Fábrica Industrial / Prototipagem de Calçados (Grupo DASS).  
> **Stack Base**: Express 5 · TypeScript 6 · TypeORM 1.0 · PostgreSQL 13+ · Socket.IO 4 · Vue 3 · Vite 8 · Puppeteer 25 · Redis 7.

---

## 1. Contexto Executivo e Diagnóstico de Engenharia

O **ERP de Modelagem** é a espinha dorsal operacional para o desenvolvimento, prototipagem e validação das Ordens de Teste (OP piloto) de calçados das marcas do Grupo DASS (*Nike, Fila, Adidas, Olympikus, Mizuno, Osklen*).

Embora a aplicação já conte com recursos robustos (leitura de código de barras em quiosque, bifurcação Caixa Teste / Lote Principal, auditoria com escopo de planta e Torre de Controle em tempo real via WebSocket), a evolução acelerada introduziu **acoplamentos críticos**, **lógicas de negócio fixadas em código (hardcoded)**, **controladores sobrecarregados** e **oportunidades expressivas de otimização de banco de dados e concorrência**.

Este plano detalha **o que melhorar**, **por que melhorar** e **como executar** em etapas claras e seguras.

---

## 2. Pontos de Melhoria por Dimensão

```mermaid
flowchart TD
    subgraph P1["1. Arquitetura & Domínio"]
        A1["Motor de Configurações Dinâmicas (Zero Hardcode)"]
        A2["Máquina de Estados & Arquitetura Dual (Total / Parcial TASK-048)"]
        A3["Separação Estrita de Camadas (Repo/Service)"]
        A4["Arquitetura Orientada a Eventos (Domain Events)"]
    end

    subgraph P2["2. Backend & API"]
        B1["Validação Estrita com Zod em 100% das Rotas"]
        B2["Worker Pool Assíncrono para Puppeteer / PDF"]
        B3["Observabilidade e Logs Estruturados (Pino + Correlation ID)"]
        B4["Padronização de Erros e Documentação OpenAPI 3"]
    end

    subgraph P3["3. Banco de Dados & Modelagem"]
        D1["Tabelas de Configurações Tipadas com Auditoria"]
        D2["Tabela de Transições de Fluxo & Eventos de Transferência"]
        D3["Padronização de Chaves Primárias (UUIDv7)"]
        D4["Índices Compostos e Prevenção de Table Scans"]
        D5["Controle de Concorrência na Bipagem (Pessimistic Lock)"]
    end

    subgraph P4["4. Otimização & Performance"]
        O1["Cache em Memória com Redis (Catálogos e RBAC)"]
        O2["Escalabilidade de WebSockets via Redis Adapter"]
        O3["Eliminação de N+1 Queries e Subqueries no Dashboard"]
        O4["Bundle Optimization & Asset Pipeline no Frontend"]
    end

    P1 --> P2
    P2 --> P3
    P3 --> P4
```

---

### 2.1 Dimensão 1: Arquitetura & Domínio

#### Ponto 1.1: Eliminação de Hardcode Operacional e Criação da Aba Configurações
- **Diagnóstico Atual**:
  - `backend/src/controllers/configuracoes.controller.ts` retorna dados estáticos mockados e o método `updateConfiguracao` não persiste no banco.
  - Enums no código (`OrdemTesteStatus`, `AcaoSetor`, etapas de corte) exigem novas migrações e deploys de código a cada novo subsetor fabril ou regra de avanço.
  - Ações do RBAC e nomes de telas estão duplicados entre backend e frontend.
- **Proposta Arquitetural**:
  - Migrar todas as regras de negócio voláteis (SLA por setor, tolerâncias, tipos de material, motivos de reprovação, impressoras padrão) para o banco de dados.
  - Implementar o backend de suporte para a **Aba de Configurações**, garantindo que o chão de fábrica adapte o processo sem intervenção de desenvolvimento.

#### Ponto 1.2: Máquina de Estados para Ciclo de Vida da Ordem e Rastreamento
- **Diagnóstico Atual**:
  - `backend/src/controllers/rastreamentos.controller.ts` ultrapassava 900 linhas, contendo dezenas de `if`s aninhados para validar avanço de rota, retrocessos, handoff automático e setores simultâneos.
  - Regras do fluxo parcial/total (TASK-048) correm sério risco de gerar regressões se continuarem acopladas diretamente ao controlador HTTP.
- **Proposta Arquitetural**:
  - Implementar o padrão **State Machine** (`OrderStateMachine` e `TrackingStateMachine`).
  - O controlador apenas recebe o comando de bipagem; a máquina de estados valida transições permitidas, pré-condições (checklists concluídos, etapas anteriores obrigatórias) e aplica o avanço de forma determinística e testável isoladamente.

#### Ponto 1.2.1: Arquitetura Dual: Coexistência de Fluxo Total e Fluxo Parcial (TASK-048)
- **Diagnóstico e Necessidade do Chão de Fábrica**:
  - A operação real do calçado não avança exclusivamente em bloco fechado (Fluxo Total). Em ordens maiores ou com gargalos, lotes físicos precisam ser divididos e avançar parcialmente para setores posteriores (ex.: parte do cabedal cortado já segue para silk/apoio/costura enquanto o restante continua na navalha/corte).
  - O ERP deve suportar **ambos os comportamentos simultaneamente**, definidos na ordem pelo parâmetro `permitir_avanco_parcial`.
- **Definição Funcional & Regras de Domínio**:
  - **Opção 1 — Fluxo Total (Em Bloco)**:
    - O lote avança integralmente após a conclusão de 100% das tarefas e inspeções do setor.
    - Utiliza o ciclo clássico de bipagem de entrada e saída. Apenas uma etapa sequencial fica aberta por vez.
  - **Opção 2 — Fluxo Parcial (Avanço Declaratório TASK-048)**:
    - **Sem contagem de pares ou volumes**: O acompanhamento é declaratório no recebimento no destino.
    - **Ponto Único de Transferência**: O colaborador lê o ticket físico no setor de **destino**.
    - **Declaração Operacional**:
      - *Recebimento Parcial*: *"Ainda há material na origem"* $\rightarrow$ abre o destino e **mantém a origem aberta** (`EM_PROCESSO`).
      - *Recebimento Final*: *"Não haverá mais envio da origem"* $\rightarrow$ abre o destino e **solicita o encerramento da origem**.
    - **Fechamento Encadeado (Cadeia de Predecessores)**:
      - O encerramento de um setor $B$ só é permitido se todos os seus predecessores obrigatórios (ex.: $A$) já estiverem **Concluídos**.
      - Se $A$ ainda estiver aberto, o encerramento de $B$ é **bloqueado**, alertando o operador: *"Bloqueio: O setor A ainda está aberto. Deseja registrar como recebimento parcial?"*.
    - **Simultaneidade Multissetorial**: Setores $A$, $B$ e $C$ podem estar abertos simultaneamente na mesma ordem sem bloqueios prematuros.
    - **Idempotência com Mesmo Ticket**: Leituras sucessivas do mesmo ticket geram eventos distintos de transferência sem duplicar incorretamente entradas nem sobrescrever o autor da primeira leitura.
    - **Primeiro e Último Setor**: O primeiro setor tem entrada física inicial; o último setor possui ação explícita de *Conclusão Final*, verificando cadeia e qualidade.

#### Ponto 1.3: Separação Estrita de Camadas (Clean Layering & Repository Pattern)
- **Diagnóstico Atual**:
  - Rotas executam lógica de banco diretamente (ex.: `routes/configuracoes.routes.ts` com imports dinâmicos de `AppDataSource` dentro do handler).
  - Controladores realizam consultas complexas de banco via `createQueryBuilder` (ex.: `dashboard.controller.ts` e `admin.controller.ts`).
- **Proposta Arquitetural**:
  - Criar camada formal de **Repositories / Query Services** para isolar as consultas SQL e abstrair o TypeORM da camada HTTP.
  - Controllers devem apenas: *Receber Request -> Validar DTO -> Chamar Service -> Responder HTTP*.

#### Ponto 1.4: Arquitetura Orientada a Eventos (Domain Events & Pub/Sub)
- **Diagnóstico Atual**:
  - Dentro de um mesmo bloco de bipagem no controller são chamados: gravação de rastreamento, cálculo de SLA, gravação de auditoria e emissão de WebSocket direta.
  - Se a emissão de WebSocket ou cálculo falhar, compromete a transação da bipagem.
- **Proposta Arquitetural**:
  - Adotar emissão desacoplada de eventos de domínio internos (ex.: `OrderStepCompletedEvent`, `QualityIssueReportedEvent`).
  - Listeners dedicados cuidam da notificação via WebSocket, atualização de métricas da Torre de Controle e envio de alertas por e-mail de forma assíncrona.

---

### 2.2 Dimensão 2: Backend & API

#### Ponto 2.1: Validação Abrangente com Zod e DTOs Tipados
- **Diagnóstico Atual**:
  - Alguns endpoints usam Zod (`schemas/modelo.schema.ts`), enquanto outros validam IDs e payloads manualmente através de `if (!campo) return res.status(400)`.
- **Proposta Arquitetural**:
  - Implementar middleware genérico de validação `validateRequest({ body, query, params })` baseado em Zod para 100% das rotas.
  - Eliminar validações repetitivas de UUID e campos obrigatórios de dentro dos controllers.

#### Ponto 2.2: Fila Assíncrona e Pool Gerenciado para Puppeteer
- **Diagnóstico Atual**:
  - `backend/src/services/puppeteer.service.ts` gera PDFs de etiquetas e crachões diretamente no processo da API.
  - Em picos de liberação de lotes no PCP (ex.: impressão em lote de 50+ etiquetas), o uso de CPU e memória do Chromium causa engasgos na API Express.
- **Proposta Arquitetural**:
  - Isolar a geração de documentos pesados em um Worker assíncrono utilizando filas (Redis + BullMQ).
  - Reutilizar um pool fixo de abas/instâncias do Chromium (Puppeteer Cluster), evitando inicializações frias a cada impressão.

#### Ponto 2.3: Observabilidade, Logs Estruturados e Correlation ID
- **Diagnóstico Atual**:
  - O Pino está configurado, mas existem dezenas de `console.log` e `console.warn` espalhados pelo código (ex.: `websocket.service.ts`, `seedCatalogoPecas.ts`).
  - Falta propagação padronizada do header `X-Correlation-Id` entre Gateway, Backend e WebSocket para rastrear requisições ponta a ponta.
- **Proposta Arquitetural**:
  - Substituir todos os `console.*` por chamadas estruturadas do Pino Logger com metadados (`plantaId`, `userId`, `ordemId`, `traceId`).
  - Injetar middleware de Correlation ID na entrada de cada requisição.

---

### 2.3 Dimensão 3: Banco de Dados & Modelagem (PostgreSQL & TypeORM)

#### Ponto 3.1: Tabelas de Configuração Tipadas e Histórico
- **Diagnóstico Atual**:
  - A tabela atual `config_opcoes` armazena apenas `label` e `valor` (string simples), incapaz de representar números, booleanos, tempos ou objetos JSON com esquemas de validação.
- **Proposta de Modelagem**:
  - Criar as tabelas recomendadas pelo plano de negócio:
    - `erp_modelagem.configuracoes_sistema`:
      - `id` (UUID), `chave` (varchar, unique), `categoria` (varchar), `tipo` (`string | number | boolean | json`), `valor_json` (jsonb), `escopo` (`global | planta | setor`), `escopo_id` (uuid nullable), `schema_validacao` (jsonb), `editavel` (bool), `versao` (int).
    - `erp_modelagem.configuracao_historico`:
      - `id` (UUID), `configuracao_id` (UUID), `valor_anterior` (jsonb), `valor_novo` (jsonb), `usuario_id` (UUID), `justificativa` (text), `created_at` (timestamp).

#### Ponto 3.2: Tabela de Transições de Fluxo de Produção (`transicoes_fluxo`)
- **Proposta de Modelagem**:
  - Tabela para desacoplar a lógica de avanço de ordens:
    - `id` (UUID), `status_origem` (varchar), `status_destino` (varchar), `acao_necessaria` (varchar), `permissao_necessaria` (varchar), `exige_checklist` (boolean), `bloqueia_se_divergencia` (boolean), `ativo` (boolean).
  - Isso transforma as regras do chão de fábrica em parâmetros configuráveis via interface de administração.

#### Ponto 3.2.1: Tabela de Eventos de Transferência (`eventos_transferencia`) e Modo na Ordem
- **Proposta de Modelagem para o Fluxo Parcial (TASK-048)**:
  - Adicionar na tabela `erp_modelagem.ordens_teste`:
    - `permitir_avanco_parcial` (boolean NOT NULL DEFAULT false): Seleciona o modo da ordem entre **Fluxo Total** (false) e **Fluxo Parcial** (true).
  - Criar a tabela `erp_modelagem.eventos_transferencia` (com UUIDv7):
    - `id` (uuid PRIMARY KEY)
    - `chave_idempotencia` (varchar(100) NOT NULL UNIQUE)
    - `ordem_teste_id` (uuid NOT NULL REFERENCES ordens_teste)
    - `planta_id` (uuid NOT NULL REFERENCES plantas)
    - `tipo_lote` (varchar(30) NOT NULL)
    - `setor_origem_id` (uuid NOT NULL REFERENCES setores)
    - `setor_destino_id` (uuid NOT NULL REFERENCES setores)
    - `declaracao` (varchar(20) NOT NULL): `'PARCIAL'` ou `'FINAL'`
    - `operador_id` (uuid NOT NULL REFERENCES usuarios)
    - `observacao` (text NULL)
    - `created_at` (TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now())
  - **Índices Estratégicos**:
    ```sql
    CREATE INDEX idx_eventos_transferencia_ordem_lote 
    ON erp_modelagem.eventos_transferencia (ordem_teste_id, tipo_lote, created_at DESC);

    CREATE UNIQUE INDEX idx_eventos_transferencia_idempotencia 
    ON erp_modelagem.eventos_transferencia (chave_idempotencia);
    ```

#### Ponto 3.3: Padronização Uniforme de Chaves Primárias com UUIDv7
- **Diagnóstico Atual**:
  - Algumas tabelas usam UUIDv7 via `@BeforeInsert()` (`CatalogoPeca`), enquanto outras usam UUIDv4 aleatório nativo (`@PrimaryGeneratedColumn('uuid')`).
  - UUIDv4 aleatório gera fragmentação severa de índices B-Tree no PostgreSQL em tabelas de alto volume (`audit_log`, `rastreamento`).
- **Proposta de Modelagem**:
  - Padronizar todas as entidades para **UUIDv7** (ordenável por tempo + aleatoriedade). Isso reduz a fragmentação do índice B-Tree em mais de 70% e melhora a velocidade de inserção e paginação por data.

#### Ponto 3.4: Índices Compostos Estratégicos
- **Diagnóstico Atual**:
  - Consultas frequentes do dashboard filtram por `(planta_id, status, data_criacao)` e `rastreamento` por `(ordem_teste_id, setor_id, tipo_lote)`.
- **Proposta de Índices**:
  ```sql
  -- Otimização do Dashboard e Torre de Controle
  CREATE INDEX idx_ordem_teste_planta_status_created 
  ON erp_modelagem.ordens_teste (planta_id, status, created_at DESC);

  -- Otimização da esteira de Bipagem e Rastreamento
  CREATE INDEX idx_rastreamento_lookup_esteira 
  ON erp_modelagem.rastreamentos (ordem_teste_id, setor_id, tipo_lote, data_saida);

  -- Otimização da busca de Tickets físicos de chão de fábrica
  CREATE INDEX idx_ticket_setor_busca_operacional 
  ON erp_modelagem.ticket_setor (codigo_ticket, setor_id, status);
  ```

#### Ponto 3.5: Controle de Concorrência Estrita na Bipagem Chão de Fábrica
- **Diagnóstico Atual**:
  - Se dois operadores biparem o mesmo ticket quase no mesmo milissegundo em terminais distintos, podem ser criados registros concorrentes de rastreamento duplicando a entrada.
- **Proposta**:
  - Implementar **Pessimistic Lock** (`PESSIMISTIC_WRITE`) ou **Optimistic Lock** com decorator `@VersionColumn()` nas entidades `OrdemTeste` e `TicketSetor`.

---

### 2.4 Dimensão 4: Otimização & Performance

#### Ponto 4.1: Caching com Redis (Container `erp-redis` já disponível na porta 6379)
- **Diagnóstico Atual**:
  - Catálogo de peças com 960+ registros, catálogo RBAC, permissões de usuários e listas de marcas/modelos são consultados no PostgreSQL a cada requisição HTTP.
- **Proposta**:
  - Conectar a API ao container existente do Redis (`erp-redis:6379`) com estratégias de cache:
    - *Cache-Aside com TTL*: Catálogo de Peças (TTL: 1 hora), Catálogo RBAC (TTL: 30 minutos), Permissões do Usuário (invalidadas sob demanda na alteração).

#### Ponto 4.2: Escalabilidade de WebSockets via Redis Adapter
- **Diagnóstico Atual**:
  - `webSocketService` mantém salas de TV e Torre de Controle em memória do processo Node.
  - Se o backend for escalado horizontalmente (ex.: 2 instâncias no Docker/PM2), clientes conectados em instâncias diferentes não recebem eventos de bipagem uns dos outros.
- **Proposta**:
  - Adicionar `@socket.io/redis-adapter` conectando ao Redis para distribuição pub/sub instantânea de eventos entre múltiplos processos da API.

#### Ponto 4.3: Eliminação de Consultas N+1 no Dashboard Gerencial
- **Diagnóstico Atual**:
  - Em `dashboard.controller.ts`, o cálculo de KPIs itera sobre lotes e setores realizando consultas adicionais ou agregações em memória JS.
- **Proposta**:
  - Consolidar as métricas em consultas SQL agregadas com `GROUP BY`, `FILTER (WHERE ...)` e CTEs (*Common Table Expressions*), reduzindo o tempo de resposta da Torre de Controle de ~180ms para < 25ms.

---

## 3. Roteiro de Implementação em Etapas (Roadmap Cronológico)

O roteiro foi desenhado para **não interromper o chão de fábrica**, entregando valor contínuo e respeitando as dependências técnicas.

```mermaid
gantt
    title Cronograma de Execução das Melhorias
    dateFormat  YYYY-MM-DD
    section Fase 1 - Fundação
    Tabelas configuracoes_sistema e historico       :2026-11-20, 4d
    CRUD Real e Repositório de Configurações        :after a1, 3d
    Concorrência e Lock na Bipagem                  :after a2, 3d
    section Fase 2 - Domínio e Fluxo
    State Machine de Bipagem e Rota (TASK-048)      :2026-12-01, 6d
    Tabela transicoes_fluxo e Regras no Banco       :after b1, 4d
    Separação de Camadas (Clean Layering)           :after b2, 5d
    section Fase 3 - Performance e Cache
    Integração Redis (Catálogos e RBAC)             :2026-12-18, 4d
    Puppeteer Worker Pool em Background             :after c1, 4d
    Socket.IO Redis Adapter                         :after c2, 3d
    section Fase 4 - Otimização e Aba Completa
    Índices Compostos e Particionamento             :2027-01-05, 5d
    Aba Configurações Completa no Frontend          :after d1, 6d
    Validação de Carga e Homologação                :after d2, 4d
```

---

### 🟢 FASE 1: Fundação Estrutural e Segurança Transacional
*Meta: Eliminar mocks críticos, garantir concorrência de chão de fábrica e padronizar o backend.*

- [x] **Etapa 1.1 — Migração e Entidades de Configurações Tipadas**
  - Migration TypeORM aplicada adicionando as tabelas `configuracoes_sistema` e `configuracao_historico` com índices e seeds operacionais.
  - Entidades TypeORM criadas com tipagem dinâmica (`string`, `number`, `boolean`, `json`) e escopo hierárquico (`setor -> planta -> global`).
  - Serviço de auditoria automática em transação com versão incremental implementado.
- [x] **Etapa 1.2 — Substituição do Mock do `ConfiguracoesController` por CRUD Real**
  - Implementado `ConfiguracoesService` com resolução de escopo e conversão estrita de tipos.
  - Substituído 100% dos dados fictícios de `configuracoes.controller.ts` por persistência no PostgreSQL.
  - Endpoints autenticados e protegidos por RBAC implementados: `GET /configuracoes`, `GET /configuracoes/:chave`, `PUT /configuracoes/:chave`, `GET /configuracoes/:chave/historico`.
- [x] **Etapa 1.3 — Proteção contra Bipagem Concorrente no Chão de Fábrica**
  - Adicionar transação atômica com lock pessimista (`PESSIMISTIC_WRITE`) na busca do ticket e da ordem durante `biparEntrada`, `biparSaida` e `processarTransferencia`.
  - Adicionar `@VersionColumn()` nas ordens de teste para detecção de conflitos de concorrência.
- [x] **Etapa 1.4 — Padronização de Logs Estruturados e Sanitização**
  - Substituir ocorrências de `console.log`, `console.warn` e `console.error` pelo Pino Logger injetando contexto estruturado (`requestId`, `err`, metadados).
  - Suporte bidirecional a `X-Correlation-Id` e `X-Request-ID` no middleware `requestLogger`.
  - Sanitização e máscara de campos sensíveis (senhas, tokens, cookies, crachás/RFID).

---

### 🟡 FASE 2: Desacoplamento de Domínio e Motor de Fluxo Dual (TASK-048)
*Meta: Isolar a lógica de avanço de esteira e suportar simultaneamente Fluxo Total e Avanço Parcial.*

- [x] **Etapa 2.1 — Criação da Tabela e Repositório de Transições (`transicoes_fluxo`)**
  - Migration aplicada criando a tabela `transicoes_fluxo` (UUIDv7) e índices estratégicos.
  - Carregadas as 20 transições padrão do ciclo produtivo (*Aguardando Modelagem -> Concorrência -> Corte -> Qualidade -> Retrabalho -> Silk/Costura -> Montagem -> Laboratório -> Consenso -> Liberação PCP*).
- [x] **Etapa 2.2 — Implementação das Máquinas de Estado (`OrderStateMachine` e `TrackingStateMachine`)**
  - Implementado `OrderStateMachine`: validação atômica de ciclo de vida, precondições de checklist concluído, divergências de qualidade e permissão RBAC.
  - Implementado `TrackingStateMachine`: isolamento das regras de esteira (anti-retrocesso, anti-teletransporte, gate de qualidade seletiva A/B, cálculo dinâmico de SLA com pausas e handoff join de setores paralelos).
  - Refatorado `RastreamentosController` (de 917 para 310 linhas) com 100% dos testes unitários passando.
- [x] **Etapa 2.3 — Suporte Nativo à Arquitetura Dual: Fluxo Total e Avanço Parcial (TASK-048)**
  - [x] **2.3.1 — Modelagem e Migrations Aditivas**:
    - Adicionar coluna `permitir_avanco_parcial` na tabela `ordens_teste` (default: false).
    - Criar entidade `EventoTransferencia` e tabela `eventos_transferencia` com chave de idempotência e índices.
  - [x] **2.3.2 — Motor de Transferência com Fechamento Encadeado**:
    - Implementar serviço `transferencia-fluxo.service.ts` com validação de cadeia de predecessores da rota ativa congelada.
    - Se declaração for `PARCIAL`: abre destino e mantém origem aberta (`EM_PROCESSO`).
    - Se declaração for `FINAL`: valida se todos os predecessores obrigatórios da origem estão concluídos antes de encerrá-la; caso contrário, bloqueia e exige decisão explícita do operador.
    - Tratar múltiplos recebimentos sucessivos com o mesmo ticket físico sem duplicar entradas.
  - [x] **2.3.3 — Endpoint Transacional e Contrato de API**:
    - Implementar `POST /api/rastreamentos/transferencias` com suporte a idempotência e WebSocket pós-commit.
    - Garantir compatibilidade transparente com `/bipar-entrada` e `/bipar-saida` para ordens no modo Fluxo Total.
  - [x] **2.3.4 — Interface de Bipagem Operacional (`BipagemView.vue`)**:
    - Apresentar opções declaratórias (*Recebimento Parcial — ainda há material na origem* vs *Recebimento Final — não haverá mais envio da origem*) para ordens com avanço parcial ativo.
    - Exibir feedback visual claro da cadeia de bloqueio quando predecessores impedirem encerramento final.
  - [x] **2.3.5 — Configuração no Cadastro de Ordens**:
    - Exibir opção *"Permitir avanço parcial"* no Wizard de Nova Ordem e na Gestão de Ordens.

---

### 🟠 FASE 3: Performance, Cache e Background Processing (Redis & Puppeteer)
*Meta: Blindar a API contra picos de CPU e acelerar tempos de resposta para < 30ms.*

- [x] **Etapa 3.1 — Integração com Redis e Camada de Cache**
  - Criar módulo `config/redis.ts` conectando ao container `erp-redis` (porta 6379 com senha e pool resiliente).
  - Implementar serviço `CacheService` com padrão Cache-Aside (`remember`), TTL dinâmico e deleção atômica por padrão (`delByPattern`).
  - Cache-Aside implementado para Catálogo de Peças (`GET /catalogo-pecas` e `GET /pecas/modelo/:modeloId`), Catálogo RBAC e Permissões Globais (`obterPermissoesGlobais`, `carregarCatalogoRbac`), e Modelos/Rotas Modelo (`listarModelos`, `getRota`).
  - Invalidação automática ativada nos métodos de escrita (criação de peças, atualização de perfis/permissões e alteração de rotas).
- [x] **Etapa 3.2 — Worker Assíncrono para Geração de Etiquetas e Dossiês (Puppeteer Cluster / BullMQ)**
  - Isolada a renderização Puppeteer em background com fila `documentos-renderizacao` usando BullMQ e controle estrito de concorrência (`PUPPETEER_CONCURRENCY=2`).
  - Geração de dossiês compilados (`triggerGeracaoDossie`) migrada para processamento enfileirado com retry exponencial e eventos WebSocket (`dossie:concluido` e `dossie:erro`).
  - Emissões em lote de etiquetas e tickets (`POST /api/etiquetas/gerar-async`, `POST /api/etiquetas/tickets-ordem-async` ou parâmetro `?async=true`) passam a responder `202 Accepted` imediatamente com `jobId`, consulta de status em `GET /api/etiquetas/jobs/:jobId`, download em `GET /api/etiquetas/jobs/:jobId/download`, e notificação em tempo real via WebSocket (`etiquetas:concluida`).
  - Suporte resiliente a fallback in-memory assíncrono para ambientes de testes e quando o Redis estiver desativado/offline.
- [x] **Etapa 3.3 — Redis Adapter para Socket.IO**
  - Integrado `@socket.io/redis-adapter` no `webSocketService` com conexões dedicadas pub/sub via ioredis (`pubClient` e `subClient`).
  - Distribuição horizontal de eventos de bipagem, torre de controle e notificações de renderização entre múltiplos nós da API.
  - Fallback automático para in-memory adapter em testes ou quando o Redis estiver desativado/offline, com encerramento gracioso no shutdown do servidor.

---

### 🔵 FASE 4: Otimização de Banco, Particionamento e Frontend Admin
*Meta: Garantir longevidade com milhões de bipagens e entregar a interface unificada da Aba Configurações.*

- [x] **Etapa 4.1 — Aplicação dos Índices Compostos e Otimização do Dashboard**
  - Migration `1792605300000-AdicionaIndicesCompostosOtimizacao.ts` executada com sucesso, aplicando índices compostos estratégicos no PostgreSQL: `idx_ordem_teste_planta_status_created`, `idx_ordem_teste_status_data_inicio`, `idx_rastreamento_lookup_esteira`, `idx_tickets_setor_codigo_setor`, `idx_inspecoes_tipo_setor_resultado`, `idx_retrabalhos_setor_data_inicio`.
  - Mapeados decoradores `@Index` nas entidades TypeORM `OrdemTeste`, `Rastreamento` e `TicketSetor`.
  - Reescrevemos as consultas do `dashboard.controller.ts` para KPI C (FPY e Inspeções) e KPI D (Retrabalhos e Divergências) eliminando a iteração em memória de milhares de registros e transferindo a agregação para o PostgreSQL via `GROUP BY`, `FILTER (WHERE ...)` e funções analíticas nativas.
- [x] **Etapa 4.2 — Estratégia de Particionamento de Tabelas Volumosas**
  - Migration `1792605400000-EstrategiaParticionamentoAuditLog.ts` executada com sucesso, implementando particionamento declarativo nativo do PostgreSQL `RANGE (created_at)` para a tabela `audit_log` (partições anuais `audit_log_y2025`, `audit_log_y2026`, `audit_log_y2027` e partição residual `audit_log_default`).
  - Criada função PL/pgSQL `garantir_particao_audit_log(ano INT)` para provisionamento DDL dinâmico e seguro de partições sem downtime ou lock exclusivo em toda a tabela.
  - Implementado serviço de manutenção `PartitionMaintenanceService` com rotina preventiva de checagem e queries analíticas de metadados de partições (`pg_partition_tree`).
  - Documentação arquitetural exaustiva consolidada em `docs/PLANO_PARTICIONAMENTO_BANCO.md` cobrindo o particionamento declarativo de `audit_log` e o plano de migração para `rastreamentos`.
- [x] **Etapa 4.3 — Construção da Aba Configurações no Frontend (Vue 3)**
  - Criada view unificada `ConfiguracoesSistemaView.vue` em `/dashboard/configuracoes` com navegação interna por 6 sub-abas:
    - *Geral & Parâmetros Industriais*: Gestão de parâmetros dinâmicos de produção e etiquetas com inputs tipados, toggles booleanos rápidos e modal de edição auditada.
    - *Plantas e Setores*: Visualização de unidades industriais e sequenciamento de setores fabris, com badges de status e toggles de ativação/desativação.
    - *Regras de Fluxo e Transições*: Matriz completa das 20 transições da máquina de estados (`transicoes_fluxo`), banner da arquitetura dual (Fluxo Total vs Avanço Parcial Task-048), visualizador gráfico do pipeline da esteira e toggles para `exigeChecklist` e `bloqueiaSeDivergencia`.
    - *Catálogos Auxiliares (Categorias e Opções)*: Seletor de categorias com contadores dinâmicos (`subsetor_corte`, `setor_tipo`), tabela de opções e modal para inclusão de novos itens.
    - *SLAs e Qualidade*: Cards analíticos para `SLA_PADRAO_SETOR_MINUTOS`, tolerâncias de atraso, pausa por ocorrência grave e travas bloqueantes de qualidade.
    - *Histórico e Auditoria de Configurações*: Tabela completa de auditoria com diff visual de valor anterior vs novo valor, usuário responsável e justificativa operacional obrigatória.
  - Criado serviço de API `configuracoes-sistema.service.ts` e estendidos endpoints no backend (`/api/configuracoes/historico`, `/api/configuracoes/categorias`, `/api/configuracoes/opcoes`, `/api/admin/transicoes-fluxo`, `/api/admin/plantas/:id`, `/api/admin/setores/:id`).
  - Rota protegida `/dashboard/configuracoes` registrada no `router/index.ts` e atalho integrado ao menu de navegação em `DashboardView.vue`.
  - 128/128 testes unitários passando no backend (`vitest`) e build de produção no frontend concluído sem nenhum erro de tipo (`vue-tsc -b && vite build`).

---

## 4. Matriz de Análise de Trade-offs (Trade-off Analysis Framework)

| Decisão Arquitetural | Vantagens | Desvantagens / Trade-offs | Mitigação |
|---|---|---|---|
| **Zero Hardcode via Banco** | Mudanças de regras em minutos sem deploy; flexibilidade para engenharia. | Risco de configuração errônea pelo usuário quebrar o fluxo. | Validação estrita por JSON Schema no backend + bloqueio de alteração sem justificativa + permissão RBAC restrita (`ADMIN_AUTOMACAO`). |
| **State Machine de Bipagem** | Código limpo, testável em testes unitários; desacoplado da camada HTTP. | Requer esforço inicial de refatoração do controlador existente. | Manter testes de integração existentes (`vitest run`) validando os cenários atuais antes e depois da migração. |
| **Cache com Redis** | Reduz carga no PostgreSQL em até 80%; respostas de catálogo em < 5ms. | Complexidade adicional de invalidação de cache (dados defasados). | TTL curto em dados dinâmicos (15-30 min) + invalidação explícita em eventos de mutação (`save`, `update`, `delete`). |
| **Puppeteer em Fila Assíncrona** | Libera a thread principal do Node; fim de picos de CPU na API. | A impressão não é síncrona na resposta da mesma requisição HTTP. | Notificação em tempo real via WebSocket assim que o PDF estiver renderizado. |
| **UUIDv7 em Todas as Tabelas** | Reduz fragmentação do PostgreSQL; paginação natural por data. | Requer geração na aplicação antes do insert. | Mapear via `@BeforeInsert()` ou decorador customizado no TypeORM. |

---

## 5. Status de Conclusão do Plano e Próximos Passos Operacionais

Todas as 4 fases do plano de modernização arquitetural foram concluídas com êxito na branch `feature/plano-fluxo-total-parcial`:
- **Fase 1 (Fundação e Configurações Reais)**: Persistência dinâmica tipada, substituição de mocks, locks pessimistas contra race conditions e logs estruturados com Pino Correlation ID.
- **Fase 2 (Motor de Fluxo Dual Task-048 e State Machines)**: Máquinas de estado isoladas (`OrderStateMachine` e `TrackingStateMachine`), suporte nativo à bipagem dual de fluxo total e transferências parciais encadeadas.
- **Fase 3 (Performance, Cache e Workers Assíncronos)**: Redis Cache-Aside em catálogos e rotas, fila assíncrona BullMQ para renderização Puppeteer com fallbacks e escalabilidade horizontal do WebSocket via `@socket.io/redis-adapter`.
- **Fase 4 (Otimização de Banco, Particionamento e Frontend)**: Índices compostos de alto impacto, particionamento declarativo por tempo no PostgreSQL para logs de auditoria e construção da Aba Configurações unificada no Vue 3.

### Recomendações para Homologação e Entrada em Produção:
1. **Homologação Piloto com Operadores e PCP**: Validar os fluxos de bipagem de avanço parcial (`BipagemView.vue`) e conferência de permissões e transições na nova tela de Configurações (`/dashboard/configuracoes`).
2. **Testes de Carga na Esteira**: Submeter simulações de bipagens concorrentes em múltiplos setores para certificar o ganho de latência propiciado pelos índices e cache Redis.
3. **Abertura do Pull Request**: Realizar code review final da branch `feature/plano-fluxo-total-parcial` para mesclagem na branch principal de desenvolvimento.
