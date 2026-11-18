# Plano Arquitetural de Particionamento de Tabelas Volumosas (PostgreSQL)

> **Documento de Engenharia de Banco de Dados — ERP Dass de Modelagem de Calçados**  
> **Status:** Implementado (AuditLog) & Especificado (Rastreamentos)  
> **Data de Homologação:** 2026-11-18  
> **Banco de Dados:** PostgreSQL 16+ / Schema `erp_modelagem`

---

## 1. Contexto & Diagnóstico de Escala Industrial

No chão de fábrica da Dass, o ERP opera em regime contínuo com múltiplas plantas produtivas (Itabuna, Santo Antônio de Jesus, Vitória da Conquista, etc.).

A cada turno de produção:
- Cada ordem de teste passa por até 12 setores produtivos (Corte, Silk, Borda, Costura, Montagem, Laboratório, etc.).
- Bipagens de entrada, saída, transferências parciais e finais (TASK-048) geram centenas de milhares de linhas em `rastreamentos`.
- Alterações de SLA, remanejamento de peças de corte, inspeções e transições de estado geram eventos append-only contínuos em `audit_log`.

### O Problema do Monólito Não-Particionado
Sem particionamento:
1. **Degradação de Índices B-Tree:** Índices globais em tabelas com mais de 5 milhões de linhas ultrapassam a memória RAM (`shared_buffers`), gerando I/O excessivo de disco.
2. **Vacuum Bloat:** O `autovacuum` precisa varrer tabelas gigantescas para limpar dead tuples, disputando I/O com os operadores de bipagem.
3. **Expurgo Ineficiente:** Deletar registros antigos com `DELETE FROM audit_log WHERE created_at < ...` gera locks pesados e fragmentação profunda de páginas.

---

## 2. Particionamento Declarativo do `audit_log` (Implementado)

A tabela `audit_log` é estritamente **append-only** e não possui foreign keys apontando para ela. Isso a torna a candidata ideal para **Particionamento Declarativo por Intervalo (RANGE)**.

### 2.1 Modelo Físico Adotado

```sql
CREATE TABLE "erp_modelagem"."audit_log" (
  "id" uuid NOT NULL,
  "usuario_id" uuid,
  "planta_id" uuid,
  "acao" character varying(150) NOT NULL,
  "entidade_tipo" character varying(100) NOT NULL,
  "entidade_id" uuid NOT NULL,
  "dados_anteriores" jsonb,
  "dados_novos" jsonb,
  "ip_address" character varying(45),
  "created_at" timestamp without time zone NOT NULL DEFAULT now(),
  CONSTRAINT "pk_audit_log_partitioned" PRIMARY KEY ("id", "created_at"),
  CONSTRAINT "fk_audit_log_usuario" FOREIGN KEY ("usuario_id") REFERENCES "erp_modelagem"."usuarios"("id") ON DELETE SET NULL
) PARTITION BY RANGE ("created_at");
```

### 2.2 Estrutura de Partições

| Partição | Intervalo de Datas | Finalidade |
|---|---|---|
| `audit_log_y2025` | `[2025-01-01, 2026-01-01)` | Histórico inicial e migração legada |
| `audit_log_y2026` | `[2026-01-01, 2027-01-01)` | **Ano corrente ativo** (maior volume operacional) |
| `audit_log_y2027` | `[2027-01-01, 2028-01-01)` | Provisionamento antecipado |
| `audit_log_default` | *Qualquer valor fora do range* | Partição de contingência à prova de falhas (Fail-Safe) |

### 2.3 Partition Pruning em Consultas
Quando o usuário consulta o histórico de auditoria informando período:
```sql
SELECT * FROM erp_modelagem.audit_log 
WHERE created_at >= '2026-11-01' AND created_at < '2026-12-01';
```
O PostgreSQL executa **Partition Pruning**: apenas a partição `audit_log_y2026` é escaneada, ignorando 100% dos dados dos anos anteriores e posteriores.

