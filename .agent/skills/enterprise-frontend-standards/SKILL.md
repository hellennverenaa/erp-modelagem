---
name: enterprise-frontend-standards
description: Padrão corporativo para frontend de ERP focado em economia de requisições HTTP, cache inteligente, debounce de buscas, operações em lote e prevenção de cliques duplos. Use obrigatoriamente ao criar telas, formulários, tabelas editáveis ou camadas de consumo de API.
---

# Padrão Corporativo de Frontend e Eficiência de Rede

O frontend deste ERP deve tratar a rede como um recurso escasso. O usuário nunca pode sentir travamentos por excesso de chamadas HTTP, nem gerar requisições redundantes ao navegar ou digitar.

---

## 1. Carregamento de Tela e Cache (Zero Waterfall)

1. **Uma Chamada por Tela (`form-context`):**
   - Ao abrir um formulário complexo (ex: Pedido de Venda, Nota Fiscal, Lançamento Financeiro), **não** dispare múltiplos `useEffect` ou hooks paralelos para buscar clientes, tabelas de preço, condições de pagamento e parâmetros fiscais separadamente.
   - Consuma o endpoint agregado de contexto (`/form-context`) em uma única requisição.
2. **Cache Agressivo de Dados Mestres:**
   - Utilize gerenciamento de estado de servidor (ex: TanStack Query / SWR) configurando `staleTime` elevado (mínimo de 5 a 15 minutos) para tabelas auxiliares de baixa alteração (CFOP, NCM, estados, planos de contas, formas de pagamento).
   - **Proibido:** Chamar `invalidateQueries()` global sem filtro após uma mutação. Invalide apenas a chave exata da entidade afetada ou atualize o cache diretamente com o retorno da API.

---

## 2. Buscas, Autocompletes e Filtros

1. **Debounce e Limite Mínimo Obrigatórios:**
   - Campos de busca textual (pesquisa de produtos, clientes, fornecedores) **nunca** devem disparar requisições a cada tecla digitada (`onChange` direto).
   - Aplique **debounce de 400ms** e exija no mínimo **3 caracteres** antes de consultar a API (exceto quando o usuário pressionar `Enter` ou buscar por código exato).
2. **Cancelamento de Requisições em Voo (`AbortController`):**
   - Toda busca assíncrona deve repassar o `signal` do `AbortController` para cancelar imediatamente requisições anteriores ainda pendentes caso o usuário altere o filtro, evitando condições de corrida na interface.

---

## 3. Mutações, Grids Editáveis e Proteção contra Clique Duplo

1. **Bloqueio Imediato e `Idempotency-Key`:**
   - Todo botão de ação crítica (Salvar Pedido, Faturar, Aprovar Título, Baixar Estoque) deve entrar em estado `disabled` / `loading` no primeiro clique (`onClick` síncrono) antes mesmo da resposta da rede.
   - Gere um UUID v4 (`Idempotency-Key`) por intenção de envio e reenvie o mesmo UUID caso o usuário tente reprocessar após falha de conexão.
2. **Edição em Grade (Batching Local):**
   - Em tabelas de itens de pedido, rateios ou lançamentos em lote, **nunca** dispare requisições `PATCH` ou `POST` a cada célula editada ou linha adicionada.
   - Mantenha as alterações no estado local do formulário (*dirty state*) e envie o payload consolidado em **uma única chamada `/batch`** quando o usuário confirmar a operação.
3. **Paginação Virtual ou por Cursor:**
   - Listagens com centenas de registros devem usar paginação sob demanda (cursor) ou virtualização de lista, nunca carregando milhares de registros de uma só vez ao abrir a tela.