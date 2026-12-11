# Relatório de Auditoria Pré-Produção — ERP Modelagem

**Data:** 2026-12-10  
**Escopo:** Auditoria ponta a ponta (`backend/`, `frontend/`, scripts, migrations, configurações, Docker/env e builds) visando deploy em **servidor de produção limpo**.  
**Modo:** Somente leitura (nenhum código-fonte, migration ou arquivo existente foi modificado).

---

## Sumário Executivo

O repositório apresenta boa maturidade estrutural: typecheck limpo no backend (`tsc --noEmit`) e no frontend (`vue-tsc --noEmit`), build Vite funcional, proteção RBAC aplicada em todas as rotas de negócio (`backend/src/routes/index.ts`), uso consistente de `AbortController` no frontend (95 ocorrências), ausência de `window.alert`/`window.confirm` nativos e `synchronize: false` no TypeORM.

Contudo, **a subida em um servidor de produção limpo falharia hoje** devido a **bloqueantes críticos**, principalmente:
1. **Desalinhamento do modelo de dados mestres e quebra do `db:bootstrap`** após a migration `1792606700000-IsolamentoTotalPorPlantaId.ts`: `catalogo_pecas` recebeu `planta_id NOT NULL` indevidamente (quando a regra de negócio define `catalogo_pecas` e `config_categorias` como **tabelas globais**), e `bootstrap.ts` tenta inserir `config_opcoes` sem `planta_id` antes de criar as plantas oficiais.
2. **Índice único legado `UQ_modelos_codigo_produto (codigo_produto)` remanescente em `modelos`**, bloqueando o cadastro do mesmo código de produto em plantas distintas.
3. **Ausência de `trust proxy` e bypass do Rate Limit** na rota raiz `/` usada pelo API Gateway (`backend/src/server.ts`).
4. **Exposição pública sem autenticação de `/uploads` (fotos e dossiês PDF) e `/api-docs` (Swagger)** em produção.
5. **Hardcode de IP interno e senha do Redis** (`172.18.0.2` / `erp_redis_secret`) em `backend/src/config/redis.ts`.
6. **Tela `/dashboard/acesso-negado` em branco em produção** por usar `template` em runtime no build `runtime-only` do Vue 3 (`frontend/src/router/index.ts:126-136`).

---

## 1. Higiene do Repositório, Resíduos e Código Morto

### 1.1 Componentes e Arquivos Órfãos (Código Morto)
| Arquivo | Situação | Detalhe |
| :--- | :--- | :--- |
| `frontend/src/components/configuracoes/ConfigHistoricoTab.vue` | **100% órfão** | Nenhuma importação em views, componentes ou testes. |
| `frontend/src/components/wizard/WizardStepRota.vue` | **100% órfão** | Nenhuma importação em views, componentes ou testes. |
| `frontend/src/components/ui/PageContainer.vue` | **Sem uso em produção** | Importado apenas em `frontend/src/components/ui/__tests__/ui-components.spec.ts:6`. |
| `backend/src/entities/TipoLote.ts` | **Entidade não registrada** | Existe em `backend/src/entities/`, mas não é registrada em `backend/src/config/database.ts` (o enum `TipoLote` é importado de `entities/Rastreamento.ts`). |
| `backend/src/scripts/limpar-dados-teste.ts` | **Script pontual de dev/teste** | Contém hardcode de massas de teste (`MARCA FINAL_RACE`, `MARCA FK_COMP`, `IDEMP`, `PRUNING`, `REVERT` nas linhas 37, 78–79) e não tem trava de `NODE_ENV === 'production'`. |
| `backend/src/database/purgeTestCutSectors.ts` | **Script pontual legado** | Criado para expurgar setores antigos `CORTE_RECEBIMENTO`/`CORTE_SEPARACAO` em ambiente de teste. Possui trava de `NODE_ENV`, mas não deve compor o pacote de produção. |

### 1.2 Dependências Não Utilizadas ou Mal Classificadas (`package.json`)
- **`frontend/package.json:17`**: `"gsap": "^3.15.0"` listado em `dependencies`, **nunca importado** em `frontend/src/`.
- **`backend/package.json:75`**: `"yauzl": "^3.4.0"` listado em `devDependencies`, **nunca importado** em `backend/src/`.
- **`backend/package.json:69`**: `"pino-pretty": "^13.2.0"` em `devDependencies` (correto apenas se `NODE_ENV=production` ou `NODE_ENV=test`; se alguém subir sem definir `NODE_ENV` após `npm ci --omit=dev`, `backend/src/config/logger.ts:31-39` falhará ao tentar carregar o transport `pino-pretty`).
- **`backend/package.json:5`**: `"main": "index.js"` está desalinhado com o entrypoint real compilado (`dist/server.js`).

### 1.3 Arquivos que NÃO Devem Ir para Produção / Resíduos Locais
- **`backend/uploads/`** (ignorado pelo `.gitignore`, mas presente no disco local — atenção em deploys via `rsync`/`scp`/Docker sem `.dockerignore`):
  - `backend/uploads/plano_implementation.md` (225 KB — documento de planejamento perdido dentro de `uploads/`!)
  - `backend/uploads/dossie_01a23c1e-02ac-72fa-a3bc-4907de1a6a43.pdf` (189 KB)
  - `backend/uploads/1796814354129-285181900.jpeg` (284 KB) e `1796815881768-912900854.jpeg` (292 KB)
- **`backend/src/database/seeds/fixtures/`** contém **3 CSVs**, sendo 2 duplicados com formatos divergentes:
  - `Dados.csv` (969 linhas, delimitador `,`, cabeçalho `col1..col5`, sem zero à esquerda na col2)
  - `catalogo-pecas.csv` (969 linhas, delimitador `;`, sem cabeçalho, com zero à esquerda na col2)
  - `Checklist-Modelagem.xlsx-CópiadeTEMPLANTE.csv` (usado apenas no `seed.ts` de desenvolvimento)
- **`backend/.env`**: presente no disco (ignorado no git), garantir exclusão em empacotamento/Docker.
- **Ausência de `Dockerfile` / `.dockerignore` / `docker-compose.yml` de produção** na raiz (existe apenas `docker-compose.test.yml`).

### 1.4 `console.*` Esquecidos
- **Backend (`backend/src`)**: 0 ocorrências em código de produção (usa `pino` consistentemente).
- **Frontend (`frontend/src`)**: **37 ocorrências** de `console.error` / `console.warn` em views, modais e composables, por exemplo:
  - `frontend/src/views/BipagemView.vue:260,287,528,610,672,892`
  - `frontend/src/views/CatalogoPecasView.vue:146,248,281`
  - `frontend/src/views/DashboardGerencialView.vue:168,333`
  - `frontend/src/components/ordens/OrderMaintenanceModal.vue:135,169,199,219,225,336`
  - `frontend/src/composables/useRouteBuilder.ts:388,567,581,1358,1381,1421,1587`
  - `frontend/src/composables/useInspecaoQualidade.ts:264,275,303,319,562`
  - `frontend/src/composables/useRastreamentoTv.ts:521,586`

---

## 2. Migrations e Banco de Dados Limpo (Zero → Produção)

### 2.1 Sequência das 52 Migrations em PostgreSQL Vazio
- **Configuração TypeORM (`backend/src/config/database.ts:69`)**: `synchronize: false` (correto para produção).
- **Pré-requisito de permissões de banco (Extensões)**:
  - `backend/src/database/prepare.ts:26-28`: executa `CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`.
  - `backend/src/migrations/1792161400000-OtimizacaoIndicesEBuscaTrigram.ts:19` e `1792605700000-OtimizaIndiceTrigramCatalogoPecas.ts:16`: executam `CREATE EXTENSION IF NOT EXISTS pg_trgm`.
  - `backend/src/migrations/1792605600000-HabilitaUuidv7TabelasAltoVolume.ts:35`: executa `CREATE EXTENSION IF NOT EXISTS pgcrypto`.
  - **Risco em produção:** Se o usuário PostgreSQL da aplicação não for superuser (prática padrão em produção/RDS/managed Postgres), as migrations falharão ao tentar criar extensões. O DBA deve pré-instalar `uuid-ossp`, `pg_trgm` e `pgcrypto` antes do deploy.
- **Execução do zero (0 → 52)**:
  - A ordem dos timestamps está consistente (`1781642463742` até `1792607000000`).
  - `1781643000000-ProvisionaAdminAutomacao.ts` cria o perfil `ADMIN_AUTOMACAO` antes de `1791456300000`, `1791980400000` e `1791980500000` exigirem sua existência.
  - `1792606700000-IsolamentoTotalPorPlantaId.ts:27-32` cria a planta `SEST` automaticamente caso `plantas` esteja vazia no momento do backfill.
  - **Ponto de atenção (Transação):** 6 migrations (`1781642900000`, `1781643000000`, `1791456300000`, `1792604800000`, `1792605900000`, `1792606500000`) chamam `queryRunner.startTransaction()` manualmente dentro de `up()`, criando savepoints aninhados dentro da transação gerenciada pelo TypeORM. Além disso, `1791980800000-AdicionaTiposOcorrenciaProducao.ts:13-18` executa `ALTER TYPE ... ADD VALUE` (seguro no PG 12+ desde que o novo valor do enum não seja referenciado na mesma transação).

