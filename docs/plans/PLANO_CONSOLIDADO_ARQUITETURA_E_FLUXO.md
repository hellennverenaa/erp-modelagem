# Plano Consolidado de Arquitetura, Fluxo Total/Parcial e Melhorias — ERP Modelagem

**Data de consolidação:** 23/11/2026  
**Branch de referência:** `feature/plano-fluxo-total-parcial` (`HEAD 3dd13a7`)  
**Substitui:** `PLANO_FLUXO_TOTAL_PARCIAL.md`, `PLANO_MELHORIAS_ARQUITETURA_BACKEND_BANCO.md` e `RELATORIO_ARQUITETURA_E_MELHORIAS.md`

---

## 1. Estado Real da Aplicação (Comparativo Factual)

Antes de listar as correções pendentes, este é o estado verificado diretamente no código-fonte, builds e testes da branch atual:

### O que já está implementado e validado em build/testes
- **Backend (Express 5 + TypeORM + PostgreSQL):**
  - Build TypeScript (`npm run build`) compilando sem erros.
  - Suíte **Vitest** configurada (`backend/vitest.config.mts`) com **21 arquivos de teste / 132 testes passando** (`npm test`).
  - Pool PostgreSQL parametrizado em `backend/src/config/database.ts` (`max: 25`, `idleTimeoutMillis: 30000`, `connectionTimeoutMillis: 5000`).
  - Índices compostos e trigram aplicados via migrations (`1792161400000-OtimizacaoIndicesEBuscaTrigram.ts`, `1792605300000-AdicionaIndicesCompostosOtimizacao.ts`).
  - Particionamento declarativo de `audit_log` (`1792605400000-EstrategiaParticionamentoAuditLog.ts`) + `PartitionMaintenanceService`.
  - Configurações dinâmicas tipadas e histórico (`configuracoes_sistema`, `configuracao_historico`, `ConfiguracoesService`, `ConfiguracoesController`).
  - Máquinas de estado criadas (`OrderStateMachine`, `TrackingStateMachine`) e tabela `transicoes_fluxo`.
  - Redis integrado (`config/redis.ts`, `CacheService`), fila assíncrona BullMQ para PDFs/etiquetas/dossiês (`documentos.queue.ts`, `documentos.worker.ts`) com `PuppeteerService` singleton e `@socket.io/redis-adapter` no `webSocketService`.
  - **Núcleo do Fluxo Total/Parcial (TASK-048):** coluna `permitir_avanco_parcial` em `ordens_teste`, tabela/entidade `eventos_transferencia` (`1792605100000`), serviço `TransferenciaFluxoService` (lock pessimista, idempotência e fechamento em cadeia), endpoints `POST /rastreamentos/transferencias` e `GET /rastreamentos/ordem/:ordemTesteId/estado-fluxo`, e UI de transferência parcial/final em `BipagemView.vue`, `WizardCriacaoTesteView.vue` e `GestaoOrdensView.vue`.
- **Frontend (Vue 3 + Vite 8 + Tailwind CSS):**
  - Build (`vue-tsc -b && vite build`) compilando sem erros.
  - Tela `ConfiguracoesSistemaView.vue` (`/dashboard/configuracoes`) implementada e integrada ao menu e RBAC.

### O que estava incorreto nos documentos anteriores
1. **`RELATORIO_ARQUITETURA_E_MELHORIAS.md`** estava obsoleto: afirmava ausência de testes (`npm test` falhando), ausência de índices em `rastreamentos`, pool não parametrizado e Puppeteer abrindo browser a cada requisição.
2. **`PLANO_MELHORIAS_ARQUITETURA_BACKEND_BANCO.md`** marcava 100% das 4 fases como concluídas (`[x]`), mas ainda há pendências reais:
   - `RastreamentosController` tem **657 linhas** (não 310), `LotesController` tem **1.001 linhas** e `AdminController` tem **895 linhas**.
   - `backend/src/routes/pecas.routes.ts` ainda importa `AppDataSource` e executa queries e transações direto na rota.
   - Não há middleware genérico `validateRequest` com Zod em 100% das rotas.
   - Entidades ainda misturam UUIDv4 (`@PrimaryGeneratedColumn('uuid')` em 27 ocorrências) e UUIDv7 (`26` ocorrências).
   - Não existe barramento desacoplado de Domain Events.
   - Scripts de banco (`seed.ts`, `seedCatalogoPecas.ts`, `prepare.ts`) ainda usam `console.log`/`console.warn`/`console.error`.
3. **`PLANO_FLUXO_TOTAL_PARCIAL.md`** afirmava que a implementação "não foi iniciada", ignorando que o núcleo backend/UI já foi desenvolvido na branch, mas ainda faltam as integrações de visibilidade, BI, qualidade e casos especiais listados abaixo.

---

## 2. Tópicos de Trabalho (Backlog Técnico Dividido)

Cada tópico abaixo pode ser tratado de forma isolada e incremental (seguindo análise → aprovação → implementação → testes → commit).

