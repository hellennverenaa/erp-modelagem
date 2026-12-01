---
name: enterprise-backend-standards
description: Padrão corporativo enterprise para arquitetura backend, APIs, segurança multi-tenant, otimização de banco de dados e redução drástica de requisições de rede. Use obrigatoriamente ao projetar, implementar ou auditar endpoints, serviços, queries, caches e integrações do ERP.
---

# Padrão Corporativo de Backend, Segurança e Otimização

Todo código backend, contrato de API e acesso a dados neste projeto deve obedecer rigorosamente às normas abaixo. O objetivo é garantir tolerância a falhas, segurança de nível corporativo e **eficiência máxima de rede e banco de dados** (zero desperdício de requisições).

---

## 1. Eficiência de Requisições e Rede (Zero Spam por Clique)

O backend deve ser projetado para impedir que o cliente precise disparar múltiplas chamadas HTTP a cada interação ou clique do usuário.

1. **Endpoints Agregados (Composição de Tela / BFF):**
   - Nunca force o frontend a fazer 4 ou 5 requisições separadas para montar uma única tela complexa do ERP (ex: abrir formulário de Pedido de Venda).
   - Crie endpoints de contexto/bootstrap (ex: `GET /api/v1/sales-orders/form-context`) que retornam em **uma única requisição** os metadados necessários (condições de pagamento, tabelas de preço ativas, alíquotas padrão, parâmetros da filial) com cache agressivo.
2. **Operações em Lote (Batch / Bulk APIs):**
   - Nunca crie fluxos onde alterar 20 itens de um pedido ou aprovar 15 títulos dispare 15 requisições `PATCH`/`POST` individuais.
   - Todo recurso manipulável em grade/lista deve expor endpoints em lote (ex: `POST /api/v1/financial-titles/bulk-approve`, `PUT /api/v1/orders/:id/items/batch`) executados dentro de uma única transação no banco.
3. **Cache HTTP Condicional (`ETag` e `Cache-Control`):**
   - Cadastros auxiliares e tabelas mestras de baixa volatividade (CFOP, NCM, CST, planos de contas, estados/municípios, configurações da empresa) devem retornar headers `ETag` e `Cache-Control: private, max-age=300, must-revalidate`.
   - Se o dado não mudou, o backend deve responder `304 Not Modified` sem trafegar payload JSON e sem reexecutar queries pesadas.
4. **Filtros Compostos e Busca Otimizada:**
   - Endpoints de listagem devem aceitar filtros combinados, ordenação e busca textual em uma única chamada (`GET /api/v1/products?q=parafuso&categoryId=10&onlyInStock=true&cursor=...`), evitando que o cliente baixe listas inteiras para filtrar na memória ou faça chamadas sequenciais.
5. **Idempotência Obrigatória em Mutações Críticas:**
   - Endpoints que criam pedidos, baixam estoque, geram títulos financeiros ou emitem notas devem exigir o header `Idempotency-Key` (UUID v4 gerado pelo cliente).
   - Se o usuário der clique duplo ou a rede sofrer retry, o servidor deve retornar a resposta já processada da primeira execução sem duplicar registros.

---

## 2. Otimização de Banco de Dados e Alta Performance

1. **Proibição Absoluta de Queries N+1:**
   - É estritamente proibido executar queries dentro de loops (`for`, `map`, `forEach`).
   - Utilize `JOIN` explícito, `IN (...)` em lote ou *DataLoaders* para carregar relacionamentos em no máximo 1 ou 2 round-trips ao banco.
2. **Projeção Estrita (Zero `SELECT *`):**
   - Endpoints de listagem/grid devem selecionar apenas as colunas exibidas na tabela (`SELECT id, code, name, status, total_amount`). Nunca trafegue campos pesados (`TEXT`, `JSONB`, blobs, históricos longos) em listagens.
3. **Paginação Baseada em Cursor (Keyset Pagination):**
   - Para tabelas transacionais volumosas (movimentações de estoque, lançamentos contábeis, notas fiscais, logs), utilize paginação por cursor (`cursor` + `limit` máximo de 100 itens) em vez de `OFFSET` alto, evitando degradação linear do banco.