### 2.2 Migrations Redundantes / "Faz e Desfaz" / Sem `down()`
- **5 migrations com `down()` vazio** (irreversíveis): `1781642900000`, `1791980000000`, `1792161500000`, `1792605500000`, `1792606500000`.
- **Pares "faz e desfaz" / redundantes** (candidatos a consolidação caso haja baseline futuro em banco 100% novo, mantendo intacto se já houver ambientes rodando):
  - `1791980600000-RemoveDataPrevistaProducao.ts` remove coluna criada em `1781642463742-InitialMigration.ts`.
  - `1792161500000-RemoveSetoresCorteRecebimentoSeparacao.ts` desativa setores provisionados em `1791980000000-ProvisionaSetoresRotaModelo.ts`.
  - `1792606000000` cria `setores.sla_padrao_min DEFAULT 480` e logo na sequência `1792606100000` altera para `DEFAULT 1440`.
  - `1792605700000` cria `idx_catalogo_pecas_trgm_busca` sobre `(nome, numero, codigo_original)`, sobrepondo parcialmente `idx_catalogo_pecas_trgm_nome` criado em `1792161400000:86`.
  - 7 migrations incrementais de permissões/catálogo RBAC (`1781643000000`, `1791456300000`, `1791980400000`, `1791980500000`, `1791981100000`, `1792604800000`, `1792605900000`) cujo estado final já é re-sincronizado por `bootstrap.ts`.

### 2.3 Arquitetura Oficial de Dados Mestres vs. Sincronismo Entidades × Migrations
Conforme a arquitetura oficial de dados mestres definida pelo negócio:
- **Tabelas Globais (sem `planta_id`, compartilhadas entre todas as unidades):**
  - `catalogo_pecas` (`Dados.csv` como fonte canônica única)
  - `config_categorias`
- **Tabelas Estritamente Isoladas por `planta_id`:**
  - `marcas` (cada unidade possui seu próprio cadastro e processos distintos)
  - `config_opcoes`, `setores`, `modelos`, `ordens_teste`, `rastreamentos`, `inspecoes`, `ocorrencias_producao`, `configuracoes_sistema`, `audit_log` e demais tabelas operacionais.

**Desvios encontrados no schema atual frente a essa arquitetura:**
- **🔴 `catalogo_pecas` isolada indevidamente (`1792606700000-IsolamentoTotalPorPlantaId.ts:196-213`):** a migration adicionou `planta_id UUID NOT NULL`, `fk_catalogo_pecas_planta`, `uq_catalogo_pecas_planta_numero` e `idx_catalogo_pecas_planta_ativo` em `catalogo_pecas` (e `CatalogoPeca.ts`, `pecas.service.ts`, `pecas.controller.ts`, `novo-teste.service.ts` e `ficha-tecnica-import.service.ts` passaram a filtrar por `plantaId`). Isso contradiz a definição global do catálogo, forçaria a duplicação de ~26 mil peças por planta e quebra tanto o `bootstrap.ts` quanto o `importCatalogoPecas.ts`. Deve ser revertido via **nova migration limpa** para tabela global com `UNIQUE (numero)`.
- **✅ `config_categorias` e `marcas`:** já estão aderentes (`config_categorias` é global sem `planta_id`; `marcas` possui `planta_id NOT NULL` e `uq_marcas_planta_lower_nome`).
- **⚠️ Tabelas operacionais sem `planta_id` direto:** `inspecoes`, `ocorrencias_producao`, `divergencias`, `retrabalhos`, `tickets_setor`, `dossies_modelo`, `aprovacoes_finais`, `checklists` e `anexos` ainda não possuem coluna `planta_id` própria (herdam isolamento indiretamente via `ordem_teste_id`, exceto `anexos` que é polimórfica e não possui FK nem `planta_id`); `audit_log.planta_id` ainda é `NULLABLE`. Detalhado na **Seção 8**.
- **Sincronismo geral:** todas as 41 entidades ativas registradas em `backend/src/config/database.ts:71-113` possuem correspondência nas migrations. Resíduo: `backend/src/entities/TipoLote.ts` não está registrada em `database.ts`.
- **Particionamento:** `audit_log` (`1792605400000`) e `rastreamentos` (`1792605800000`) possuem manutenção automática agendada em `backend/src/server.ts:117-119` (`PartitionMaintenanceService`).

### 2.4 Auditoria do `bootstrap.ts` em Banco Limpo — 🔴 QUEBRADO
`backend/src/database/bootstrap.ts` **falhará ao rodar em um banco limpo** após a migration `1792606700000-IsolamentoTotalPorPlantaId.ts`:
1. **Erro `NOT NULL` em `config_opcoes.planta_id` (`bootstrap.ts:136-148` e `162-174`)**: `ensureConfigCategoriasEOpcoes()` chama `opcaoRepo.create({ categoriaId, valor, label, ordem, ativo: true })` **sem `plantaId`**, mas `config_opcoes` é estritamente isolada por planta (`planta_id UUID NOT NULL` em `ConfigOpcao.ts:25-26`).
2. **Ordem invertida no `runBootstrap` (`bootstrap.ts:396-397`)**: `ensureConfigCategoriasEOpcoes(manager)` roda **antes** de `upsertUnidadesOficiais(manager)`, impedindo criar as `config_opcoes` por planta para as 6 unidades oficiais (enquanto `config_categorias` permanece global).
3. **Erro `NOT NULL` em `catalogo_pecas.planta_id` (`bootstrap.ts:400` → `seedCatalogoPecas.ts:132-138`)**: falha hoje porque `1792606700000` tornou `catalogo_pecas.planta_id` obrigatório indevidamente. Ao reverter `catalogo_pecas` para **tabela global** (sem `planta_id`), `syncCatalogoPecas(manager)` volta a operar corretamente sobre o catálogo único a partir de `Dados.csv`.
4. **Perfis base ausentes em banco limpo (`bootstrap.ts:300-348`)**: `syncRbacCompatPermissoes` apenas faz `SELECT FROM perfis`, mas **não cria** os perfis operacionais base (`ADMIN`, `GESTOR`, `MODELAGEM`, `QUALIDADE`, `OPERADOR`). Em banco limpo (sem rodar `seed.ts` de dev), apenas `ADMIN_AUTOMACAO` existirá.
5. **Dependência de `ts-node` em produção (`backend/package.json:19,22,23`)**: Os comandos `migration:run`, `db:bootstrap` e `import:catalogo-pecas` usam `ts-node src/...`. Em um servidor de produção rodando apenas `dist/` com `npm ci --omit=dev`, esses comandos **não existirão/falharão**.

---

## 3. Script de Carga do Catálogo de Peças (`Dados.csv`)

Auditoria de `backend/src/database/importCatalogoPecas.ts` (CLI `npm run import:catalogo-pecas`) e `backend/src/database/seeds/seedCatalogoPecas.ts` (usado pelo `bootstrap.ts`), considerando que **`catalogo_pecas` é uma tabela global (sem `planta_id`) com `Dados.csv` como fonte canônica única**:

### 3.1 Bloqueantes Encontrados — 🔴 QUEBRADO
1. **Conflito direto com a migration `1792606700000` (`importCatalogoPecas.ts:248-253`)**: O script foi corretamente concebido para carga global (`{ numero, nome, codigoOriginal, descricao, ativo: true }` sem `plantaId` e índice único por `numero`), mas **quebra imediatamente ao executar `--apply`** enquanto `catalogo_pecas.planta_id` continuar `NOT NULL` no banco. A correção oficial não é adicionar `--planta` ao script, mas **remover `planta_id` de `catalogo_pecas`** via migration limpa, restaurando o comportamento global.
2. **Duplicidade e divergência entre fixtures (`Dados.csv` vs `catalogo-pecas.csv`)**:
   - `importCatalogoPecas.ts:218` lê a fonte canônica oficial `src/database/seeds/fixtures/Dados.csv` (delimitador `,`, cabeçalho `col1..col5`, col2 sem zero à esquerda: `3080910`).
   - `seedCatalogoPecas.ts:26-32` ainda prioriza o arquivo paralelo `src/database/seeds/fixtures/catalogo-pecas.csv` (delimitador `;`, sem cabeçalho, col2 com zero à esquerda: `03080910`), usando `Dados.csv` apenas como fallback.
   - Os dois arquivos divergem no campo `codigoOriginal` quando `col4` está vazio, causando updates desnecessários e inconsistência entre `db:bootstrap` e `import:catalogo-pecas`. `catalogo-pecas.csv` deve ser removido e `seedCatalogoPecas.ts` deve consumir exclusivamente `Dados.csv`.
