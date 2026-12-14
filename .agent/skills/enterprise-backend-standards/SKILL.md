---
name: enterprise-backend-standards
description: Convenções atuais do backend do ERP Modelagem em Express, TypeScript, TypeORM e PostgreSQL. Use como referência ao alterar endpoints, serviços ou acesso a dados.
---

# Backend do ERP Modelagem

O backend é um monólito em camadas dentro de `backend/src`. Use os serviços e limites existentes; não adote as regras genéricas de vendas, financeiro, `tenant_id`, módulos isolados ou Outbox como se fossem parte deste produto.

## Limites das camadas

- `routes/` declara os endpoints e middlewares; `controllers/` traduz HTTP, chama operações e monta respostas; `services/` concentra regras e coordenação transacional.
- `schemas/` valida entradas; `entities/` mapeia tabelas TypeORM. Evite duplicar a mesma regra em controller, service e schema.
- Use o `EntityManager` transacional recebido pelo fluxo para todas as leituras e gravações que participam da mesma operação. Não faça I/O externo dentro da transação.
- Mantenha códigos e formatos de erro existentes. Use o middleware centralizado e os tipos de erro dos serviços; não converta indisponibilidade em resposta de sucesso ou lista vazia.

## Planta, permissões e autenticação

- Derive o escopo operacional do usuário/contexto autenticado usando os middlewares e helpers de planta existentes. Confirme a planta do recurso e de relações conforme o domínio.
- Não use nem acrescente `tenant_id` ou `company_id`. `catalogo_pecas` é global; outras estruturas preservam o escopo por planta direto ou pelo pai previsto.
- Autorize ações no backend com RBAC e preserve as checagens existentes.
- O login DASS é um contrato corporativo obrigatório: não o substitua nem altere seu fluxo.

## Persistência e desempenho

- Mantenha PostgreSQL, TypeORM, o schema `erp_modelagem` e `synchronize: false`. Altere schema por migrations aprovadas, confrontando entities, SQL manual e histórico.
- Prefira projeções, joins, paginação e operações em lote quando justificadas pelo endpoint e pelos consumidores. Evite consultas repetidas em loops sem necessidade; não proíba loops/transações que não geram consultas.
- Preserve índices úteis, funções, triggers, partições e histórico. Avalie índices com filtros e volume reais.
- Use o cache, Redis, filas e Socket.IO existentes apenas quando o fluxo já os requer ou quando há benefício demonstrado. Idempotência é necessária nos fluxos que já definem esse contrato, não uma exigência universal para cada mutação.
- Preserve `emails`, `insights_qualidade`, checklists e o catálogo global.

Não introduza BFF, Outbox, filas, serviços distribuídos, abstrações de repositório ou novas dependências por padrão. Mudanças devem resolver um problema concreto no fluxo real.
