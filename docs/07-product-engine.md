# Motor de produto: como um comando percorre o código

As regras de tarefas, projetos, seções, etiquetas, comentários e sessões de foco ficam em um só lugar, em [packages/core/src/product](../packages/core/src/product), e rodam em três armazenamentos: PostgreSQL no servidor, SQLite no navegador e SQLCipher no desktop. Este documento mostra como as peças se ligam e o que mudar ao acrescentar um campo ou um comando. A sincronização entre os armazenamentos está em [Armazenamento local e sincronização](06-local-first-and-sync.md).

## Visão geral

```mermaid
flowchart LR
  UI["Telas e componentes<br/>packages/ui"] --> M["Mutação otimista<br/>task-mutations.ts"]
  M --> API["Cliente HTTP<br/>client/api.ts"]
  API -->|"web com servidor"| R["Route Handler<br/>apps/web/src/app/api/v1"]
  API -->|"configureApi({ fetch })<br/>navegador e desktop"| L["Executor local<br/>local-executor.ts"]
  R --> S["Serviço do servidor<br/>apps/web/src/server/services"]
  S --> C["Regras compartilhadas<br/>core/product/*.ts"]
  L --> C
  C --> P1["ProductPort PostgreSQL<br/>server/db/product.ts"]
  C --> P2["ProductPort SQLite<br/>local-workspace.ts + LocalStore"]
  P2 --> Q["Fila: replica.ts"]
  Q -->|"/api/v1/desktop-sync"| S
```

1. **Interface.** Uma tela chama uma mutação de [task-mutations.ts](../packages/ui/src/client/task-mutations.ts). A mutação aplica a mudança otimista nas leituras em cache, com [task-projections.ts](../packages/ui/src/client/task-projections.ts), e chama o cliente em [api.ts](../packages/ui/src/client/api.ts). IDs temporários usam o prefixo `pending:`.
2. **Transporte.** Por padrão, `api.ts` faz `fetch` para `/api/v1`. O navegador ([browser/client.ts](../apps/web/src/browser/client.ts)), o desktop ([main.tsx](../apps/desktop/src/main.tsx)) e a demo da landing trocam esse `fetch` com `configureApi` por um que entrega a requisição ao executor local. A interface não sabe se está falando com o servidor ou com o SQLite.
3. **Rota.** No servidor, o Route Handler valida o corpo com o Zod de [validation/product.ts](../packages/core/src/validation/product.ts) e chama o serviço. No executor local, `handleRoute` em [local-executor.ts](../packages/core/src/product/local-executor.ts) faz o mesmo papel: separa `method` e caminho, valida com os mesmos esquemas e chama o mesmo serviço.
4. **Regra.** `createTasksService`, `createProjectsService`, `createLabelsService` e os demais recebem um `ProductPort` e não sabem onde os dados estão. A regra recebe um `draft` mutável do produto, o `original` e a `revision`, valida e altera o `draft`.
5. **Persistência.** O `ProductPort` carrega o escopo, executa a regra, calcula a diferença e grava. No servidor, isso acontece em uma transação `withTenant` com a linha do tenant bloqueada, payloads cifrados e avanço de `productRevision`. No cliente, o changeset vai para o SQLite junto com a operação da fila.
6. **Resposta.** Com o cabeçalho `X-Feito-Task-Changes: 1`, a resposta traz `{ result, changes }`. `changes` (`TaskChanges`) é a lista canônica de linhas e grupos alterados, que a interface aplica em vez de invalidar o cache inteiro ([task-mutation.ts](../apps/web/src/server/http/task-mutation.ts)).

## Peças principais

| Peça | Arquivo | Papel |
| --- | --- | --- |
| Tipos de domínio | [domain/product.ts](../packages/core/src/domain/product.ts) | `Product`, `Task`, `Project` e helpers de árvore e grupo. É o formato que as regras manipulam. |
| DTOs | [types.ts](../packages/core/src/types.ts), [product-dto.ts](../packages/core/src/product/product-dto.ts) | O que a API e a interface trocam (`TaskItem`, `TaskDetail`, `ProjectPage`). `product-dto.ts` converte domínio em DTO. |
| Validação | [validation/product.ts](../packages/core/src/validation/product.ts) | Esquemas Zod das entradas, usados pelo servidor e pelo executor local. |
| Regras | [tasks.ts](../packages/core/src/product/tasks.ts), [projects.ts](../packages/core/src/product/projects.ts), [labels.ts](../packages/core/src/product/labels.ts), [comments.ts](../packages/core/src/product/comments.ts), [focus.ts](../packages/core/src/product/focus.ts), [agenda.ts](../packages/core/src/product/agenda.ts), [product-rules.ts](../packages/core/src/product/product-rules.ts) | Casos de uso. Erros saem como `ApiError(status, código, mensagem)`. |
| Porta | [port.ts](../packages/core/src/product/port.ts) | `ProductPort`, `CommentPort`, `FocusPort`, `MutationScope` e os escopos de leitura. |
| Adaptador do servidor | [server/db/product.ts](../apps/web/src/server/db/product.ts), [product-scope.ts](../apps/web/src/server/db/product-scope.ts), [product-reads.ts](../apps/web/src/server/db/product-reads.ts), [task-views.ts](../apps/web/src/server/db/task-views.ts) | Lê e grava no PostgreSQL com RLS e envelope. Serviços em [server/services](../apps/web/src/server/services) só ligam as regras ao adaptador. |
| Adaptador local | [local-workspace.ts](../packages/core/src/product/local-workspace.ts), [local-executor.ts](../packages/core/src/product/local-executor.ts), [changeset.ts](../packages/core/src/product/changeset.ts) | Mesmo contrato sobre um `LocalStore`. O navegador implementa o `LocalStore` no worker SQLite, e o desktop por IPC com o Rust. |
| Fila | [replica.ts](../packages/core/src/product/replica.ts), [merge-operations.ts](../packages/core/src/product/merge-operations.ts) | Enfileira, junta, envia e reconcilia. |