3. **Incompatibilidade com build compilado de produção (`dist/`)**: `npm run import:catalogo-pecas` depende de `ts-node` (`backend/package.json:23`) e lê `Dados.csv` relativo a `__dirname`. Como `tsc` **não copia arquivos `.csv`** para `dist/database/seeds/fixtures/`, executar `node dist/database/importCatalogoPecas.js` em produção falhará com `Arquivo canônico não encontrado`.

### 3.2 Pontos Positivos e Lacunas de Robustez
- **Encoding & BOM:** Trata UTF-8 e remove BOM (`replace(/^\uFEFF/, '')` em `importCatalogoPecas.ts:80` e `seedCatalogoPecas.ts:47`).
- **Separador e CSV:** `importCatalogoPecas.ts:36-77` possui parser próprio com suporte a aspas escapadas e detecção automática de `;` vs `,`. Já `seedCatalogoPecas.ts:58-59` faz `rawLine.split(delimiter)` ingênuo (quebra se houver vírgula/ponto-e-vírgula dentro de campo entre aspas) — recomendável reutilizar o parser de `importCatalogoPecas.ts`.
- **Linhas vazias e duplicadas:** Tratadas em `importCatalogoPecas.ts:101,137-141`; em modo `--apply`, aborta sem gravar se houver qualquer linha rejeitada (linhas 234–239).
- **Transação e concorrência:** Usa `AppDataSource.transaction` com `LOCK TABLE ... IN SHARE ROW EXCLUSIVE MODE` (`importCatalogoPecas.ts:241-243`) e chunks de 100 (`linhas 252,255`), seguro para carga global idempotente.

---

## 4. Performance, Requisições e Otimização

### 4.1 Backend — Queries N+1, Falta de Paginação e Gargalos
1. **Query SQL em toda requisição autenticada (`backend/src/middlewares/auth.middleware.ts:78-81` e `135-138`)**:
   - `verificaToken` executa `usuarioRepo.findOne({ where: { usuario: username }, relations: { perfil: true } })` em **100% das chamadas HTTP**, sem cache curto em Redis (ex.: TTL 30–60s com invalidação ao alterar usuário/perfil). Quando `ADMIN_AUTOMACAO` envia `x-planta-id`, dispara uma 2ª query na tabela `plantas`.
2. **N+1 confirmado no corte (`backend/src/controllers/corte.controller.ts:113-136`)**:
   - Dentro do loop `for (const setor of setoresDestino)`, executa `await rastreamentoRepo.findOne(...)` e `await rastreamentoRepo.save(novoRast)` individualmente. Deve ser substituído por uma única consulta `In(setorIds)` e um `save` em lote.
3. **Listagens sem paginação obrigatória (payload ilimitado)**:
   - `backend/src/controllers/inspecoes.controller.ts:1158-1162` (`GET /inspecoes/divergencias`): quando `page`/`limit` não são informados, retorna **todas** as divergências da planta com 4 `relations` (`inspecao`, `peca`, `setor`, `reportadoPor`).
   - `backend/src/controllers/ocorrencias.controller.ts:481-489` (`GET /ocorrencias`): quando `page`/`limit` não são informados, retorna **todas** as ocorrências com 3 `relations` aninhadas (`ordemTeste.modelo`, `setor`, `reportadoPor`).
   - `backend/src/controllers/etiqueta.controller.ts:346` e `backend/src/services/lote-query.service.ts:523,582`: consultas de histórico/audit_log sem teto defensivo de `take`.
4. **Falta de filtro explícito de `plantaId` na query de peças do corte (`backend/src/controllers/corte.controller.ts:77`)**:
   - `pecaRepo.find({ where: { modeloId: ordem.modeloId } })` não inclui `plantaId: ordem.plantaId`, deixando de aproveitar o índice composto `idx_pecas_planta_modelo (planta_id, modelo_id)`.
5. **Race condition leve no middleware de idempotência (`backend/src/middlewares/idempotency.middleware.ts:119-133`)**:
   - Usa `readRecord` + `writeRecord` não atômicos em vez de `SET key value NX EX` no Redis.

### 4.2 Frontend — Bundle, Assets e Rede
Resultado do build real de produção (`vite build`):
1. **Logos PNG gigantes (1,5 MB desperdiçados)**:
   - `frontend/public/LogoAutomacao.png`: **982 KB** (~1 MB).
   - `frontend/src/assets/brand-symbol-white.png`: **545.49 KB** (embutido no bundle de assets).
   - **Ação:** Converter ambos para SVG ou WebP/PNG otimizado (< 25 KB cada).
2. **Importação estática de `html5-qrcode` (chunk de 369.38 KB / 108.43 KB gzip)**:
   - `frontend/src/composables/useInspecaoQualidade.ts:2` e `frontend/src/composables/useBipagemCamera.ts:2` fazem `import { Html5Qrcode } from 'html5-qrcode'` no topo do módulo.
   - Isso carrega 369 KB de JS mesmo quando o operador usa leitor RFID/código de barras USB sem jamais abrir a câmera. Deve usar `const { Html5Qrcode } = await import('html5-qrcode')` sob demanda ao acionar a câmera.
3. **Chunk `RouteBuilder` pesado (244.47 KB / 77.98 KB gzip)**:
   - Causado pela concentração de `useRouteBuilder.ts` (>1.650 linhas) + `vuedraggable`.
4. **Dependência morta no `package.json`**: `gsap` (`^3.15.0`) em `frontend/package.json:17`.
5. **Baixa cobertura de `Idempotency-Key`**: Apenas 4 referências em todo o `frontend/src` (além de o header ainda não estar liberado no CORS do backend — ver Seção 5).
6. **`localStorage.getItem('erp_user')` sem `try/catch` (`frontend/src/api/auth.store.ts:30`)**: Um JSON corrompido no `localStorage` impede o boot da aplicação inteira antes do Vue montar.

---

## 5. Segurança, Isolamento Multi-Planta e Prontidão de Produção

### 5.1 Segurança Crítica no Backend
1. **Ausência de `app.set('trust proxy', 1)` (`backend/src/server.ts:35`)**:
   - Como o backend roda atrás de um API Gateway (comentário na linha 98), sem `trust proxy` o Express enxerga o IP do proxy como `req.ip` para todos os usuários. Isso faz o `express-rate-limit` (200 req/15min global e 5 tentativas/15min no login) **bloquear a fábrica inteira simultaneamente**.
2. **Bypass de Rate Limit via rota raiz `/` (`backend/src/server.ts:49,56-57,97-99`)**:
   - `globalLimiter` e `heavyLimiter` estão montados apenas em `/api/`, `/api/relatorios/` e `/api/dossies/`.
   - Porém, a linha 99 monta `app.use('/', apiRoutes)` justamente porque o gateway remove `/api/erp-modelagem` antes de encaminhar. Logo, em produção atrás do gateway, **nenhuma rota de negócio nem de relatórios/dossiês passa pelo `globalLimiter` ou `heavyLimiter`**.
3. **Diretório `/uploads` servido publicamente sem autenticação (`backend/src/server.ts:91-95`)**:
   - `app.use('/uploads', ..., express.static(uploadDir))` expõe fotos de ocorrências, anexos de inspeção e **PDFs de dossiês de modelo** sem validar JWT, RBAC ou `planta_id`, e ainda força `Access-Control-Allow-Origin: *`.
4. **Swagger UI exposto em produção (`backend/src/server.ts:64`, `backend/src/config/swagger.ts:40-46`)**:
   - `/api-docs` e `/api-docs.json` ficam públicos sem checar `NODE_ENV !== 'production'`, expondo todos os contratos internos e o IP hardcoded `http://10.100.1.43:3001`.
5. **Credenciais e IP do Redis hardcoded (`backend/src/config/redis.ts:7-9`)**:
   - `const redisHost = process.env.REDIS_HOST || '172.18.0.2';`
   - `const redisPassword = process.env.REDIS_PASSWORD || 'erp_redis_secret';`
   - Falha garantida em produção limpa se a variável não estiver setada e vazamento de senha padrão no código-fonte.
6. **Header `Idempotency-Key` ausente no CORS (`backend/src/config/cors.ts:35`)**:
   - `allowedHeaders` não inclui `'Idempotency-Key'`. Qualquer requisição cross-origin com esse header será rejeitada no preflight `OPTIONS`.
7. **Rate Limiting em memória (`backend/src/config/rateLimits.ts:10-45`)**:
   - Usa `MemoryStore` padrão (não distribuído entre réplicas) e sem `keyGenerator` por usuário autenticado.
