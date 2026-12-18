# Armazenamento local e sincronização

O navegador e o desktop trabalham sobre uma cópia local em SQLite e sincronizam com o servidor por uma fila de operações. Este documento descreve como isso funciona hoje. O caminho de um comando pelo código está em [Motor de produto](07-product-engine.md), e o contrato HTTP da sincronização em [Endpoints](02-backend-endpoints.md#312-sincronização-desktop-e-navegador).

## Onde os dados ficam

| Cliente | Banco | Proteção | Código |
| --- | --- | --- | --- |
| Navegador | SQLite WASM (`@sqlite.org/sqlite-wasm`) em `/feito.sqlite3` no OPFS, aberto por um `DedicatedWorker` | A do perfil do navegador. A criptografia de envelope continua só no PostgreSQL. | [browser/sqlite](../apps/web/src/browser/sqlite), [workspace.ts](../packages/ui/src/client/workspace.ts), [client.ts](../apps/web/src/browser/client.ts) |
| Desktop | SQLCipher em `feito-workspace.sqlite3` | Chave derivada com HKDF da chave guardada no cofre do sistema. Dados de produto e sessões ficam na mesma base. | [relational.rs](../apps/desktop/src-tauri/src/workspace/relational.rs), [workspace.rs](../apps/desktop/src-tauri/src/workspace.rs), [desktop.ts](../apps/desktop/src/data/desktop.ts), [native.ts](../apps/desktop/src/data/native.ts) |

Os dois usam o mesmo esquema e as mesmas consultas, em [packages/core/sqlite](../packages/core/sqlite):

- `migrations/NNN-*.sql` são aplicadas em ordem e controladas por `PRAGMA user_version`. O navegador recebe a lista pelo build ([build-sqlite.mjs](../apps/web/scripts/build-sqlite.mjs)). O desktop inclui cada arquivo com `include_str!` em `MIGRATIONS`, no `relational.rs`, e por isso **toda migração nova precisa ser acrescentada também nessa lista**.
- `queries/*.sql` são consultas parametrizadas sem views nem gatilhos. As escritas usam `load-scope.sql` (carrega só o escopo do comando), `apply-changes.sql` (grava o changeset), `apply-snapshot.sql` e `copy-touched.sql` (reconciliação). As leituras de tela usam `task-context.sql`, `project-context.sql`, `read-summary.sql`, `read-task-view.sql`, `read-history.sql` e `read-search.sql`. `read-layer.sql` lê o espaço inteiro e fica restrito a backup, exportação e importação.
- As colunas de tarefa são listadas explicitamente em várias consultas. Um campo novo de tarefa precisa entrar em todas elas (veja o [checklist](07-product-engine.md#acrescentar-um-campo-à-tarefa)).

O esquema exige SQLite 3.38 ou posterior. Cada espaço guarda duas camadas, `confirmed` (o que o servidor já confirmou) e `working` (o que a interface mostra), além de `pending_operations`, cursor, preferências e geração.

## Espaços

- **Navegador.** A tela Entrar oferece **Usar neste navegador, sem conta**. Esse espaço não tem sincronização, anexos, compartilhamento nem cópia no servidor. O aviso aparece uma vez. Cada conta conectada tem a sua própria réplica, identificada pelo ID da conta na origem HTTPS. Abrir o espaço sem conta interrompe a sincronização da conta e preserva a fila dela.
- **Desktop.** Há um espaço local e um espaço por servidor vinculado. Só o espaço aberto sincroniza. As filas dos outros ficam guardadas e podem ser vistas na página de cada servidor.
- A seleção e cada gravação conferem uma geração dentro da transação de escrita. A seleção também tem um identificador aleatório, que muda ao trocar de espaço, entrar ou sair. Uma resposta ou gravação iniciada sob outra seleção é descartada. A interface só confirma uma ação depois do commit no SQLite.

## Escrita e fila

1. A interface chama o cliente compartilhado (`packages/ui/src/client/api.ts`). Em cada plataforma, `configureApi({ fetch })` troca o transporte para o executor local, que roda as mesmas regras do servidor (`@feito/core/product`).
2. O comando declara o `MutationScope`. O adaptador carrega só esses registros, executa a regra, calcula o changeset mínimo e grava na mesma transação as linhas alteradas da camada `working`, a operação pendente, os registros tocados (`touched`) e o avanço da geração.
3. `canSync` ([replica.ts](../packages/core/src/product/replica.ts)) decide quais rotas entram na fila. Leituras e rotas que dependem do servidor (anexos, compartilhamento, importação na conta, senha) não entram.

### Junção de alterações na fila

Ao entrar na fila, uma alteração se junta à anterior que ainda não foi enviada, na mesma transação que grava o produto. A regra fica em [merge-operations.ts](../packages/core/src/product/merge-operations.ts) e vale para os dois apps:

| Na fila | Entra | Resultado |
| --- | --- | --- |
| Edição | Edição da mesma entidade | Uma edição com os campos das duas. No mesmo campo, vale o último valor. |
| Criação | Edição do que foi criado | Uma criação com os valores finais. |
| Criação | Exclusão do que foi criado | As duas saem da fila. |

- Só os campos listados em `editableFields` se juntam. Posição, conclusão, reabertura, recorrência, cópia, arquivamento e comentários seguem separados. Uma criação com recorrência não absorve edição de data ou horário. Duas mudanças de data seguidas da mesma tarefa ficam separadas, para o servidor contar os adiamentos. Uma operação intermediária que cite a mesma entidade também impede a junção. Criação e exclusão de projeto ou seção só se cancelam quando a criação não reordenou vizinhos. Os anexos têm fila própria.
- A operação resultante mantém o ID, a posição na fila e os IDs gerados da primeira. A edição usa a hora da última mudança, para não perder para uma edição feita em outro aparelho entre as duas. A criação conserva a hora da primeira. Uma edição juntada não avança de novo a `revision` local.
- Antes de cada envio, o app marca a operação como `sent`. Uma operação enviada nunca muda, mesmo que a resposta se perca, porque o servidor compara o conteúdo inteiro de cada ID.

## Sincronização

- Os dois clientes usam o motor de [replica.ts](../packages/core/src/product/replica.ts): `executeQueued` aplica e enfileira, `claimOperation` separa o próximo envio, `synchronizeReplica` envia as operações uma a uma para `/api/v1/desktop-sync`, até 50 por rodada, e `reconcileReplica` aplica o retorno. As operações confirmadas só saem da fila quando o snapshot que as contém foi gravado.
- Cada operação preserva o ID, a hora de autoria (`authoredAt`) e os IDs gerados. O servidor é idempotente por ID de operação. Na conclusão de recorrente, também por ocorrência.
- A reconciliação aplica o snapshot ou delta linha a linha na camada `confirmed`, restaura na `working` só os registros afetados e reaplica, por escopo e na mesma transação, as operações ainda pendentes.
- O servidor guarda relógios por campo de tarefa (`desktop_task_clocks`, em [desktop-sync.ts](../apps/web/src/server/db/desktop-sync.ts)): título, descrição, prioridade, agenda, posição, etiquetas, conclusão e exclusão. A edição mais recente por campo vence, e uma edição atrasada não recria um item excluído.
- `/api/v1/product-events` avisa que há revisão nova. Sem esse canal, o app volta a verificar ao recuperar foco, ao reconectar e periodicamente.
- No navegador, as abas recebem só uma notificação de mudança (BroadcastChannel, com o evento `storage` como alternativa) e releem os dados. Com Web Locks, só uma aba envia a fila por vez.

### Tela da fila

O indicador de sincronização abre **Alterações pendentes**, que também fica em **Menu da conta → Conta** no navegador e na página de cada servidor em **Menu da conta → Espaços de trabalho** no desktop. A lista mostra, na ordem de envio, o tipo de mudança, o nome do registro, a hora e o estado (pendente, enviando ou com erro), sem descrições nem textos de comentários. Uma operação recusada mostra o motivo, permite tentar de novo e descartar com confirmação. A lista usa a mesma publicação de estado em cada entrada, junção, confirmação, falha ou descarte.

### Sessão e saída

- A sessão expirada conserva a cópia e a fila. O servidor confere a identidade da fila em cada envio, e a sessão de outra conta abre a própria cópia.
- **Sair** apaga o registro da conta deste navegador: preferências, cópias e fila. Com operações pendentes, a interface pede confirmação. A troca de seleção e a remoção acontecem na mesma transação, e as abas limpam leituras, editores e requisições. Saindo offline, o navegador guarda só um marcador aleatório para revogar a sessão quando a conexão voltar.
- Os rascunhos de título e descrição de [task-drafts.ts](../packages/ui/src/client/task-drafts.ts) ficam no mesmo SQLite, por conta, até salvar, cancelar ou sair. Nunca vão para o servidor.

## Navegador offline

- O build gera uma entrada genérica e um service worker com a lista versionada dos recursos, inclusive telas ainda não visitadas, catálogos de idioma, formulários de importação e exportação e a biblioteca Markdown. A primeira abertura precisa de conexão. Depois disso, o app abre rotas e links diretos sem renderização nem sessão remota. APIs, projetos públicos e autenticação passam pela rede.
- O worker SQLite exige `crossOriginIsolated`: as respostas servem COOP `same-origin` e COEP `require-corp`, inclusive as que vêm do service worker.
- Uma atualização prepara o novo conjunto em segundo plano e espera a pessoa pedir. **Atualizar** pede para fechar as outras abas do Feito e recarrega. A versão aceita só avança: uma cópia SQLite migrada pela versão nova não abre na anterior. Como uma página pode ficar aberta por muito tempo numa versão antiga, as APIs e as mensagens do service worker precisam aceitar páginas da versão anterior.
- O Feito pede armazenamento persistente quando o navegador oferece. Limpar os dados do site apaga a cópia e a fila. O espaço sem conta deve ser protegido com backup.
- O backup JSON e a exportação de projetos leem a cópia aberta, com as alterações pendentes. O espaço sem conta restaura backup e importa CSV do Todoist sem conexão. Na conta, importações passam pelo servidor e exigem a fila em dia.

## Recuperação e limites conhecidos

- Banco cheio (`SQLITE_FULL`) preserva tarefa e fila. O SQLite web usa `secure_delete = ON`. No desktop, quando a chave some ou não decifra a base, os arquivos vão para `recovery/<timestamp>/` em vez de serem apagados; o [código de recuperação](01-architecture-and-stack.md#chave-de-recuperação-do-desktop) reabre os dados.
- A resposta perdida na sincronização é resolvida pela idempotência do servidor. Não existe recibo local para repetir uma ação cuja operação já foi aceita e saiu da fila.
- Ainda faltam validar Safari instalado, iOS, Android e o build integrado no Firefox, além da quota real de OPFS em cada navegador.

## Testes e provas

| O que | Onde |
| --- | --- |
| Executor local, fila, junção, reconciliação e escopo estrito | [local-executor.test.ts](../apps/web/tests/unit/local-executor.test.ts), [replica.test.ts](../apps/web/tests/unit/replica.test.ts), [merge-operations.test.ts](../apps/web/tests/unit/merge-operations.test.ts), [scoped-mutations.test.ts](../apps/web/tests/unit/scoped-mutations.test.ts), [sqlite-workspace.test.ts](../apps/web/tests/unit/sqlite-workspace.test.ts), [browser-workspace.test.ts](../apps/web/tests/unit/browser-workspace.test.ts) |
| Desktop: reabertura, resposta perdida, ordem e backup | [desktop.test.ts](../apps/desktop/src/data/desktop.test.ts), [local.test.ts](../apps/desktop/src/data/local.test.ts), testes Rust do `src-tauri` |
| Fluxos no Chromium em HTTPS | `sqlite-product.spec.ts`, `offline-browser.spec.ts`, `browser-session.spec.ts`, `optimistic-tasks.spec.ts` e `sync-queue.spec.ts`, em [tests/e2e](../apps/web/tests/e2e) |
| Prova de viabilidade e medições com dados sintéticos | `node apps/web/tests/sqlite-proof/run.mjs chromium 10000 opfs` (ou `opfs-sahpool`, `firefox`, `webkit`); `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --features sqlite-proof` |
