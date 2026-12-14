---
name: enterprise-frontend-standards
description: Convenções atuais do frontend ERP Modelagem em Vue 3, TypeScript, Axios e Socket.IO. Consulte ao alterar telas, componentes, composables ou chamadas de API.
---

# Frontend do ERP Modelagem

O frontend é Vue 3 com TypeScript e Vite. A organização real está em `frontend/src/views`, `components`, `composables`, `api`, `services`, `types` e `utils`.

## Organização e contratos

- Mantenha estado e ciclo de vida da tela na view/composable correspondente; componentes recebem dados e eventos com contratos explícitos.
- Reutilize os serviços Axios, auth/config stores e tipos existentes. Não introduza TanStack Query, SWR, React hooks ou novas camadas de cliente HTTP.
- Tipos devem refletir o payload real, inclusive valores nulos e opcionais. Separe DTOs de formulário quando os campos obrigatórios forem diferentes dos retornados pela API.
- Respeite as permissões e a planta ativa já propagadas pela aplicação. Não altere o fluxo de login corporativo.

## Rede, cache e atualizações

- Carregue sob demanda quando a tela já usa esse padrão; combine apenas requests independentes e necessárias. Não force um endpoint `/form-context` ou uma única requisição por tela.
- Para busca concorrente, use debounce/cancelamento quando o fluxo precisar impedir respostas antigas de sobrescrever as atuais.
- Reutilize o cache TTL, deduplicação in-flight e invalidação de `frontend/src/api/config.store.ts`. Considere respostas vazias válidas e não transforme falhas em dados vazios considerados carregados.
- Eventos Socket.IO devem usar inscrição/limpeza e refresh com debounce conforme os composables existentes. Não instale uma segunda conexão para uma tela quando o cliente compartilhado atender o fluxo.
- Não repita otimizações já concluídas nos blocos A/B/C sem evidência nova.

Evite abstrações globais, invalidação de todo o cache e requisições redundantes. Preserve o formato das APIs e o escopo da planta.
