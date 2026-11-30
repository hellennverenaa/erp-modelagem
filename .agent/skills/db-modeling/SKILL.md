---
name: db-modeling
description: Padrão de modelagem de banco de dados relacional para ERP multi-tenant. Define tipos numéricos exatos, colunas de auditoria, bloqueio otimista, imutabilidade contábil e migrations seguras. Use obrigatoriamente ao criar ou modificar schemas, entidades e migrations.
---

# Padrão Corporativo de Modelagem de Banco de Dados (ERP)

Toda estrutura relacional deste projeto deve garantir integridade referencial estrita, rastreabilidade auditável e alta performance sob concorrência.

---

## 1. Colunas Obrigatórias e Multi-Tenancy

1. **Particionamento Lógico (`tenant_id`):**
   - Toda tabela de negócio deve possuir `tenant_id` (`UUID` ou `BIGINT` `NOT NULL`) com chave estrangeira para a tabela de organizações/empresas.
2. **Rastreabilidade Temporal:**
   - Toda tabela deve conter `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`) e `updated_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`).
3. **Estratégia de Exclusão (Soft-Delete vs. Imutabilidade):**
   - **Cadastros Mestres** (clientes, produtos, fornecedores, planos de contas): utilizam `deleted_at` (`TIMESTAMPTZ NULL`) e flag `is_active` (`BOOLEAN NOT NULL DEFAULT TRUE`). Nunca execute `DELETE` físico em registros que já possuem histórico transacional.
   - **Tabelas Transacionais / Razão** (movimentações de estoque, lançamentos financeiros, eventos fiscais): são **estritamente imutáveis (append-only)**. Não possuem `deleted_at` para exclusão; qualquer correção exige um novo registro de estorno referenciando `reversed_entry_id`.
4. **Controle de Concorrência Otimista:**
   - Entidades sujeitas a edição simultânea (pedidos, saldos de estoque, títulos financeiros) devem incluir a coluna `version` (`INTEGER NOT NULL DEFAULT 1`), incrementada a cada atualização para detectar conflitos de escrita.

---

## 2. Tipos de Dados e Nomenclatura

1. **Nomenclatura Padrão:**
   - Tabelas e colunas sempre em `snake_case` (tabelas no plural, colunas no singular).
   - Chaves estrangeiras nomeadas explicitamente: `fk_<tabela_origem>_<tabela_destino>` (ex: `fk_sales_orders_customers`).
   - Constraints únicas nomeadas: `uq_<tabela>_<colunas>` (ex: `uq_products_tenant_sku`).
2. **Precisão Numérica Estrita:**
   - Valores unitários, quantidades de estoque e alíquotas fiscais: `DECIMAL(15, 4) NOT NULL DEFAULT 0`.
   - Valores totais monetários e saldos financeiros: `DECIMAL(15, 2) NOT NULL DEFAULT 0`.
   - **Proibido:** Uso de `FLOAT`, `REAL` ou `DOUBLE PRECISION` em qualquer coluna de negócio.

---

## 3. Índices e Migrations Seguras

1. **Regra do Prefixo `tenant_id` em Índices:**
   - Todo índice composto deve iniciar com `tenant_id` (ex: `CREATE INDEX idx_invoices_tenant_issue_date ON invoices (tenant_id, issue_date DESC)`).
   - Toda coluna de chave estrangeira (`*_id`) deve possuir um índice correspondente para evitar *table locks* em exclusões/atualizações na tabela pai.
2. **Migrations Zero-Downtime:**
   - Nunca adicione uma coluna `NOT NULL` sem valor `DEFAULT` em uma tabela já populada.
   - Nunca renomeie ou remova colunas em uso diretamente em uma única migration; utilize o ciclo seguro: adicionar nova coluna -> migrar dados -> atualizar código -> remover coluna antiga.