### 2.4 Automação Preventiva via Procedure PL/pgSQL
Foi criada a função `erp_modelagem.garantir_particao_audit_log(ano INT)` e o serviço [PartitionMaintenanceService](file:///home/hellen/Documentos/ambiente_dass/erp-modelagem/backend/src/services/partition-maintenance.service.ts), permitindo criar partições anuais de forma transparente sem parada do sistema.

---

## 3. Estratégia Arquitetural para `rastreamentos`

### 3.1 Diagnóstico Técnico das Relações
Diferente do `audit_log`, a tabela `rastreamentos` possui **3 chaves estrangeiras ativas** originárias de tabelas operacionais satélites:
- `etapas_corte(rastreamento_id) REFERENCES rastreamentos(id)`
- `etapas_apoio(rastreamento_id) REFERENCES rastreamentos(id)`
- `ocorrencias_producao(rastreamento_id) REFERENCES rastreamentos(id)`

> [!IMPORTANT]
> No PostgreSQL, uma chave estrangeira que referencia uma tabela particionada **exige que as colunas da chave primária referenciada incluam a chave de partição (`created_at`)**.

### 3.2 Matriz de Decisão Arquitetural para Rastreamentos

| Abordagem | Vantagens | Desvantagens / Trade-offs | Recomendação |
|---|---|---|---|
| **Opção A: Desacoplamento Lógico de FKs** | Permite particionamento RANGE imediato de `rastreamentos`; elimina gargalo de escrita no PostgreSQL. | A integridade entre `etapas_corte` e `rastreamento` passa a ser garantida pela camada de aplicação/TypeORM. | **Recomendada para alta volumetria industrial (> 10M rows).** |
| **Opção B: Composição de Chave com `created_at`** | Mantém restrição física estrita no banco via `FOREIGN KEY (rastreamento_id, rastreamento_created_at)`. | Exige adicionar a coluna `rastreamento_created_at` nas 3 tabelas filhas e migrar os dados existentes. | Alternativa caso compliance exija integridade relacional física 100% no banco. |
| **Opção C: Arquitetura Hot / Cold (Staging & Archival)** | **Sem alteração em nenhuma FK existente.** A tabela `rastreamentos` atua como *Hot Table* (apenas ordens ativas e últimos 180 dias). Ordens arquivadas são transferidas para `rastreamentos_historico`. | Requer uma rotina noturna em lote para mover registros de ordens finalizadas. | **Melhor relação custo-benefício imediato para o ERP.** |

### 3.3 Roteiro de Implementação Recomendado para a Opção C (Hot / Cold)
1. Manter `rastreamentos` como tabela operacional leve (< 1 milhão de registros simultâneos).
2. Criar tabela particionada por ano `rastreamentos_historico` com o mesmo schema.
3. Job periódico semanal:
   ```sql
   WITH movidos AS (
     DELETE FROM erp_modelagem.rastreamentos r
     USING erp_modelagem.ordens_teste ot
     WHERE r.ordem_teste_id = ot.id 
       AND ot.status IN ('APROVADO', 'REPROVADO', 'LIBERADO_PRODUCAO')
       AND ot.data_fim_real < NOW() - INTERVAL '180 days'
     RETURNING r.*
   )
   INSERT INTO erp_modelagem.rastreamentos_historico SELECT * FROM movidos;
   ```
4. Criar View unificada `vw_rastreamentos_completo` com `UNION ALL` caso auditorias antigas necessitem de consulta consolidada.

---

## 4. Retenção e Expurgos com Zero-Lock

Com o particionamento, o descarte de dados com mais de 5 anos (política de retenção LGPD/industrial) é realizado em microssegundos:

```sql
-- 1. Desconecta a partição antiga sem nenhum bloqueio de leitura nas ordens ativas
ALTER TABLE erp_modelagem.audit_log DETACH PARTITION erp_modelagem.audit_log_y2020;

-- 2. Exporta para cold storage (S3/GCS em Parquet) e remove a tabela isolada
DROP TABLE erp_modelagem.audit_log_y2020;
```
Zero impacto no tempo de resposta das bipagens da fábrica.