8. **Limite de body JSON elevado (`backend/src/server.ts:60-61`)**:
   - `express.json({ limit: '10mb' })` — recomendável reduzir para `1mb`–`2mb` (uploads binários já usam `multer`).

### 5.2 Variáveis de Ambiente (`.env.example` × Código Real)
- **`backend/.env.example` — Variáveis obsoletas (não usadas no código):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (linhas 18–21).
- **`backend/.env.example` — Variáveis reais omitidas:** `LOG_LEVEL`, `DB_POOL_MAX`, `DB_POOL_IDLE_TIMEOUT_MS`, `DB_POOL_CONN_TIMEOUT_MS`, `PUPPETEER_CONCURRENCY`, `PUPPETEER_EXECUTABLE_PATH` (essencial em servidor Linux/Docker onde o Chromium do sistema é usado para gerar PDFs/etiquetas/dossiês).
- **`backend/.env.example:24-26`** traz `REDIS_HOST=172.18.0.2` e `REDIS_PASSWORD=erp_redis_secret` (substituir por placeholders neutros).
- **`frontend/.env.example:3`** lista `VITE_AUTH_API_URL=/api`, variável **nunca lida** no código.
- **Hardcodes de IP de rede interna no frontend (`frontend/src/services/loginFlow.ts:10-11`):**
  - `DEFAULT_PORTAL_UNIX_URL = 'http://10.100.1.43/unix/'`
  - `DEFAULT_DASS_IDENTITIES_URL = 'http://10.100.1.43/identities/'`
  - Em produção, garantir que `VITE_PORTAL_UNIX_URL` e `VITE_DASS_IDENTITIES_URL` sejam injetadas no build do Vite (ou usar caminhos relativos `/unix/` e `/identities/`).

### 5.3 Isolamento Multi-Planta (`planta_id`)
- **Middlewares e escopo (`auth.middleware.ts`, `planta-scope.ts`, `websocket.service.ts`):** Excelente arquitetura — `resolvePlantaScopeFromUser` ignora `requestedPlantaId` e sempre usa `req.user.plantaId` (validado no servidor contra `usuarios` e `plantas` ativas). `rastreamentos.controller.ts` delega corretamente a validação para `rastreamento-operacao.service.ts:134,275` (`assertPlantaAccess`).
- **Alinhamento à arquitetura oficial de dados mestres:**
  - **Globais (sem `planta_id`):** `catalogo_pecas` (precisa reverter `planta_id` adicionado em `1792606700000`) e `config_categorias` (já global).
  - **Isoladas por `planta_id`:** `marcas`, `config_opcoes`, `setores`, `modelos`, `ordens_teste`, `rastreamentos`, `inspecoes`, `ocorrencias_producao`, `configuracoes_sistema`, `audit_log` e demais operacionais.
- **Pendências pontuais de isolamento:**
  - `modelos`: remover índice único global remanescente `UQ_modelos_codigo_produto (codigo_produto)` que impede duas plantas de cadastrarem o mesmo código de produto (ver Seção 8.3).
  - `backend/src/database/bootstrap.ts`: criar `plantas` primeiro e popular `config_opcoes` por `plantaId` (ver Seção 2.4).
  - `backend/src/controllers/corte.controller.ts:77`: adicionar `plantaId: ordem.plantaId` no `where` de `pecaRepo.find`.
  - `/uploads` (`backend/src/server.ts:91-95`) e tabela `anexos`: sem isolamento por `planta_id` nem autenticação.

### 5.4 Alinhamento de Build e Start de Produção
- **Typecheck e Build:** `backend` (`npx tsc --noEmit`) e `frontend` (`npx vue-tsc --noEmit` + `vite build`) compilam sem erros.
- **Desalinhamento crítico no `backend/package.json`:**
  - `"start": "node dist/server.js"` funciona em produção.
  - Porém `"migration:run"`, `"db:bootstrap"` e `"import:catalogo-pecas"` (linhas 19, 22, 23) usam `ts-node src/...` em vez de scripts de produção `node dist/...` (e `tsc` não copia `Dados.csv` para `dist/`).

---

## 6. Usabilidade (UX/UI) e Consistência Visual

### 6.1 Defeitos Funcionais de UI em Produção
1. **Tela de Acesso Negado renderiza em branco em produção (`frontend/src/router/index.ts:126-136`)**:
   - Usa `component: { template: '...' }` (runtime template string). O build de produção do Vite usa `vue.runtime.esm-bundler.js`, que não compila templates em runtime.
   - Além disso, o texto está sem acentuação (`"Voce nao possui as permissoes necessarias"`) e não oferece botão para voltar ao início ou fazer logout.
2. **Ausência de página 404 (`frontend/src/router/index.ts`)**:
   - Não existe rota catch-all (`/:pathMatch(.*)*`). URLs inválidas resultam em tela vazia.
3. **Título da aba e favicon quebrados (`frontend/index.html:5,13`)**:
   - `<title>frontend</title>` exposto no navegador em produção (e não há atualização de `document.title` por rota).
   - `<link rel="icon" type="image/svg+xml" href="/favicon.svg" />` aponta para um arquivo inexistente em `frontend/public/` (causa 404 em toda carga de página).

### 6.2 Consistência Visual, Legibilidade no Chão de Fábrica e Copy
- **Pontos fortes:**
  - Paleta clara/azul-neutro (`#f4f6f9`, `#ffffff`, `#2563eb`, `#0b1320`) consistente em todo o app; **zero** uso de `violet`/`purple`/`pink` nas telas.
  - Zero `window.alert`/`window.confirm`/`window.prompt` (usa `useConfirmModal` padronizado).
  - Suporte a `:focus-visible`, `tabular-nums` para números e `prefers-reduced-motion` em `frontend/src/index.css:58-102`.
- **Pontos a melhorar:**
  1. **Tipografia microscópica em telas de chão de fábrica (149 ocorrências de `text-[9px]`/`text-[10px]`/`text-[11px]`):**
     - Especialmente crítico em `InspecaoAvaliacaoPanel.vue:56,59,113`, `InspecaoScannerPanel.vue:113,135,143,150`, `DashboardDetailModal.vue:262,333-357`, `OrderMaintenanceModal.vue:602` e `OrderPrintModal.vue:290`. Em tablets/terminais industriais, textos de 9px–10px prejudicam a leitura rápida. Recomenda-se piso mínimo de `12px` (`text-xs`) para badges/rótulos operacionais.
  2. **Semântica do token `status.warning` (`frontend/tailwind.config.js:45-50`):**
     - `warning.dot` está definido como `#64748b` (cinza) e `warning.text` como `#334155`, ficando visualmente igual a `neutral` em vez de transmitir alerta (âmbar/laranja).
  3. **Copy técnico exposto ao usuário final:**
     - `frontend/src/components/ordens/OrderPrintModal.vue:73,127`: *"A API em execução não reconheceu a rota de tickets por setor. Reinicie o backend e confirme que o gateway aponta para esta versão do projeto."* → Mensagem de debug para dev; trocar por português claro para o operador.
     - `frontend/src/views/DashboardGerencialView.vue:667` e `frontend/src/components/BrandManagerModal.vue:45`: citam `"conexão com a API"` → trocar por `"conexão com o servidor"`.
     - `frontend/src/components/ui/AppShell.vue:103`, `AdminRBAC.vue:79,95,113`, `StatusBadge.vue:106`: usam o acrônimo técnico `"RBAC"` / `"Permissões RBAC"` → preferir `"Perfis e Permissões"` ou `"Controle de Acessos"`.
  4. **Dependência de Google Fonts (`frontend/index.html:7-12`):**
     - Em redes fabris com saída restrita para a internet, o carregamento externo de `fonts.googleapis.com` pode causar timeout visual antes do fallback. Avaliar self-hosting via `@fontsource/inter` ou confirmar liberação de firewall.

---

## 7. Plano de Ação Priorizado (Checklist Go-Live)

### 🔴 Bloqueante para Produção (Corrigir ANTES de subir)

