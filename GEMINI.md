# ERP Modelagem — Constituição Técnica e Roteamento

Sistema ERP modular multi-tenant. Todo desenvolvimento neste repositório prioriza integridade transacional, isolamento de domínios e eficiência máxima de rede/banco de dados.

## 1. Arquitetura e Fronteiras de Domínio
- **Padrão:** Monólito Modular organizado por domínios em `src/modules/<dominio>` (ex: `cadastros`, `vendas`, `compras`, `estoque`, `financeiro`, `fiscal`).
- **Isolamento Estrito:** Um módulo **nunca** importa repositórios, entidades internas ou tabelas de outro módulo diretamente. A comunicação entre módulos ocorre exclusivamente via **Interfaces Públicas de Serviço** ou **Eventos de Domínio (Outbox)**.

## 2. Invariantes Críticas (Zero Tolerância)
1. **Multi-Tenancy:** Toda operação de leitura ou escrita deve filtrar pelo `tenant_id` / `company_id` extraído da sessão autenticada no servidor.
2. **Precisão Numérica:** Valores monetários, quantidades e alíquotas usam tipos decimais exatos (`DECIMAL(15,4)` ou `DECIMAL(15,2)`). Nunca use `FLOAT` ou `DOUBLE`.
3. **Imutabilidade Contábil e de Estoque:** Movimentações de estoque e lançamentos financeiros **nunca** sofrem `UPDATE` ou `DELETE` físico; correções são feitas exclusivamente via lançamento de estorno.
4. **Economia de Requisições:** Nenhuma tela pode disparar múltiplas chamadas HTTP por clique ou por linha de tabela. Use endpoints de contexto (`/form-context`), operações em lote (`/batch`) e `Idempotency-Key`.
5. **Plano Único Ativo (Zero Poluição em `docs/plans/`):**
   - Ao iniciar um novo planejamento, remover qualquer plano concluído ou obsoleto em `docs/plans/` para que exista no máximo 1 plano ativo por vez.
   - Ao finalizar a implementação, os testes e a auditoria do `integrity-auditor`, excluir o arquivo `docs/plans/<plano-atual>.md` executado para que o repositório não acumule planos históricos.

## 3. Roteamento de Subagentes e Skills
- **Planejamento (`docs/plans/*.md`):** Delegue ao subagente `erp-architect` antes de iniciar qualquer feature que toque em migrations ou mais de um módulo. Mantenha no máximo 1 plano ativo em `docs/plans/` (limpando planos obsoletos ao iniciar e excluindo o plano atual após concluir implementação, testes e auditoria do `integrity-auditor`).
- **Implementação:** Delegue tarefas isoladas ao subagente `module-builder`.
- **Revisão Pré-Commit:** Delegue a auditoria do `git diff` ao subagente `integrity-auditor`.
- **Skills Obrigatórias (`.agents/skills/`):**
  - Consulte `db-modeling` ao criar/alterar tabelas, índices ou migrations.
  - Consulte `enterprise-backend-standards` ao criar endpoints, serviços, queries ou integrações.
  - Consulte `enterprise-frontend-standards` ao construir telas, formulários, grids ou hooks de consumo de API.