---
name: db-modeling
description: Orientações de persistência para o ERP de modelagem e produção com PostgreSQL e TypeORM. Consulte ao planejar mudanças de schema ou migrations.
---

# Persistência do ERP Modelagem

O estado real do banco é definido pelo conjunto de migrations em `backend/src/migrations` e pelas entities registradas em `backend/src/config/database.ts`. PostgreSQL usa o schema `erp_modelagem`; `synchronize` permanece desativado.

## Escopo por planta

- O contexto operacional é `planta_id`/`plantaId`, não `tenant_id` nem `company_id`.
- Cada estrutura deve seguir o modelo existente: algumas linhas têm planta direta; outras herdam o escopo por ordem, setor ou entidade pai. Não adicione `planta_id` a todos os filhos por regra genérica.
- Valide que relações entre ordem, modelo, peça, setor e configuração não cruzem plantas, usando a garantia já existente no banco e na aplicação.
- `catalogo_pecas` é intencionalmente global e não pode receber `planta_id` nem unicidade por planta.

## Regras para mudanças

1. Verifique migrations posteriores, entities, SQL explícito, constraints e consumidores antes de alterar um objeto.
2. Preserve tipos, nulabilidade, defaults e políticas de exclusão já contratados. Nomeie novas tabelas/colunas em `snake_case`; não renomeie objetos existentes por estética isolada.
3. Mantenha PKs, FKs, índices parciais/funcionais, partições, funções e triggers necessários. Planeje backfill e reversão conforme os dados afetados.
4. Use precisão decimal exata somente para valores que realmente representem quantidade ou valor fracionário; não acrescente campos financeiros que não pertencem ao domínio.
5. Defina constraints com evidência da regra de negócio. Não imponha soft-delete, append-only ou uma política universal de índices a estruturas sem essa necessidade.
6. Preserve `emails`, `insights_qualidade`, checklists, histórico e demais dados funcionais. `catalogo_pecas` permanece global.

Não introduza Outbox, CQRS, outro ORM ou convenções de `tenant_id`. Nenhuma migration deve ser executada sem autorização explícita.