| # | Item | Arquivo / Linha | Causa Raiz | Ação Exata Recomendada |
| :---: | :--- | :--- | :--- | :--- |
| B1 | **Reverter `catalogo_pecas` para global e corrigir `db:bootstrap`** | `CatalogoPeca.ts`, `pecas.service.ts`, `pecas.controller.ts`, `novo-teste.service.ts`, `ficha-tecnica-import.service.ts`, `bootstrap.ts:136-175,396-400` | `1792606700000` isolou `catalogo_pecas` com `planta_id NOT NULL` em desacordo com o negócio (catálogo é global); `bootstrap.ts` roda `ensureConfigCategoriasEOpcoes` antes de criar `plantas` e insere `config_opcoes` sem `plantaId`, além de não criar os perfis base. | 1) Criar migration limpa removendo `planta_id` de `catalogo_pecas` (restaurando `UNIQUE (numero)` global) e remover o filtro `plantaId` de `CatalogoPeca` nos services/controllers. 2) Em `bootstrap.ts`, criar as 6 `plantas` primeiro, manter `config_categorias` global, popular `config_opcoes` por `plantaId`, manter `marcas` isolada por planta, rodar `syncCatalogoPecas` global e criar perfis base (`ADMIN`, `GESTOR`, `MODELAGEM`, `QUALIDADE`, `OPERADOR`). |
| B2 | **Consolidar `Dados.csv` como fonte canônica única e habilitar carga em `dist/`** | `backend/src/database/importCatalogoPecas.ts:218`, `backend/src/database/seeds/seedCatalogoPecas.ts:26-32,58-59`, `backend/package.json` | `seedCatalogoPecas.ts` prioriza o duplicado divergente `catalogo-pecas.csv` com parser `split()` ingênuo; `tsc` não copia `Dados.csv` para `dist/database/seeds/fixtures/`, quebrando a carga em produção sem `ts-node`. | Remover `catalogo-pecas.csv`, apontar `seedCatalogoPecas.ts` exclusivamente para `Dados.csv` reutilizando o parser robusto de `importCatalogoPecas.ts`, e copiar `Dados.csv` para `dist/database/seeds/fixtures/` no script `build`. |
| B2.1 | **Remover índice único global legado em `modelos.codigo_produto`** | `backend/src/migrations/1791980300000-PcpModelagemOrdem.ts:27` (remanescente no PostgreSQL) | `1792606700000:156` buscou apenas `CONSTRAINT UNIQUE`, deixando vivo o `UNIQUE INDEX` `UQ_modelos_codigo_produto (codigo_produto)` junto com `uq_modelos_planta_codigo_produto`. | Dropar `UQ_modelos_codigo_produto` na migration limpa pré-Go-Live para que plantas distintas possam cadastrar o mesmo `codigo_produto`. |
| B3 | **Ativar `trust proxy` e corrigir bypass do Rate Limit** | `backend/src/server.ts:35,49,56-57,97-99` | Sem `app.set('trust proxy', 1)`, o rate limit conta todos os usuários sob o IP do gateway; além disso, `app.use('/', apiRoutes)` escapa de `globalLimiter` e `heavyLimiter` (montados só em `/api/`). | Adicionar `app.set('trust proxy', 1)` (ou env `TRUST_PROXY`) e aplicar `globalLimiter` e `heavyLimiter` também nas rotas sem prefixo `/api` (`/relatorios`, `/dossies`, `/`). |
| B4 | **Proteger `/uploads` com autenticação e escopo de planta** | `backend/src/server.ts:91-95` | `express.static(uploadDir)` expõe fotos e PDFs de dossiês publicamente com `Access-Control-Allow-Origin: *` sem JWT nem check de `planta_id`. | Remover exposição pública aberta ou servir arquivos via rota autenticada (`verificaToken` + validação de propriedade/planta) com CORS restrito à whitelist. |
| B5 | **Remover hardcode de IP e senha do Redis** | `backend/src/config/redis.ts:7-9` | Fallbacks `172.18.0.2` e `erp_redis_secret` embutidos no código-fonte. | Em produção (`NODE_ENV === 'production'`), exigir `REDIS_HOST` via env (ou desabilitar explicitamente via `REDIS_ENABLED=false`) e nunca manter senha default hardcoded. |
| B6 | **Corrigir rota `/dashboard/acesso-negado` em produção** | `frontend/src/router/index.ts:126-136` | Usa `template` inline que não renderiza no build `runtime-only` do Vue 3 em produção. | Substituir por componente SFC real (`AcessoNegadoView.vue`) com texto acentuado, orientação clara e botão de voltar/sair. |
| B7 | **Adicionar scripts de produção sem `ts-node`** | `backend/package.json:19,22,23` | `migration:run`, `db:bootstrap` e `import:catalogo-pecas` exigem `ts-node` (`devDependency`). | Criar scripts `migration:run:prod`, `db:bootstrap:prod` e `import:catalogo-pecas:prod` usando `node dist/...` e `typeorm migration:run -d dist/config/database.js`. |
| B8 | **Desabilitar Swagger público em produção** | `backend/src/server.ts:64`, `backend/src/config/swagger.ts:40-46` | `/api-docs` e `/api-docs.json` ficam abertos em produção e exibem IP interno `10.100.1.43:3001`. | Condicionar `swaggerSetup(app)` a `process.env.NODE_ENV !== 'production' || process.env.SWAGGER_ENABLED === 'true'` e remover IPs fixos. |

---

### 🟠 Recomendado antes do Go-Live (Performance, Segurança e UX)

| # | Item | Arquivo / Linha | Causa Raiz | Ação Exata Recomendada |
| :---: | :--- | :--- | :--- | :--- |
| R1 | **Liberar `Idempotency-Key` no CORS** | `backend/src/config/cors.ts:35` | Header ausente em `allowedHeaders`, bloqueando preflight cross-origin. | Adicionar `'Idempotency-Key'` em `allowedHeaders` e usar `SET ... NX EX` atômico em `idempotency.middleware.ts:119-133`. |
| R2 | **Cachear lookup de usuário no `verificaToken`** | `backend/src/middlewares/auth.middleware.ts:78-81,135-138` | Dispara 1–2 queries SQL em 100% das requisições autenticadas. | Cachear usuário+perfil no Redis (TTL 30–60s) com invalidação ao editar usuário/perfil/planta. |
| R3 | **Eliminar N+1 e incluir `plantaId` no corte** | `backend/src/controllers/corte.controller.ts:77,113-136` | `findOne` e `save` executados dentro de loop `for`; query de peças sem `plantaId`. | Buscar rastreamentos existentes em 1 query com `In(setorIds)`, salvar novos em lote e incluir `plantaId: ordem.plantaId` na linha 77. |
| R4 | **Paginação padrão em divergências e ocorrências** | `backend/src/controllers/inspecoes.controller.ts:1158`, `ocorrencias.controller.ts:481` | Quando `page`/`limit` não são enviados, retorna tabela inteira sem `take`. | Aplicar limite defensivo padrão (ex.: `take: 100` ou paginação obrigatória). |
| R5 | **Otimizar logos PNG e lazy-load de `html5-qrcode`** | `frontend/public/LogoAutomacao.png` (982 KB), `brand-symbol-white.png` (545 KB), `useBipagemCamera.ts:2`, `useInspecaoQualidade.ts:2` | 1,5 MB em 2 logos e 369 KB de biblioteca de câmera carregados mesmo sem abrir câmera. | Comprimir logos (< 25 KB / SVG) e carregar `html5-qrcode` via `await import('html5-qrcode')` apenas ao abrir a câmera. |
| R6 | **Corrigir `<title>`, `/favicon.svg`, rota 404 e `JSON.parse` seguro** | `frontend/index.html:5,13`, `frontend/src/router/index.ts`, `frontend/src/api/auth.store.ts:30` | Título `"frontend"`, favicon 404, sem rota 404, `JSON.parse` sem `try/catch` no boot. | Definir `<title>ERP Modelagem</title>`, adicionar `favicon.svg` em `frontend/public/`, criar rota catch-all 404 e envolver `JSON.parse(userRaw)` em `try/catch`. |
| R7 | **Atualizar `.env.example` e revisar URLs de login** | `backend/.env.example`, `frontend/.env.example`, `frontend/src/services/loginFlow.ts:10-11` | Variáveis `SMTP_*` e `VITE_AUTH_API_URL` mortas; faltam `LOG_LEVEL`, `DB_POOL_*` e `PUPPETEER_EXECUTABLE_PATH`; fallback `10.100.1.43` hardcoded. | Sincronizar ambos `.env.example` com as variáveis reais e garantir configuração via env de `VITE_PORTAL_UNIX_URL` / `VITE_DASS_IDENTITIES_URL` no build de produção. |
| R8 | **Melhorar legibilidade e copy no chão de fábrica** | `InspecaoAvaliacaoPanel.vue`, `InspecaoScannerPanel.vue`, `OrderPrintModal.vue:73,127`, `AppShell.vue:103`, `tailwind.config.js:45-50` | 149 ocorrências de `9px–11px`, token `warning` cinza e jargões técnicos (`API`, `RBAC`, `"Reinicie o backend"`). | Subir textos operacionais para no mínimo `12px` (`text-xs`), corrigir cor âmbar em `status.warning` e reescrever mensagens técnicas em português natural. |
| R9 | **Validar pré-instalação das extensões PostgreSQL e `express.json` 1–2MB** | `prepare.ts:26`, `1792161400000:19`, `1792605600000:35`, `server.ts:60` | Extensões `uuid-ossp`, `pg_trgm`, `pgcrypto` exigem privilégio elevado; limite JSON em 10MB. | Documentar pré-requisito no runbook de DBA para o banco de produção e reduzir `express.json` para `2mb`. |