### MutationScope

Cada comando declara os registros de que precisa antes de rodar, por exemplo `{ tasks: [{ family: id }], sectionsOf: [projectId] }`. Os seletores relativos (grupo de irmãos, descendentes, ancestrais) são resolvidos pelo armazenamento numa ida só. No cliente, o comando roda sobre um produto parcial montado só com esse escopo. Se a regra ler algo fora do escopo, o resultado fica errado sem dar erro.

O [teste diferencial](../apps/web/tests/unit/scoped-mutations.test.ts) roda cada comando em modo completo e em modo estrito, sobre um espaço com registros fora do escopo, e compara resposta, `taskChanges`, changeset e estado final. **Todo comando novo ou alterado precisa de um caso nesse teste.** `all: true` carrega tudo e fica reservado a comandos do documento inteiro, como importação.

### Revisões

- Cada registro tem `revision`. Formulários e ações enviam a revisão que viram, e `requireRevision` responde `409` com o estado atual quando ela está velha. Operações da fila não exigem revisão de tarefa (`requiresTaskRevision` é falso para `desktopOperation`), porque o servidor resolve por relógio de campo.
- `productRevision`, por tenant, avança em toda escrita que muda projeções. O cache de leitura do servidor e `/api/v1/product-events` dependem disso. Uma escrita que não avance `productRevision` deixa leituras velhas em cache.

## Protocolo de sincronização

O servidor, o desktop e o mobile são atualizados em momentos diferentes. O que diz se eles se entendem é o par `oldest` e `current` de [protocol.ts](../packages/core/src/domain/protocol.ts), não a versão de cada um.

- **Suba `current`** quando a sincronização ganhar algo que o outro lado pode não conhecer: um campo, um comando ou uma tabela em `/api/v1/desktop-sync`. Um servidor anterior sincroniza com aviso, e o desktop só oferece a atualização depois que o servidor chega ao protocolo novo.
- **Suba `oldest`** só ao retirar do código a leitura de um protocolo antigo. Quem ficou nele para de sincronizar até atualizar. As lojas demoram a aprovar e as pessoas demoram a atualizar, então confirme antes.
- Correções, mudanças de tela e rotas usadas só pelo site não mudam o protocolo.

## Acrescentar um campo à tarefa

Exemplo real: a duração (`durationMinutes`), no commit `581e198`. O PostgreSQL guarda os dados da tarefa num payload cifrado, então um campo de tarefa **não** precisa de migração Drizzle. O SQLite local guarda colunas, então precisa.