### Tópico 1 — Fluxo Total/Parcial (TASK-048): Gaps de Integração e Regras
- **1.1 Visibilidade Multissetorial (TV / Rastreamento / Histórico / Dossiê):**
  - `RastreamentoOrdemView.vue` ainda não exibe múltiplos setores abertos simultaneamente nem eventos de `eventos_transferencia`.
  - `historico.service.ts` e `dossie.service.ts` ainda não consolidam eventos de transferência parcial/final.
- **1.2 Indicadores e BI (`dashboard.controller.ts` / `DashboardGerencialView.vue`):**
  - Adaptar WIP, Lead Time, permanência e gargalos para ordens com múltiplos setores abertos simultaneamente, evitando dupla contagem de ordens e soma distorcida de tempos sobrepostos.
- **1.3 Qualidade, Corte/Apoio, Estorno e Casos Especiais:**
  - Integrar regras de inspeção (`inspecoes.controller.ts`), `corte.controller.ts`, `apoio.controller.ts` e `ocorrencias.controller.ts` ao motor de transferência, evitando que endpoints legados contornem o fechamento em cadeia.
  - Definir e implementar: primeiro setor (entrada inicial), último setor (conclusão final), encerramento sem nova remessa quando o último envio foi parcial, estorno controlado e obrigatoriedade de motivo/crachá.
- **1.4 Alinhamento com `IMPLEMENTATION_PLAN.md`:**
  - Atualizar o status da `TASK-048` no `IMPLEMENTATION_PLAN.md` após validação funcional e operacional das etapas entregues.

### Tópico 2 — Arquitetura Backend e Separação de Camadas
- **2.1 Remover acesso direto a banco em rotas:**
  - Extrair queries e transações de `backend/src/routes/pecas.routes.ts` para um controller/service dedicado (`PecasController` / `CatalogoPecasService`).
- **2.2 Reduzir Fat Controllers:**
  - Fatiar regras de negócio remanescentes em `lotes.controller.ts` (1.001 linhas), `admin.controller.ts` (895 linhas) e `rastreamentos.controller.ts` (657 linhas) para serviços de domínio/aplicação coesos.
- **2.3 Desacoplamento de Eventos Internos (Domain Events):**
  - Extrair emissão de WebSocket, auditoria e recálculo de KPIs acoplados aos fluxos transacionais para handlers pós-commit padronizados.

### Tópico 3 — Contratos de API, Validação e Observabilidade
- **3.1 Middleware genérico de validação Zod:**
  - Criar `validateRequest({ body, query, params })` e migrar gradualmente as rotas que ainda fazem validação manual com `if (!campo) return res.status(400)`.
- **3.2 Padronização de logs em scripts utilitários:**
  - Avaliar e substituir `console.*` remanescentes em scripts de suporte quando pertinente, mantendo o logger Pino estruturado em toda a API/workers.

### Tópico 4 — Banco de Dados e Modelagem
- **4.1 Padronização de UUIDv7:**
  - Avaliar migração gradual das 27 ocorrências restantes de `@PrimaryGeneratedColumn('uuid')` (UUIDv4) para UUIDv7 em novas inserções, priorizando tabelas de maior volume (como `rastreamentos`, `inspecoes`, `ocorrencias_producao`).
- **4.2 Particionamento de `rastreamentos` e validação de índices:**
  - Executar plano documentado em `docs/PLANO_PARTICIONAMENTO_BANCO.md` para `rastreamentos` quando aplicável e validar com `EXPLAIN ANALYZE` em ambiente representativo (incluindo `TASK-044` sobre busca trigram no catálogo de peças).

### Tópico 5 — Frontend (Vue 3) e Manutenibilidade
- **5.1 Fatiamento de Views Monolíticas:**
  - `BipagemView.vue` (**2.714 linhas**)
  - `ConfiguracoesSistemaView.vue` (**2.121 linhas**)
  - `RastreamentoOrdemView.vue` (**1.484 linhas**)
  - `GestaoModelosView.vue` (**1.401 linhas**)
  - Extrair modais, cards e composables reutilizáveis (`use...`) para reduzir acoplamento e facilitar manutenção.
- **5.2 Performance e Resiliência no Quiosque:**
  - Avaliar paginação/virtualização de listas longas (ex.: `CatalogoPecasView.vue`), uso de store centralizada (Pinia ou composables compartilhados) e tratamento de oscilação de rede no modo quiosque.

### Tópico 6 — Qualidade, Testes e CI/CD
- **6.1 Testes de integração com PostgreSQL:**
  - Cobrir concorrência (`PESSIMISTIC_WRITE`), locks, migrations e fechamento em cadeia do fluxo parcial contra banco de testes real (sem depender apenas de mocks).
- **6.2 Testes automatizados no Frontend e Lint/CI:**
  - Configurar ESLint + Prettier (backend/frontend), adicionar testes unitários críticos no frontend e criar workflow de CI (build + `vitest`) para PRs.