---

### 🟡 Limpeza / Higiene (Baixo Risco)

| # | Item | Arquivo / Linha | Causa Raiz | Ação Exata Recomendada |
| :---: | :--- | :--- | :--- | :--- |
| H1 | **Remover arquivos órfãos e entidade não usada** | `ConfigHistoricoTab.vue`, `WizardStepRota.vue`, `PageContainer.vue`, `backend/src/entities/TipoLote.ts` | Sobras de refatorações sem uso em produção. | Remover após confirmar nos testes (`ui-components.spec.ts`). |
| H2 | **Remover dependências não usadas** | `frontend/package.json:17` (`gsap`), `backend/package.json:75` (`yauzl`) | Instaladas e nunca importadas. | Remover via `npm uninstall` e regenerar lockfiles. |
| H3 | **Limpar resíduos locais e scripts de teste** | `backend/uploads/*`, `backend/src/scripts/limpar-dados-teste.ts`, `backend/src/database/purgeTestCutSectors.ts`, `catalogo-pecas.csv` duplicado | Arquivos locais de teste/planejamento e CSV duplicado. | Limpar `backend/uploads/`, remover ou isolar scripts pontuais de teste fora do build de produção e manter apenas 1 CSV canônico. |
| H4 | **Higienizar `console.error`/`warn` no frontend e `main` no backend** | 37 ocorrências em `frontend/src/**`, `backend/package.json:5` | Logs soltos no console do navegador em produção e `"main": "index.js"`. | Encapsular logs de frontend atrás de `import.meta.env.DEV` e ajustar `"main": "dist/server.js"`. |

---

## 8. Auditoria Profunda do Schema e Banco de Dados (Padrão Industrial)

Auditoria exaustiva das **42 entidades** em `backend/src/entities/` (41 ativas em `database.ts` + 1 não registrada), das **52 migrations** em `backend/src/migrations/` e do schema efetivo resultante no PostgreSQL (`erp_modelagem`, 41 tabelas de negócio + `migrations` + 284 partições mensais de `audit_log` e `rastreamentos`), cruzando cada tabela e coluna com `backend/src/controllers/`, `backend/src/services/` e `frontend/src/`.

### 8.1 Tabelas e Colunas Mortas / Não Utilizadas

#### A. Entidade e Tabelas 100% Mortas (Zero Leitura e Zero Escrita em Produção)
| Artefato / Tabela | Situação | Evidência no Código |
| :--- | :--- | :--- |
| `backend/src/entities/TipoLote.ts` | **Entidade órfã** | Não registrada em `database.ts`; o enum `TipoLote` usado no código é importado de `entities/Rastreamento.ts`. |
| `insights_qualidade` (`InsightQualidade.ts`) | **100% morta** | 0 referências em controllers, services, workers ou frontend; 0 registros. Todas as 6 colunas de domínio (`dados_pareto`, `dados_setor_reprovacao`, `resumo_ia`, `recomendacoes_ia`, `periodo_inicio`, `periodo_fim`) jamais são lidas ou gravadas. |
| `emails` (`Email.ts`) | **100% morta** | Apenas registrada em `database.ts`; 0 referências em services/controllers de envio (alinhado às variáveis `SMTP_*` mortas no `.env.example`). Nenhuma coluna (`tipo_email`, `assunto`, `corpo_html`, `destinatarios`, `data_envio`, `erro_mensagem`) é usada. |

#### B. Tabelas Somente-Leitura / Sem Fluxo de Escrita em Produção (Módulos Incompletos ou Legados)
| Tabela(s) | Onde é lida | Lacuna encontrada |
| :--- | :--- | :--- |
| `validacoes_setor` (`ValidacaoSetor.ts`) | Apenas `historico.service.ts:422-431` | Nenhum controller/service grava registros nesta tabela. |
| `inspecao_pecas` (`InspecaoPeca.ts`) | Apenas `historico.service.ts:286` | Nenhum controller/service grava registros; `inspecoes.controller.ts` não popula `inspecao_pecas`. |
| `etapa_corte_pecas` (`EtapaCortePeca.ts`) | Apenas `historico.service.ts:660` | Nenhum controller/service grava registros; `corte.controller.ts` grava apenas `etapas_corte`. |
| **Subsistema de Checklists** (`checklists`, `checklist_itens`, `checklist_templates`, `checklist_template_itens`, `catalogo_itens_checklist`) | `order-state-machine.service.ts:141`, `dossie.service.ts:839`, `historico.service.ts:393`, `configuracoes.service.ts:545,662`, `marca.service.ts:221,320` | Populadas **apenas no `seed.ts` de desenvolvimento**; não há controller/service em produção que crie ou preencha checklists. **Alerta operacional:** 4 transições em `transicoes_fluxo` (`EM_CORTE->INSPECAO_QUALIDADE`, `INSPECAO_QUALIDADE->APOIO/SERIGRAFIA/COSTURA`) possuem `exige_checklist = true`, o que causará `PreCondicaoChecklistError` se o endpoint de transição de estado for acionado sem módulo de checklist ativo. |

#### C. Colunas Mortas ou Redundantes em Tabelas Ativas
| Tabela.Coluna | Uso em Produção | Diagnóstico |
| :--- | :--- | :--- |
| `configuracoes_sistema.schema_validacao` | **0 usos** (backend e frontend) | Criada na migration `1792604900000`, nunca validada nem exibida. |
| `configuracoes_sistema.valor_padrao` | Apenas `INSERT` no `bootstrap.ts:359` | Nunca lida em runtime (nem em fluxo de reset para padrão). |
| `perfis.permissoes` (`jsonb`) | Legado substituído por `perfil_permissoes` | `rbac.service.ts:10` lê exclusivamente de `perfil_permissoes`; `admin-rbac.service.ts:187` apenas grava `{}` vazio. |
| `marcas.logo_url` | Apenas `swagger.ts` | 0 usos em controllers, services ou frontend (a UI usa `cor_hex`). |
| `estacoes_trabalho.tipo_equipamento` | Apenas `seed.ts` de dev | Nunca lida nem gravada em rotas de produção. |
| `ordens_teste.data_fim_prevista` | Apenas projeção em `lote-query.service.ts` e `swagger.ts` | Nunca gravada na criação ou atualização de ordens. |
| `usuarios.gestor_id` | Apenas `auth.service.ts` e `swagger.ts` | Sem CRUD, hierarquia ou regra de negócio que utilize gestor. |
| `plantas.endereco` | Apenas `seed.ts` e `admin.schema.ts` | Não exibida nem editada no frontend. |
| `catalogo_itens_checklist.numero_item`, `catalogo_itens_checklist.tipo_resposta`, `checklist_template_itens.tipo_resposta` | Apenas `seed.ts` de dev | 0 usos em produção. |
| `usuarios` (`codigo_crachao`, `codigo_cracha`, `rfid`, `codigo_barras_cracha`) | **4 colunas `UNIQUE` paralelas** | Todas ainda são consultadas como fallback em `auth.service.ts` e controllers de bipagem — não remover sem plano de migração de dados, mas documentar como dívida técnica de consolidação. |

---

### 8.2 Padronização Industrial (Nomenclatura, Tipos, Auditoria, Enums e PKs)

1. **Quebra de `snake_case` no PostgreSQL (4 colunas `camelCase`):**
   - `inspecoes."tipoInspecao"`, `inspecoes."tipoLote"`, `rastreamentos."tipoLote"` e `rota_modelo."tipoExecucao"`.
   - Exigem aspas duplas em toda query SQL nativa e conflitam com `tickets_setor.tipo_lote` e `eventos_transferencia.tipo_lote` (que seguem `snake_case`).
2. **Inconsistência crítica de `timestamp` vs `timestamptz`:**
   - **98 colunas** de data/hora usam `timestamp without time zone` (incluindo `created_at`/`updated_at` de 37 tabelas, `rastreamentos`, `ordens_teste` e `audit_log`), enquanto **6 colunas** das migrations mais recentes (`configuracoes_sistema`, `configuracao_historico`, `transicoes_fluxo`, `eventos_transferencia`) usam `timestamp with time zone` (`timestamptz`).
   - Em ERP multi-planta (unidades em diferentes fusos do Brasil), o padrão industrial exige **`timestamptz` uniforme** para evitar distorção de SLA e auditoria.
3. **Precisão Numérica (`numeric` vs `float`):**
   - ✅ **Conforme:** 0 colunas `real` ou `double precision` (`FLOAT`/`DOUBLE`) em todo o schema. Durações e SLAs usam `integer` (minutos).