1. **Domínio e contrato.** Tipo em [domain/product.ts](../packages/core/src/domain/product.ts) e nos DTOs de [types.ts](../packages/core/src/types.ts). Valor em `taskItem` e `taskDetail` de [product-dto.ts](../packages/core/src/product/product-dto.ts). Entrada em `createTaskInput` e `editTaskInput` de [validation/product.ts](../packages/core/src/validation/product.ts), com as invariantes (por exemplo, duração só com horário).
2. **Regras.** Criação, edição, cópia e conclusão de recorrente em [tasks.ts](../packages/core/src/product/tasks.ts). Se o campo for de agenda, confira [recurrence.ts](../packages/core/src/domain/recurrence.ts) e [history.ts](../packages/core/src/domain/history.ts).
3. **SQLite.** Nova migração `packages/core/sqlite/migrations/NNN-nome.sql` com `ALTER TABLE ... ADD COLUMN` e `CHECK`. Acrescente o `include_str!` em `MIGRATIONS` de [relational.rs](../apps/desktop/src-tauri/src/workspace/relational.rs). Inclua a coluna em todas as consultas que listam colunas de tarefa: `apply-changes.sql`, `apply-snapshot.sql`, `copy-touched.sql`, `load-scope.sql`, `task.sql`, `task-context.sql`, `project-context.sql`, `project-tasks.sql`, `children.sql`, `comment-context.sql`, `read-task-view.sql`, `read-history.sql` e `read-layer.sql`. Use `git grep due_time packages/core/sqlite/queries` para achar todas.
4. **Sincronização.** Se o campo puder ser editado de forma independente, inclua-o em `editableFields` de [merge-operations.ts](../packages/core/src/product/merge-operations.ts) e no relógio de campo certo em `writeDesktopTaskClocks` ([desktop-sync.ts](../apps/web/src/server/db/desktop-sync.ts)). Campos de agenda usam o relógio `schedule`. Suba o [protocolo](#protocolo-de-sincronização).
5. **Portabilidade.** Documento, validação, exportação e remapeamento em [portability](../packages/core/src/portability) (`document.ts`, `validate.ts`, `export.ts`, `remap.ts`). Importação de outros apps em `source-import.ts`, quando houver correspondência. O backup lê só o formato atual.
6. **Projeto público.** Se o campo aparecer no compartilhamento, acrescente-o ao DTO público em [project-sharing.ts](../apps/web/src/server/services/project-sharing.ts) e a [public-project.tsx](../apps/web/src/components/public-project.tsx).
7. **MCP.** Ferramentas em [mcp/tools.ts](../packages/core/src/mcp/tools.ts). Depois, rode `pnpm --filter @feito/desktop test -u` para atualizar `apps/desktop/src/mcp/tools.json`, que entra no executável.
8. **Interface.** Mutação otimista em [task-mutations.ts](../packages/ui/src/client/task-mutations.ts), editor, detalhe, linha e telas que mostram o campo, e textos nos catálogos de [i18n](../packages/ui/src/i18n) (veja [Idiomas](01-architecture-and-stack.md#idiomas-da-interface)).
9. **Dados de exemplo e documentação.** [scripts/preview-data/backup.mjs](../scripts/preview-data/backup.mjs), com `node scripts/preview-data.mjs --date 2026-12-14` para gerar de novo os arquivos de [docs/preview-data](preview-data). Atualize [Endpoints](02-backend-endpoints.md).
10. **Testes.** Validação e regra em unidade, `scoped-mutations.test.ts`, `merge-operations.test.ts`, `portability.test.ts`, `sqlite-workspace.test.ts` e o teste de integração da rota correspondente.

Campos de projeto, seção ou etiqueta seguem o mesmo caminho, com as consultas e as tabelas correspondentes.

## Acrescentar um comando ou endpoint

1. Esquema Zod em [validation](../packages/core/src/validation) e tipos de resposta em [types.ts](../packages/core/src/types.ts).
2. Regra no serviço do core, com `MutationScope` mínimo, `ApiError` para recusas e `nextRevision` nos registros alterados.
3. Serviço do servidor em [server/services](../apps/web/src/server/services), exportando a função criada pelo serviço do core. Route Handler fino em [app/api/v1](../apps/web/src/app/api/v1), com `productIdRoute` ou os helpers de [server/http](../apps/web/src/server/http) e `taskMutation` quando a interface precisar de `TaskChanges`.
4. Mesma rota em `handleRoute` de [local-executor.ts](../packages/core/src/product/local-executor.ts).
5. Se a escrita deve funcionar offline, acrescente a rota a `canSync` em [replica.ts](../packages/core/src/product/replica.ts) e confira que `/api/v1/desktop-sync` aceita a operação. Se não deve, a interface precisa tratar a falta de conexão.
6. Método no cliente [api.ts](../packages/ui/src/client/api.ts) e mutação otimista na interface, revertendo só a ação que falhou.
7. Documente em [Endpoints](02-backend-endpoints.md) e cubra com testes de unidade, `scoped-mutations.test.ts`, integração (`pnpm test:integration`) e, para fluxos visíveis, Playwright.

## Armadilhas

- **Ler fora do escopo.** No cliente, o produto é parcial. Uma regra que procura um registro não declarado no `MutationScope` age como se ele não existisse.
- **Esquecer uma consulta SQLite.** O campo é gravado, mas some na leitura, no snapshot ou na reconciliação. O sintoma costuma aparecer só depois de recarregar ou sincronizar.
- **Esquecer `relational.rs`.** A migração roda no navegador e não no desktop.
- **Mudar uma operação já na fila.** Operações `sent` são imutáveis. O servidor compara o conteúdo inteiro por ID.
- **Hora do servidor em operações da fila.** Use a hora de autoria (`authoredAt`, ou `now` do contexto), não o relógio atual, para o que a operação registra.
- **Datas.** Datas de agenda são civis (`YYYY-MM-DD`), horários são locais e conclusões são instantes. Use `referenceDate` e o fuso da conta, nunca o relógio do processo.
