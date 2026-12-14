# ERP Modelagem — guia do projeto

ERP de modelagem e produção de calçados da Dass. Use este arquivo como contexto do repositório; ele descreve a implementação atual e não substitui as regras de negócio ou a tarefa autorizada.

## Arquitetura existente

O sistema é um monólito organizado em camadas, sem diretório `src/modules/<dominio>` e sem comunicação obrigatória por Outbox. Não introduza microserviços, CQRS, Outbox ou outra estrutura sem necessidade demonstrada e autorização.

- **Backend:** Node.js e TypeScript; Express, TypeORM e PostgreSQL. Rotas e middlewares ficam em `backend/src/routes` e `middlewares`; controllers traduzem HTTP; services concentram operações e regras; entities descrevem persistência; schemas validam entradas. Banco no schema `erp_modelagem`, com `synchronize: false` e migrations versionadas.
- **Frontend:** Vue 3, TypeScript e Vite. Views ficam em `frontend/src/views`, componentes em `components`, lógica reutilizável em `composables`, chamadas e estado de API em `api`, serviços de interface em `services` e tipos compartilhados em `types`.
- **Integrações já existentes:** autenticação corporativa DASS, PostgreSQL, Redis, Socket.IO, BullMQ e Puppeteer. Reutilize os limites e clientes existentes; não substitua integrações por abstrações novas sem evidência.

## Invariantes do domínio

- Não altere o método de login corporativo DASS.
- O escopo de dados é por planta (`planta_id`/`plantaId`) e deve seguir o contexto autorizado no servidor. Em entidades filhas, use o relacionamento de escopo já definido quando não houver coluna direta.
- `catalogo_pecas` é global e não recebe `planta_id`.
- Preserve as estruturas e os fluxos de `emails`, `insights_qualidade` e checklists.
- Não trate permissões de frontend como substituto da autorização do backend.

## Orientações de implementação

- Siga o fluxo existente entre rota, controller, service, schema e entity. Não mova regras por tamanho de arquivo; extraia apenas responsabilidades ou regras repetidas demonstráveis.
- Use os padrões de transação, concorrência, erros, cache e eventos presentes nos serviços próximos. Mantenha o escopo de planta em leituras e escritas.
- No frontend, use o cliente HTTP e os stores/composables existentes. Cache, cancelamento, carregamento e refresh por Socket.IO devem respeitar o fluxo da tela; não imponha TanStack Query, `/form-context` ou uma chamada única por tela como padrão universal.
- Preserve nomes, contratos HTTP e dados históricos. Antes de remover algo, verifique imports, rotas, registros dinâmicos, scripts, testes, SQL e consumidores externos plausíveis.
- Prefira mudanças localizadas e verificáveis. Não adicione camadas ou tecnologias sem um problema concreto que a implementação atual não resolva.

## Instruções e skills

Os perfis opcionais de agentes estão em `.agent/agents/`; as skills mantidas com o projeto estão em `.agent/skills/`. Consulte apenas a skill pertinente ao trabalho. `.agents/skills/` e `skills-lock.json` pertencem ao conjunto de skills externas instalado para ferramentas de desenvolvimento; exemplos genéricos dessas skills não definem a arquitetura deste ERP.