4. **Tipos Textuais (`varchar` vs `text`):**
   - ✅ **Conforme:** todas as 76 colunas `varchar` em tabelas de negócio possuem limite explícito (`2` a `500`); campos livres usam `text`.
5. **Colunas de Auditoria (`created_at` / `updated_at`):**
   - ✅ Tabelas imutáveis/append-only (`audit_log`, `configuracao_historico`, `eventos_transferencia`) corretamente possuem apenas `created_at`.
   - ⚠️ `rbac_catalogo` não possui `created_at` nem `updated_at`.
6. **Enums Duplicados, Strings Livres e Drift Entidade × Banco:**
   - **Drift real:** `EventoTransferencia.ts:54,71` declara `tipo_lote` e `declaracao` como `type: 'enum'`, mas no PostgreSQL ambas são `varchar` (com `CHECK` apenas em `declaracao`, sem `CHECK` em `tipo_lote`).
   - **Duplicação de Enums:** `TipoLote` está replicado em 3 tipos PostgreSQL distintos (`inspecoes_tipolote_enum`, `rastreamentos_tipolote_enum`, `tickets_setor_tipo_lote_enum`) + `varchar` em `eventos_transferencia`. `ResultadoConformidade` está duplicado em `etapas_corte_resultado_conformidade_enum` e `etapa_corte_pecas_resultado_conformidade_enum`.
   - **Status/Severidade sem `CHECK` nem `ENUM`:** `divergencias.gravidade`, `divergencias.tipo_divergencia`, `inspecao_pecas.resultado`, `retrabalhos.status` e `ordens_teste.prioridade_pcp` são `varchar` livres (enquanto `ocorrencias_producao.gravidade` usa `ENUM`).
7. **Geração de Chaves Primárias (`UUIDv7` vs `UUIDv4` vs sem `DEFAULT`):**
   - 16 tabelas de alto volume usam `DEFAULT erp_modelagem.uuid_generate_v7()` e 19 usam `DEFAULT uuid_generate_v4()`.
   - **5 tabelas não possuem `DEFAULT` na PK `id` no banco:** `catalogo_pecas`, `catalogo_itens_checklist`, `configuracoes_sistema`, `configuracao_historico` e `transicoes_fluxo` — dependem exclusivamente do hook `@BeforeInsert()` do TypeORM (inserções via SQL/script sem `id` explícito falham).
8. **Qualificação de Schema nos Decorators e na Extensão `pg_trgm`:**
   - Apenas 5 entidades especificam `schema: 'erp_modelagem'` no `@Entity`; as demais 36 herdam do `DataSource` (padronizar).
   - No banco de desenvolvimento auditado, os índices GIN de `catalogo_pecas` referenciam `sobra_corte.gin_trgm_ops` (porque `pg_trgm` estava instalada no schema de outro projeto no mesmo cluster). Em produção limpa, instalar `pg_trgm`, `uuid-ossp` e `pgcrypto` no schema `public` (ou `extensions`).

---

### 8.3 Integridade Referencial, Constraints e Regras `ON DELETE`

#### A. Constraints `UNIQUE` Quebrando Multi-Tenancy ou Regras de Negócio
1. **🔴 CRÍTICO — `UQ_modelos_codigo_produto (codigo_produto)` sobreviveu à migration `1792606700000`:**
   - Criado como `UNIQUE INDEX` em `1791980300000-PcpModelagemOrdem.ts:27`. A migration `1792606700000:156` tentou removê-lo via `dropSingleColumnUniqueConstraints` (que consulta apenas `pg_constraint` do tipo `'u'`), deixando o índice único global ativo junto com `uq_modelos_planta_codigo_produto (planta_id, codigo_produto)`.
   - **Impacto:** duas unidades diferentes **não conseguem** cadastrar o mesmo `codigo_produto`.
2. **⚠️ `UQ_ordens_teste_modelo_id (modelo_id)` (`1791980300000:28`):**
   - Impõe relação estrita `1:1` entre `modelos` e `ordens_teste` no PostgreSQL, embora `Modelo.ts:84` declare `@OneToMany(() => OrdemTeste)`. Validar com o negócio se um modelo reprovado/retestado pode gerar uma segunda ordem; se sim, este índice único precisa ser removido ou tornado parcial (`WHERE status NOT IN ('REPROVADO', 'LIBERADO_PRODUCAO')`).
3. **Unicidades faltantes em tabelas isoladas por planta:**
   - `setores`: falta `UNIQUE (planta_id, lower(nome))` (equivalente ao `uq_marcas_planta_lower_nome` de `marcas`).
   - `rota_modelo`: falta `UNIQUE (planta_id, modelo_id, versao, setor_id)` e `UNIQUE (planta_id, modelo_id, versao, ordem)`.

#### B. Chaves Estrangeiras (`FK`) Ausentes no Banco
| Tabela.Coluna | Referência Esperada | Situação Atual |
| :--- | :--- | :--- |
| `pecas.setor_corte_opcao_id` | `config_opcoes(id) ON DELETE RESTRICT` | Entidade `Peca.ts:61` declara `@ManyToOne`, mas **não existe FK no PostgreSQL**. |
| `setores.tipo_opcao_id` | `config_opcoes(id) ON DELETE RESTRICT` | Apenas coluna `uuid NOT NULL`, sem FK. |
| `checklist_templates.setor_tipo_opcao_id` | `config_opcoes(id) ON DELETE RESTRICT` | Apenas coluna `uuid NOT NULL`, sem FK. |
| `rastreamentos.inspecao_saida_id` | `inspecoes(id) ON DELETE SET NULL` | Apenas coluna `uuid`, sem FK. |
| `audit_log.planta_id` | `plantas(id) ON DELETE RESTRICT` | Coluna `uuid NULLABLE`, sem FK (permite auditoria órfã de planta). |
| `anexos` (`entidade_tipo`, `entidade_id`) | Sem FK (polimórfica) e **sem `planta_id`** | Impossibilita validação referencial e isolamento direto por `planta_id` no banco. |

#### C. Regras `ON DELETE CASCADE` Perigosas em Dados Históricos
Pelo padrão industrial (e invariante de imutabilidade do ERP), exclusões físicas nunca devem propagar cascata sobre registros históricos/operacionais:
- **🔴 `ordens_teste` → 12 tabelas filhas com `ON DELETE CASCADE`:** `rastreamentos`, `inspecoes`, `divergencias`, `retrabalhos`, `ocorrencias_producao`, `aprovacoes_finais`, `validacoes_setor`, `checklists`, `dossies_modelo`, `tickets_setor`, `eventos_transferencia` e `emails`. Qualquer `DELETE` em `ordens_teste` apaga silenciosamente toda a rastreabilidade, aprovações e histórico fabril. **Alterar para `ON DELETE RESTRICT`.**
- **🔴 `rastreamentos` → `etapas_corte` e `etapas_apoio` (`ON DELETE CASCADE`):** alterar para `RESTRICT`.
- **🔴 `config_categorias` → `config_opcoes` (`ON DELETE CASCADE`):** deletar uma categoria global apagaria opções de todas as plantas em cascata. **Alterar para `RESTRICT`.**
- **🔴 `configuracoes_sistema` → `configuracao_historico` (`ON DELETE CASCADE`):** apaga o histórico de auditoria de parâmetros se a configuração for excluída. **Alterar para `RESTRICT`.**
- **🟠 `insights_qualidade` → `plantas` (`ON DELETE CASCADE`):** inconsistente com todas as demais tabelas (que usam `RESTRICT` em `planta_id`) — caso a tabela não seja removida, alterar para `RESTRICT`.

#### D. Colunas `NOT NULL` e Isolamento Direto por `planta_id`
- **Drift `NOT NULL`:** `Rastreamento.ts:56` declara `plantaId` como `nullable: true`, mas a coluna `rastreamentos.planta_id` no banco já é `NOT NULL` (alinhar decorator).
- **`plantas.codigo`:** atualmente `nullable: true`, mas é chave natural usada em bootstrap e integrações — tornar `NOT NULL`.
- **`ordens_teste.possui_caixa_teste`:** `boolean DEFAULT false` porém `nullable: true` — tornar `NOT NULL`.
- **Tabelas operacionais sem `planta_id` direto:** conforme a diretriz de isolamento estrito (`inspecoes`, `ocorrencias_producao`, `audit_log` e demais operacionais), hoje `inspecoes`, `ocorrencias_producao`, `divergencias`, `retrabalhos`, `tickets_setor`, `dossies_modelo`, `aprovacoes_finais`, `checklists` e `anexos` não possuem `planta_id` direto (apenas herdado via `ordem_teste_id`, e ausente em `anexos`). Para **Go-Live**, `anexos.planta_id` (para fechar B4) e `inspecoes`/`ocorrencias_producao` (para queries diretas paginadas sem JOIN obrigatório em `ordens_teste`) são as prioridades máximas.