4. **Indexação Orientada a Multi-Tenant:**
   - Todo índice composto deve começar pela coluna de particionamento lógico (`tenant_id` ou `company_id`), seguido pelas colunas de filtro frequente e ordenação (ex: `INDEX idx_orders_tenant_status_date (tenant_id, status, created_at DESC)`).
5. **Processamento Assíncrono (Outbox Pattern e Filas):**
   - Nunca prenda a requisição HTTP do usuário aguardando tarefas lentas (geração de PDF/DANFE, envio de XML para SEFAZ, disparo de e-mails, fechamento contábil).
   - Persista o evento na tabela `outbox_events` dentro da mesma transação do banco, responda `202 Accepted` com um `jobId` e processe em background por workers desacoplados.

---

## 3. Segurança Corporativa (Zero Trust & LGPD)

1. **Isolamento Multi-Tenant Inviolável:**
   - O `tenant_id` / `company_id` deve ser extraído exclusivamente do token autenticado (JWT/Sessão) no servidor — **nunca** confie em `tenant_id` enviado no body ou query string pelo cliente.
   - Todas as queries de leitura, atualização e exclusão devem filtrar obrigatoriamente pelo `tenant_id` da sessão.
2. **Autorização Granular no Servidor (RBAC / ABAC):**
   - Ocultar um botão no frontend não é segurança. Toda rota deve validar permissões explícitas no middleware/guard (ex: `requirePermission('financeiro:titulos:aprovar')`) e validar propriedade do recurso (prevenção contra IDOR / BOLA).
3. **Contratos Estritos (Anti-Mass Assignment e Anti-Data Leak):**
   - Valide todo payload de entrada com schemas rígidos (ex: Zod, Joi, Class-Validator), rejeitando propriedades desconhecidas (`strict()` / `forbidNonWhitelisted`).
   - Nunca retorne entidades diretas do ORM na resposta HTTP. Mapeie explicitamente para DTOs de saída para nunca vazar hashes de senha, tokens internos, custos confidenciais ou metadados sensíveis.
4. **Rate Limiting e Proteção contra Abuso:**
   - Aplique *Rate Limiting* distribuído (ex: Redis Token Bucket) por usuário e por `tenant_id` para proteger o banco contra loops acidentais no frontend ou ataques de força bruta.
   - Limite o tamanho máximo do payload JSON (ex: `1mb` para rotas comuns, exceto upload dedicado).
5. **Auditoria Imutável e Higiene de Logs:**
   - Alterações em cadastros sensíveis (limites de crédito, contas bancárias, parâmetros fiscais, estornos) devem gravar registro imutável em `audit_logs` contendo: `actor_id`, `tenant_id`, `action`, `entity`, `entity_id`, `before_state`, `after_state`, `ip_address` e `timestamp`.
   - Nunca registre senhas, tokens, chaves de API, CPF/CNPJ completos ou dados bancários em logs de texto (`stdout`/arquivos).

---

## 4. Transações, Concorrência e Precisão

1. **Transações Curtas (Sem I/O Externo):**
   - Abra a transação de banco (`BEGIN`), execute as validações e escritas locais e faça `COMMIT` imediatamente. **Jamais** execute chamadas HTTP externas (gateways, SEFAZ, webhooks) enquanto uma transação de banco estiver aberta.
2. **Controle de Concorrência em Saldos:**
   - Operações que alteram saldo de estoque, limite de crédito ou saldo bancário devem usar bloqueio pessimista (`SELECT ... FOR UPDATE`) ou incremento atômico (`UPDATE stock SET balance = balance - :qty WHERE id = :id AND balance >= :qty`) para impedir saldo negativo por cliques simultâneos.
3. **Precisão Decimal:**
   - Todos os valores monetários, quantidades e alíquotas devem trafegar e ser armazenados como tipos decimais exatos (`DECIMAL(15,4)` ou inteiros em centavos), nunca `FLOAT` ou `DOUBLE`.