---

### 8.4 Índices Redundantes / Sobrepostos e FKs sem Índice

#### A. Índices Redundantes ou Sobrepostos (Desperdício de Escrita, WAL e Disco)
| Tabela | Índice Redundante / Remover | Coberto por / Motivo |
| :--- | :--- | :--- |
| `catalogo_pecas` | `idx_catalogo_pecas_trgm_nome` (`gin (nome)`) | Coberto por `idx_catalogo_pecas_trgm_busca` (`gin (nome \|\| ' ' \|\| numero \|\| ' ' \|\| codigo_original) WHERE ativo = true`), que é o único usado em `pecas.service.ts:125`. Índices GIN são caros em escrita/disco (~22 MB na tabela atual). |
| `modelos` | `UQ_modelos_codigo_produto` (`codigo_produto`) | Sobrepõe e **quebra** `uq_modelos_planta_codigo_produto (planta_id, codigo_produto)`. |
| `config_opcoes` | `idx_config_opcoes_planta_categoria` (`planta_id, categoria_id`) | Prefixo exato de `uq_config_opcoes_planta_categoria_valor (planta_id, categoria_id, valor)`. |
| `configuracoes_sistema` | `idx_configuracoes_sistema_categoria_ativo` (`categoria, ativo`) | Legado pré-multi-planta, coberto por `idx_configuracoes_sistema_planta_categoria (planta_id, categoria, ativo)`. |
| `transicoes_fluxo` | `idx_transicoes_origem_destino` (`status_origem, status_destino`) | Legado pré-multi-planta, coberto por `idx_transicoes_fluxo_planta_origem_destino (planta_id, status_origem, status_destino)`. |
| `tickets_setor` | `idx_tickets_setor_codigo_setor` (`codigo_barras, setor_id`) | Redundante com `uq_tickets_setor_codigo_barras (codigo_barras)` (chave já única). |
| `rastreamentos` | `idx_rastreamentos_setor_datas` (`setor_id, data_entrada, data_saida`) | Coberto por `idx_rastreamentos_planta_setor_datas (planta_id, setor_id, data_entrada, data_saida)`. Em tabela particionada, cada índice extra se replica em todas as partições mensais (hoje são **12 índices** por partição — avaliar também consolidação entre `idx_rastreamento_lookup_esteira`, `idx_rastreamentos_ordem_tipo_status` e `idx_rastreamentos_planta_ordem_setor_lote`). |
| `ordens_teste` | `idx_ordens_teste_modelo_planta` (`modelo_id, planta_id, status`) | Redundante enquanto `UQ_ordens_teste_modelo_id (modelo_id)` garantir no máximo 1 linha por `modelo_id`. |

#### B. Chaves Estrangeiras e Chaves de Busca sem Índice (58 FKs sem índice líder no schema)
Em vez de indexar cegamente todas as 58 FKs (o que degradaria escrita), priorizar as que sofrem **Seq Scan frequente** ou **lock em exclusão/inativação**:
- **🔴 Alta Prioridade (Criar antes do Go-Live):**
  1. `anexos (entidade_tipo, entidade_id)` — **única tabela operacional de alto acesso com zero índices além da PK**; toda leitura de fotos de inspeção/ocorrência faz Seq Scan.
  2. `modelos (planta_id, marca_id)` — listagens filtradas por marca e validação de exclusão de marca.
  3. `setores (planta_id, ativo)` — tabela consultada em quase toda tela; hoje só tem PK.
  4. `usuarios (planta_id, ativo)` e `usuarios (perfil_id)` — listagem RBAC, autenticação e gestão de usuários por planta.
  5. `pecas (catalogo_peca_id)` — hoje existe apenas `IDX_pecas_modelo_catalogo (modelo_id, catalogo_peca_id)`, que não atende checagens por `catalogo_peca_id`.
  6. `divergencias (inspecao_id)` e `retrabalhos (divergencia_id)` — consultas de qualidade e fechamento de divergência.
  7. `aprovacoes_finais (ordem_teste_id)` e `checklists (ordem_teste_id, status)` — dossiê e máquina de estados.
- **🟡 Baixa Prioridade (Não criar sem evidência em `pg_stat_user_tables`):** FKs de autoria (`criado_por_id`, `reportado_por_id`, `resolvido_por_id`, `atualizado_por_id`, `gerado_por_id`) e tabelas de baixo volume (`estacoes_trabalho`, `dossies_modelo`).

---

### 8.5 Veredito de Limpeza e Padronização (Pré-Go-Live vs. Pós-Go-Live)

| Classificação | Ação via Migration Limpa / Entidade | Justificativa |
| :--- | :--- | :--- |
| **🔴 Obrigatório antes do Go-Live** | **1.** Remover `planta_id`, `fk_catalogo_pecas_planta`, `uq_catalogo_pecas_planta_numero` e `idx_catalogo_pecas_planta_ativo` de `catalogo_pecas`, restaurando `UNIQUE (numero)` global.<br>**2.** Dropar índice único legado `UQ_modelos_codigo_produto` em `modelos`.<br>**3.** Criar índice `idx_anexos_entidade (entidade_tipo, entidade_id)` e adicionar `planta_id` em `anexos` (suporte a B4).<br>**4.** Trocar `ON DELETE CASCADE` para `ON DELETE RESTRICT` nas 12 FKs de `ordens_teste`, nas 2 de `rastreamentos`, em `config_categorias -> config_opcoes` e `configuracoes_sistema -> configuracao_historico`.<br>**5.** Revisar as 4 transições com `exige_checklist = true` em `transicoes_fluxo` (desativar flag até o módulo de checklist existir em produção). | Corrige quebras reais de multi-tenancy, destrava `bootstrap.ts` e `importCatalogoPecas.ts`, impede destruição em cascata de dados históricos e elimina Seq Scan crítico em `anexos`. |
| **🟠 Recomendado antes do Go-Live** | **1.** Dropar os **7 índices redundantes** listados na Seção 8.4-A (`idx_catalogo_pecas_trgm_nome`, `idx_config_opcoes_planta_categoria`, `idx_configuracoes_sistema_categoria_ativo`, `idx_transicoes_origem_destino`, `idx_tickets_setor_codigo_setor`, `idx_rastreamentos_setor_datas`, `idx_ordens_teste_modelo_planta`).<br>**2.** Criar os **índices de alta prioridade** da Seção 8.4-B (`modelos`, `setores`, `usuarios`, `pecas`, `divergencias`, `retrabalhos`, `aprovacoes_finais`, `checklists`).<br>**3.** Adicionar FKs ausentes (`pecas.setor_corte_opcao_id`, `setores.tipo_opcao_id`, `rastreamentos.inspecao_saida_id`) e `UNIQUE` faltantes (`setores`, `rota_modelo`).<br>**4.** Remover entidade órfã `TipoLote.ts`, colunas 100% mortas (`configuracoes_sistema.schema_validacao`, `marcas.logo_url`, `perfis.permissoes`) e tabelas 100% mortas (`insights_qualidade`, `emails`) se não houver roadmap imediato.<br>**5.** Adicionar `DEFAULT erp_modelagem.uuid_generate_v7()` nas 5 PKs sem default e corrigir `NOT NULL` em `plantas.codigo`, `ordens_teste.possui_caixa_teste` e decorator de `Rastreamento.plantaId`.<br>**6.** Adicionar `planta_id NOT NULL` direto em `inspecoes` e `ocorrencias_producao` (alinhando à arquitetura de isolamento estrito). | Reduz custo de escrita/WAL (especialmente em `catalogo_pecas` e `rastreamentos`), fecha lacunas de integridade referencial e remove peso morto antes de popular produção. |
| **🟢 OK / Pós-Go-Live (Baixo Risco)** | **1.** Padronizar as 4 colunas `camelCase` (`tipoInspecao`, `tipoLote`, `tipoExecucao`) para `snake_case` (exige ajuste coordenado em queries SQL nativas de `historico.service.ts` e `rastreamentos`).<br>**2.** Migrar as 98 colunas `timestamp` para `timestamptz` (planejar janela dedicada com validação de timezone no frontend).<br>**3.** Unificar os 3 enums duplicados de `TipoLote` e consolidar as 4 colunas de crachá/RFID em `usuarios`.<br>**4.** Manter como **OK**: ausência total de `FLOAT`/`DOUBLE`, limites explícitos em `varchar`, particionamento mensal de `audit_log` e `rastreamentos`, uso de `UUIDv7` nas tabelas de alto volume e `synchronize: false`. | Melhorias estruturais válidas, mas que envolvem maior superfície de refatoração de queries e não bloqueiam a entrada segura em produção. |
