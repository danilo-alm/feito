# Prova do SQLite offline no Feito

O SQLite é o armazenamento padrão do Feito. No navegador, o worker usa OPFS. No desktop, o Tauri usa SQLCipher. Na primeira abertura, cada cliente copia a fonte legada para uma base separada, com espaço local, seleção, cursores e fila. A cópia ocorre dentro do cliente. Uma conta sem réplica local baixa o estado da API pelo protocolo normal.

## Decisão provisória

- **Navegador.** Continuar a avaliação de `opfs` com SQLite WASM 3.54.1 de `@sqlite.org/sqlite-wasm@3.54.1-build1`. Cada aba abre a sua conexão com journal `delete`, `synchronous = FULL` e tentativas limitadas para `SQLITE_BUSY`. O build de teste serve COOP `same-origin` e COEP `require-corp`. O service worker conserva esses cabeçalhos e mantém a URL solicitada por módulos que usam parâmetros de configuração.
- **Alternativa.** Chromium e WebKit também passaram com `opfs-sahpool` sem COOP/COEP. O protótipo usa um Web Lock exclusivo, um DedicatedWorker na aba dona e BroadcastChannel com IDs. A aba sobrevivente adquire a trava e reenvia com o mesmo ID quando perde a resposta. A versão fixada implementa `preserveOnInitFailure: true`. A prova mantém `clearOnInit: false` e cria arquivos distintos para as duas VFS.
- **Desktop.** Continuar a avaliação de SQLCipher 4.6.1 com SQLite 3.46.1. A prova nativa usa journal `delete`, temporários em memória e chaves sintéticas. Verificou conteúdo cifrado no arquivo e no journal, reabertura e rejeição de chave incorreta e de corrupção. O teste de IPC usa o runtime de teste do Tauri para leitura indexada de projeto, contexto de tarefa e edição de título.

## Implementação

- [Migrações compartilhadas](../packages/core/sqlite/migrations/) e [consultas parametrizadas](../packages/core/sqlite/queries/) usadas pelo worker e pelo Rust. O esquema exige SQLite 3.38 ou posterior. As migrações rodam em transação, com chaves estrangeiras ativas.
- [Adaptador web](../apps/web/src/browser/sqlite/) e [adaptador Tauri](../apps/desktop/src-tauri/src/workspace/relational.rs). As mutações passam pelo executor compartilhado. SQLite grava entidades, metadados, operações pendentes e confirmação da revisão na mesma transação. A reconciliação reaproveita o protocolo existente e conserva o ID e a sequência das operações que permanecem na fila.
- O detalhe de tarefa e a página de projeto usam consultas por escopo. A edição isolada de título envia o comando e a operação pendente por worker ou IPC, com tamanho independente da quantidade de tarefas. As demais mutações usam a camada normal do executor e comparam as linhas ao persistir. A persistência grava as linhas alteradas, ainda com reconstrução mais ampla em memória nesses fluxos.
- A migração do IndexedDB materializa as camadas no OPFS. O SQLCipher autentica o blob de origem antes da cópia, deriva uma chave específica com HKDF a partir da raiz do cofre e cifra também as sessões migradas. A cópia é de uso único, preserva o arquivo original e reabre pelo caminho normal do aplicativo. [Testes web](../apps/web/tests/e2e/sqlite-product.spec.ts) · [Testes nativos](../apps/desktop/src-tauri/src/workspace/relational.rs)
- O build usa os mesmos caminhos estáticos do Next, com worker, proxy, esquema e WASM cobertos pela integridade do service worker. A imagem Docker inclui esses arquivos no build padrão. [Empacotamento web](../apps/web/scripts/build-sqlite.mjs) · [Dockerfile](../Dockerfile)

## Medições

Medições pontuais em macOS 27.2 arm64, Node 24.22.3, pnpm 10.34.9 e Rust 1.100.0. A prova pequena distribui as tarefas em 100 projetos. Mede leitura por índice e edição com inserção na fila, com duas abas enviando edições no navegador. A abertura fria inicia uma conexão nova e lê o projeto. No navegador, os tempos do worker incluem a espera interna por contenção.

| Motor e VFS | Tarefas | Edição com commit (ms) | Reabrir e consultar projeto (ms) | Projeto quente (ms) | SQLite (bytes) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 157, OPFS | 10.000 | 9,22 / 331,45 | 26,89 | 1,11 | 360.448 |
| Chromium 157, OPFS | 100.000 | 7,75 / 335,45 | 32,28 | 2,46 | 3.678.208 |
| Chromium 157, SAHPool | 10.000 | 2,20 / 2,20 | 21,30 | 0,50 | 360.448 |
| Chromium 157, SAHPool | 100.000 | 3,00 / 2,10 | 23,90 | 1,70 | 3.678.208 |
| WebKit 27.2, OPFS | 10.000 | 5,26 / 326,48 | 27,58 | 1,26 | 360.448 |
| WebKit 27.2, SAHPool | 10.000 | 1,00 / 1,00 | 20,00 | 1,00 | 360.448 |
| Firefox 159, OPFS em contêiner Debian arm64 | 10.000 | 66,74 / 571,40 | 64,42 | 15,38 | 360.448 |
| SQLCipher macOS arm64 | 10.000 | 0,43 | 0,43 | 0,07 | 352.256 |
| SQLCipher macOS arm64 | 100.000 | 0,41 | 2,81 | 2,55 | 3.801.088 |

O adaptador IndexedDB anterior foi medido na mesma origem e com as mesmas distribuições de tarefas e projetos. A edição inclui a leitura do registro, a alteração da tarefa e a confirmação da transação. O registro tem uma camada confirmada e outra de trabalho, com DTOs mais completos do que as tabelas da prova pequena. Os bytes abaixo medem o JSON serializado, enquanto o tamanho em disco do IndexedDB depende da implementação do navegador.

| Tarefas | Editar e confirmar (ms) | Reabrir e consultar projeto (ms) | Projeto quente (ms) | Registro serializado (bytes) |
| --- | ---: | ---: | ---: | ---: |
| 10.000 | 11,00–11,41 | 5,50–6,20 | 5,79–5,80 | 5.598.419 |
| 100.000 | 87,60–96,44 | 49,81–53,00 | 50,30–52,99 | 56.160.423 |

O build com o adaptador de produto acrescentou 2.283.841 bytes de recursos SQLite ao pacote offline, sem compressão. O WASM e os dois módulos JS da distribuição ocupam 1.568.418 bytes. `EXPLAIN QUERY PLAN` mostra `proof_tasks_by_project` na prova pequena. No esquema relacional, detalhe, projeto e filhos usam a chave primária, `tasks_by_project` e `tasks_by_parent`, respectivamente. Os bytes de SQLite vêm da contagem de páginas no navegador ou do tamanho do arquivo no desktop. Continuam pendentes as medições de telas completas, heap, I/O físico do journal e a comparação com o documento legado cifrado.

## Gravação por escopo

Linha de base anterior à adoção de gravações por escopo. Cada adaptador começa com 10.000 ou 100.000 tarefas em 100 projetos, incluindo a Entrada. Dez por cento são raízes com dois níveis de subtarefas e dois por cento são recorrentes. Cada cenário tem 50 comandos. A criação acrescenta 50 tarefas à Entrada. As exclusões usam raízes ainda ativas de projetos fora dos grupos que os movimentos renumeraram. No modo local, os comandos usam o mesmo espaço ao longo dos cenários. No navegador e no desktop, cada cenário com fila começa com uma réplica nova, camadas confirmada e de trabalho iguais e fila vazia. As 50 amostras aceitas acumulam até 50 operações nesse espaço. A carga inicial e a limpeza entre cenários ficam fora da medição. No PostgreSQL, a coluna local representa mutações diretas da API e a variante com fila reaplica as operações pelo serviço de sincronização.

- **Navegador.** O tempo é medido dentro do DedicatedWorker no `createSqliteProduct`. Os bytes do worker são o tamanho do JSON UTF-8 dos envelopes de cada solicitação e resposta enviados por `postMessage`. A medição do JSON SQLite soma os documentos do perfil lidos e gravados pelo worker. As linhas são a diferença em `total_changes()`, incluindo efeitos de gatilhos, cascatas, fila e geração.
- **Desktop.** O runtime de teste do Tauri invoca os comandos nativos de armazenamento com SQLCipher e Rust em modo release. O tempo cobre a chamada nativa até a resposta. Os bytes de IPC somam o corpo JSON de entrada e a resposta JSON. A edição de título usa `write_workspace_title` e as demais operações usam `write_workspace`.
- **Servidor.** O tempo cobre a execução de `mutateProduct`. O contador restrito a testes registra as decifrações pelo `ProductReader`. A carga inicial usa as funções de persistência cifrada e a role de aplicação no PostgreSQL 18.7 descartável.

Máquina macOS 27.2.1 arm64 com 10 núcleos e 16 GiB de RAM, Node 24.22.3, pnpm 10.34.9, Rust 1.100.0 e Chromium headless 159.0.8154.6 com SQLite WASM 3.54.1. Os três adaptadores foram medidos em paralelo no mesmo host. No navegador, o primeiro cenário local de 10.000 tarefas foi medido em OPFS. A partir da execução OPFS com fila de 10.000 tarefas, OPFS e SAHPool rodaram em paralelo. Em cada VFS, no SQLCipher e no PostgreSQL, o volume menor veio primeiro e, dentro de cada volume, o modo local veio antes da conta com fila. Cada par indica p50 / p95, pela 25ª e pela 48ª amostra em ordem crescente.

Por decisão do mantenedor, as execuções restantes foram encerradas. As células sem medição ficaram sem 50 amostras registradas. PostgreSQL concluiu os 32 blocos. OPFS e SAHPool registraram 19 blocos cada, e SQLCipher registrou 20. Em 100.000 tarefas com fila no desktop, o JSON sintético das duas camadas já mede 69.487.891 bytes e ultrapassa o limite de 64 MiB de `write_workspace`. O benchmark prevê registrar as recusas separadamente, mas essa variante ficou sem execução.

### Navegador

Tempo, bytes dos envelopes do worker, bytes de JSON SQLite e linhas alteradas.

| Variante | Espaço | Comando | Antes | Depois |
| --- | --- | --- | --- | --- |
| OPFS | Local | Título | **10 mil** 24,60 / 32,16 ms · 2.197 / 2.197 B · 0 / 0 B · 2 / 2 linhas<br>**100 mil** 175,08 / 239,88 ms · 2.197 / 2.197 B · 0 / 0 B · 2 / 2 linhas | — |
| OPFS | Local | Descrição | **10 mil** 644,75 / 704,76 ms · 2.219 / 2.219 B · 6.983.437 / 6.983.713 B · 2 / 2 linhas<br>**100 mil** 6.003,94 / 6.918,06 ms · 2.219 / 2.219 B · 69.493.837 / 69.494.113 B · 2 / 2 linhas | — |
| OPFS | Local | Prioridade | **10 mil** 662,74 / 785,89 ms · 5.422 / 5.422 B · 6.983.745 / 6.983.745 B · 2 / 2 linhas<br>**100 mil** 4.689,92 / 6.531,45 ms · 33.502 / 33.502 B · 69.494.145 / 69.494.145 B · 2 / 2 linhas | — |
| OPFS | Local | Criar na Entrada | **10 mil** 697,99 / 748,69 ms · 5.887 / 6.784 B · 7.000.797 / 7.016.805 B · 2 / 2 linhas<br>**100 mil** sem medição | — |
| OPFS | Local | Concluir subárvore | **10 mil** 722,47 / 842,55 ms · 4.710 / 4.710 B · 7.021.191 / 7.023.675 B · 4 / 4 linhas<br>**100 mil** sem medição | — |
| OPFS | Local | Concluir recorrente | **10 mil** 715,08 / 855,04 ms · 2.547 / 2.557 B · 7.037.320 / 7.049.878 B · 3 / 3 linhas<br>**100 mil** sem medição | — |
| OPFS | Local | Mover subárvore | **10 mil** 1.071,09 / 1.310,73 ms · 103.946 / 107.441 B · 7.051.148 / 7.051.229 B · 83 / 83 linhas<br>**100 mil** sem medição | — |
| OPFS | Local | Excluir subárvore | **10 mil** 739,74 / 815,57 ms · 5.685 / 5.685 B · 6.996.181 / 7.045.677 B · 4 / 4 linhas<br>**100 mil** sem medição | — |
| OPFS | Com fila | Título | **10 mil** 38,01 / 67,40 ms · 2.325 / 2.325 B · 0 / 0 B · 4 / 4 linhas<br>**100 mil** sem medição | — |
| OPFS | Com fila | Descrição | **10 mil** 5.402,63 / 6.842,59 ms · 2.347 / 2.349 B · 13.976.791 / 13.986.957 B · 4 / 4 linhas<br>**100 mil** sem medição | — |
| OPFS | Com fila | Prioridade | **10 mil** 4.128,06 / 6.287,30 ms · 5.548 / 5.548 B · 13.976.007 / 13.985.437 B · 4 / 4 linhas<br>**100 mil** sem medição | — |
| OPFS | Com fila | Criar na Entrada | **10 mil** 4.162,25 / 4.887,79 ms · 6.013 / 6.910 B · 13.995.166 / 14.022.582 B · 4 / 4 linhas<br>**100 mil** sem medição | — |
| OPFS | Com fila | Concluir subárvore | **10 mil** 4.018,82 / 6.517,90 ms · 4.836 / 4.836 B · 13.981.397 / 13.995.887 B · 6 / 6 linhas<br>**100 mil** sem medição | — |
| OPFS | Com fila | Concluir recorrente | **10 mil** 4.135,89 / 6.414,28 ms · 2.673 / 2.680 B · 13.993.645 / 14.019.635 B · 5 / 5 linhas<br>**100 mil** sem medição | — |
| OPFS | Com fila | Mover subárvore | **10 mil** 4.492,22 / 6.730,93 ms · 104.072 / 107.174 B · 13.981.010 / 13.995.178 B · 85 / 85 linhas<br>**100 mil** sem medição | — |
| OPFS | Com fila | Excluir subárvore | **10 mil** 4.022,32 / 6.921,12 ms · 5.811 / 5.811 B · 13.921.286 / 13.961.580 B · 6 / 6 linhas<br>**100 mil** sem medição | — |
| SAHPool | Local | Título | **10 mil** 12,50 / 13,70 ms · 2.197 / 2.197 B · 0 / 0 B · 2 / 2 linhas<br>**100 mil** 94,60 / 131,40 ms · 2.197 / 2.197 B · 0 / 0 B · 2 / 2 linhas | — |
| SAHPool | Local | Descrição | **10 mil** 628,20 / 801,00 ms · 2.221 / 2.221 B · 6.983.437 / 6.983.713 B · 2 / 2 linhas<br>**100 mil** 6.090,80 / 7.159,00 ms · 2.221 / 2.221 B · 69.493.837 / 69.494.113 B · 2 / 2 linhas | — |
| SAHPool | Local | Prioridade | **10 mil** 523,40 / 559,70 ms · 5.422 / 5.422 B · 6.983.745 / 6.983.745 B · 2 / 2 linhas<br>**100 mil** 4.743,60 / 6.982,10 ms · 33.502 / 33.502 B · 69.494.145 / 69.494.145 B · 2 / 2 linhas | — |
| SAHPool | Local | Criar na Entrada | **10 mil** 720,10 / 782,00 ms · 5.887 / 6.784 B · 7.000.797 / 7.016.805 B · 2 / 2 linhas<br>**100 mil** sem medição | — |
| SAHPool | Local | Concluir subárvore | **10 mil** 771,60 / 783,50 ms · 4.710 / 4.710 B · 7.021.191 / 7.023.675 B · 4 / 4 linhas<br>**100 mil** sem medição | — |
| SAHPool | Local | Concluir recorrente | **10 mil** 778,10 / 797,30 ms · 2.547 / 2.557 B · 7.037.320 / 7.049.878 B · 3 / 3 linhas<br>**100 mil** sem medição | — |
| SAHPool | Local | Mover subárvore | **10 mil** 693,80 / 740,60 ms · 103.946 / 107.441 B · 7.051.148 / 7.051.229 B · 83 / 83 linhas<br>**100 mil** sem medição | — |
| SAHPool | Local | Excluir subárvore | **10 mil** 593,70 / 625,70 ms · 5.685 / 5.685 B · 6.996.181 / 7.045.677 B · 4 / 4 linhas<br>**100 mil** sem medição | — |
| SAHPool | Com fila | Título | **10 mil** 12,90 / 14,50 ms · 2.327 / 2.327 B · 0 / 0 B · 4 / 4 linhas<br>**100 mil** sem medição | — |
| SAHPool | Com fila | Descrição | **10 mil** 4.249,70 / 6.469,30 ms · 2.349 / 2.351 B · 13.976.791 / 13.986.957 B · 4 / 4 linhas<br>**100 mil** sem medição | — |
| SAHPool | Com fila | Prioridade | **10 mil** 4.148,40 / 5.259,20 ms · 5.550 / 5.550 B · 13.976.007 / 13.985.437 B · 4 / 4 linhas<br>**100 mil** sem medição | — |
| SAHPool | Com fila | Criar na Entrada | **10 mil** 4.033,40 / 6.482,70 ms · 6.015 / 6.912 B · 13.995.166 / 14.022.582 B · 4 / 4 linhas<br>**100 mil** sem medição | — |
| SAHPool | Com fila | Concluir subárvore | **10 mil** 4.175,10 / 6.269,40 ms · 4.838 / 4.838 B · 13.981.397 / 13.995.887 B · 6 / 6 linhas<br>**100 mil** sem medição | — |
| SAHPool | Com fila | Concluir recorrente | **10 mil** 4.131,70 / 6.152,60 ms · 2.675 / 2.682 B · 13.993.645 / 14.019.635 B · 5 / 5 linhas<br>**100 mil** sem medição | — |
| SAHPool | Com fila | Mover subárvore | **10 mil** 4.151,70 / 7.286,30 ms · 104.074 / 107.176 B · 13.981.010 / 13.995.178 B · 85 / 85 linhas<br>**100 mil** sem medição | — |
| SAHPool | Com fila | Excluir subárvore | **10 mil** 4.278,00 / 6.715,90 ms · 5.813 / 5.813 B · 13.921.286 / 13.961.580 B · 6 / 6 linhas<br>**100 mil** sem medição | — |

### Desktop

Tempo e bytes de IPC na entrada e na resposta, respectivamente.

| Variante | Espaço | Comando | Antes | Depois |
| --- | --- | --- | --- | --- |
| SQLCipher | Local | Título | **10 mil** 4,38 / 5,52 ms · 178 / 178 B de entrada · 2 / 2 B de resposta<br>**100 mil** 3,44 / 3,98 ms · 178 / 178 B de entrada · 2 / 2 B de resposta | — |
| SQLCipher | Local | Descrição | **10 mil** 458,97 / 602,70 ms · 3.488.993 / 3.489.131 B de entrada · 3.488.993 / 3.489.131 B de resposta<br>**100 mil** 4.140,38 / 4.405,20 ms · 34.744.193 / 34.744.331 B de entrada · 34.744.193 / 34.744.331 B de resposta | — |
| SQLCipher | Local | Prioridade | **10 mil** 458,69 / 496,29 ms · 3.489.144 / 3.489.144 B de entrada · 3.489.144 / 3.489.144 B de resposta<br>**100 mil** 4.503,03 / 5.563,44 ms · 34.744.344 / 34.744.344 B de entrada · 34.744.344 / 34.744.344 B de resposta | — |
| SQLCipher | Local | Criar na Entrada | **10 mil** 487,73 / 581,26 ms · 3.497.939 / 3.506.033 B de entrada · 3.497.939 / 3.506.033 B de resposta<br>**100 mil** 3.199,03 / 3.996,06 ms · 34.753.166 / 34.761.285 B de entrada · 34.753.166 / 34.761.285 B de resposta | — |
| SQLCipher | Local | Concluir subárvore | **10 mil** 481,81 / 532,77 ms · 3.508.381 / 3.509.893 B de entrada · 3.508.381 / 3.509.893 B de resposta<br>**100 mil** sem medição | — |
| SQLCipher | Local | Concluir recorrente | **10 mil** 494,25 / 643,20 ms · 3.516.947 / 3.523.317 B de entrada · 3.516.947 / 3.523.317 B de resposta<br>**100 mil** sem medição | — |
| SQLCipher | Local | Mover subárvore | **10 mil** 1.121,90 / 1.463,80 ms · 3.523.823 / 3.523.863 B de entrada · 3.523.823 / 3.523.863 B de resposta<br>**100 mil** sem medição | — |
| SQLCipher | Local | Excluir subárvore | **10 mil** 512,29 / 543,14 ms · 3.495.802 / 3.520.550 B de entrada · 3.495.802 / 3.520.550 B de resposta<br>**100 mil** sem medição | — |
| SQLCipher | Com fila | Título | **10 mil** 3,41 / 4,82 ms · 441 / 441 B de entrada · 2 / 2 B de resposta<br>**100 mil** sem medição | — |
| SQLCipher | Com fila | Descrição | **10 mil** 3.541,49 / 4.688,14 ms · 6.983.242 / 6.988.417 B de entrada · 6.983.242 / 6.988.417 B de resposta<br>**100 mil** sem medição | — |
| SQLCipher | Com fila | Prioridade | **10 mil** 2.958,94 / 4.593,91 ms · 6.982.842 / 6.987.649 B de entrada · 6.982.842 / 6.987.649 B de resposta<br>**100 mil** sem medição | — |
| SQLCipher | Com fila | Criar na Entrada | **10 mil** 3.074,96 / 3.716,14 ms · 6.992.715 / 7.006.605 B de entrada · 6.992.715 / 7.006.605 B de resposta<br>**100 mil** sem medição | — |
| SQLCipher | Com fila | Concluir subárvore | **10 mil** 2.801,60 / 4.645,19 ms · 6.985.883 / 6.993.490 B de entrada · 6.985.883 / 6.993.490 B de resposta<br>**100 mil** sem medição | — |
| SQLCipher | Com fila | Concluir recorrente | **10 mil** 2.855,45 / 4.531,22 ms · 6.991.939 / 7.005.118 B de entrada · 6.991.939 / 7.005.118 B de resposta<br>**100 mil** sem medição | — |
| SQLCipher | Com fila | Mover subárvore | **10 mil** 3.616,59 / 5.200,00 ms · 6.985.395 / 6.992.571 B de entrada · 6.985.395 / 6.992.571 B de resposta<br>**100 mil** sem medição | — |
| SQLCipher | Com fila | Excluir subárvore | **10 mil** 2.837,09 / 4.611,25 ms · 6.954.945 / 6.975.000 B de entrada · 6.954.945 / 6.975.000 B de resposta<br>**100 mil** sem medição | — |

### Servidor

Tempo e decifrações.

| Variante | Espaço | Comando | Antes | Depois |
| --- | --- | --- | --- | --- |
| PostgreSQL | Local | Título | **10 mil** 142,00 / 163,05 ms · 10.101 / 10.101 decifrações<br>**100 mil** 1.296,35 / 1.595,18 ms · 100.101 / 100.101 decifrações | — |
| PostgreSQL | Local | Descrição | **10 mil** 140,44 / 150,81 ms · 10.101 / 10.101 decifrações<br>**100 mil** 1.286,89 / 1.542,94 ms · 100.101 / 100.101 decifrações | — |
| PostgreSQL | Local | Prioridade | **10 mil** 144,43 / 162,16 ms · 10.101 / 10.101 decifrações<br>**100 mil** 1.305,01 / 1.684,35 ms · 100.101 / 100.101 decifrações | — |
| PostgreSQL | Local | Criar na Entrada | **10 mil** 145,66 / 156,04 ms · 10.125 / 10.148 decifrações<br>**100 mil** 1.239,76 / 1.379,29 ms · 100.125 / 100.148 decifrações | — |
| PostgreSQL | Local | Concluir subárvore | **10 mil** 141,66 / 152,13 ms · 10.151 / 10.151 decifrações<br>**100 mil** 1.349,64 / 1.598,94 ms · 100.151 / 100.151 decifrações | — |
| PostgreSQL | Local | Concluir recorrente | **10 mil** 147,31 / 157,44 ms · 10.151 / 10.151 decifrações<br>**100 mil** 1.296,87 / 1.448,52 ms · 100.151 / 100.151 decifrações | — |
| PostgreSQL | Local | Mover subárvore | **10 mil** 185,94 / 204,27 ms · 10.151 / 10.151 decifrações<br>**100 mil** 1.675,51 / 1.848,59 ms · 100.151 / 100.151 decifrações | — |
| PostgreSQL | Local | Excluir subárvore | **10 mil** 147,09 / 162,82 ms · 10.076 / 10.145 decifrações<br>**100 mil** 1.328,14 / 1.435,83 ms · 100.076 / 100.145 decifrações | — |
| PostgreSQL | Com fila | Título | **10 mil** 148,09 / 162,45 ms · 10.101 / 10.101 decifrações<br>**100 mil** 1.238,28 / 1.349,24 ms · 100.101 / 100.101 decifrações | — |
| PostgreSQL | Com fila | Descrição | **10 mil** 146,80 / 159,50 ms · 10.101 / 10.101 decifrações<br>**100 mil** 1.333,31 / 2.844,25 ms · 100.101 / 100.101 decifrações | — |
| PostgreSQL | Com fila | Prioridade | **10 mil** 146,49 / 153,45 ms · 10.101 / 10.101 decifrações<br>**100 mil** 1.316,33 / 1.588,65 ms · 100.101 / 100.101 decifrações | — |
| PostgreSQL | Com fila | Criar na Entrada | **10 mil** 147,46 / 165,42 ms · 10.125 / 10.148 decifrações<br>**100 mil** 1.330,22 / 1.556,21 ms · 100.125 / 100.148 decifrações | — |
| PostgreSQL | Com fila | Concluir subárvore | **10 mil** 148,94 / 161,37 ms · 10.151 / 10.151 decifrações<br>**100 mil** 1.326,18 / 1.446,40 ms · 100.151 / 100.151 decifrações | — |
| PostgreSQL | Com fila | Concluir recorrente | **10 mil** 144,98 / 158,05 ms · 10.151 / 10.151 decifrações<br>**100 mil** 1.417,73 / 1.983,02 ms · 100.151 / 100.151 decifrações | — |
| PostgreSQL | Com fila | Mover subárvore | **10 mil** 169,70 / 191,12 ms · 10.151 / 10.151 decifrações<br>**100 mil** 1.921,06 / 2.521,79 ms · 100.151 / 100.151 decifrações | — |
| PostgreSQL | Com fila | Excluir subárvore | **10 mil** 134,84 / 148,42 ms · 10.076 / 10.145 decifrações<br>**100 mil** 1.410,99 / 1.758,36 ms · 100.076 / 100.145 decifrações | — |

### Repetir a linha de base

Instale as dependências com Node 24 e pnpm 10 e instale o Chromium headless do Playwright.

```sh
pnpm install --frozen-lockfile
pnpm --filter @feito/web exec playwright install --only-shell chromium

for size in 10000 100000; do
  node apps/web/tests/sqlite-proof/run.mjs chromium "$size" opfs product
  node apps/web/tests/sqlite-proof/run.mjs chromium "$size" opfs-sahpool product
done

cargo test --release --locked --manifest-path apps/desktop/src-tauri/Cargo.toml \
  --features sqlite-proof measures_product_writes_over_native_ipc -- --ignored --nocapture
```

O argumento final opcional `local` ou `queued` limita a execução do navegador ao espaço escolhido. No teste Rust, `FEITO_BENCH_SIZE=10000` ou `FEITO_BENCH_SIZE=100000` limita o volume e `FEITO_BENCH_SPACE=local` ou `FEITO_BENCH_SPACE=queued` limita o modo.

Para o PostgreSQL e o Garage, crie um arquivo privado descartável. Use portas de loopback livres no arquivo e nas URLs correspondentes. O projeto Compose abaixo mantém os volumes de testes separados.

```sh
bench_dir=$(mktemp -d)
scripts/new-env.sh "$bench_dir/bench.env"
docker compose --env-file "$bench_dir/bench.env" -p feito-scoped-bench -f compose.yaml up -d --wait
set -a
. "$bench_dir/bench.env"
set +a
pnpm db:migrate
FEITO_BENCH=1 pnpm --filter @feito/web exec vitest run product-benchmark.test.ts --disableConsoleIntercept
docker compose --env-file "$bench_dir/bench.env" -p feito-scoped-bench -f compose.yaml down -v
rm -f "$bench_dir/bench.env"
rmdir "$bench_dir"
```

## Validação

| Ambiente | Resultado |
| --- | --- |
| Chromium 157.0.8103.79 | OPFS e SAHPool passaram na prova isolada. O build de produto com OPFS passou os 22 cenários dirigidos em HTTPS, incluindo migração, reabertura, logout, sincronização e projeções otimistas nos perfis desktop e celular do Playwright. |
| WebKit 27.2 no macOS | OPFS e SAHPool passaram na origem sintética. No build integrado com OPFS, um perfil persistente passou criação e reabertura após desligar a origem HTTPS. O perfil temporário padrão do Playwright encontrou falha de abertura. Safari instalado, iOS e Chromium no Android permanecem pendentes. |
| Firefox 159 | A prova isolada com OPFS passou no Debian arm64 com 10 mil tarefas. A execução no macOS encerrou antes de abrir a origem com `Could not find profile folder`. Falta validar o build integrado do Next.js no Firefox. |
| Rust macOS arm64 | Passaram compatibilidade do esquema, IPC de teste, chave incorreta, corrupção, rollback, conversão e reabertura com chaves sintéticas. |
| PostgreSQL 18 descartável | Migrações e 75 testes de integração passaram, incluindo o protocolo de sincronização existente. |
| Suítes unitárias e build | 279 testes web, 26 testes TypeScript desktop e 11 testes Rust padrão passaram. O Rust com `sqlite-proof` passou 16 testes, entre os casos existentes e os novos casos relacionais. Passaram o typecheck e os builds de integração. |

A execução final da suíte Playwright no build integrado teve 105 testes aprovados e 19 pulados. As asserções de nova tentativa passaram a aceitar o idioma exibido antes do download das preferências. O teste do indicador agora compara as duas cores no mesmo instante para acompanhar a aplicação do tema.

A imagem standalone serviu o WASM por Caddy em HTTPS e pelo endereço HTTP interno do túnel. COOP, COEP, MIME e SHA-256 foram verificados. A ponta pública da Cloudflare permanece pendente.

No macOS arm64, o pacote Tauri com identificador próprio abriu, criou uma base de 167.936 bytes com cabeçalho cifrado e foi reaberto no mesmo perfil. A automação da janela expirou antes de confirmar um ciclo completo de edição pela interface instalada. Linux, Windows e macOS Intel permanecem pendentes para a execução instalada. O host não executa binários macOS Intel e não possui o simulador iOS. As suítes da CI agora incluem o build OPFS integrado e os testes SQLCipher na matriz Rust. Os perfis desktop e celular do Playwright usam Chromium na mesma máquina.

## Repetir em dados sintéticos

1. Instale com `pnpm install --frozen-lockfile` e `pnpm --filter @feito/web exec playwright install --only-shell chromium`.
2. Execute `node apps/web/tests/sqlite-proof/run.mjs chromium 10000 opfs` ou `node apps/web/tests/sqlite-proof/run.mjs chromium 100000 opfs-sahpool`. O script inicia HTTPS em loopback e remove o perfil temporário ao terminar. Para usar Chrome instalado, informe o executável em `FEITO_SQLITE_BROWSER`. Para os demais motores do Playwright, instale o motor e passe `firefox` ou `webkit` como primeiro argumento.
3. Para usar o adaptador na interface, execute `pnpm build` e `pnpm test:e2e sqlite-product.spec.ts offline-browser.spec.ts browser-session.spec.ts optimistic-tasks.spec.ts`, com o ambiente HTTPS descartável da [preparação do Playwright](../apps/web/tests/e2e/README.md). A prova anterior continua disponível com `FEITO_SQLITE_PROOF=opfs`. A variável `FEITO_E2E_BROWSER` seleciona Firefox ou WebKit com um perfil desktop. Para validar WebKit num perfil persistente, instale o motor com Playwright e execute `node apps/web/tests/sqlite-proof/webkit-product.mjs` com o build e o ambiente de teste carregados.
4. Execute `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --features sqlite-proof`. Para instalar a variante isolada do macOS, use `pnpm --filter @feito/desktop exec tauri build --debug --bundles app --ci --no-sign --config '{"identifier":"app.feito.sqlite.qa","productName":"Feito SQLite QA"}'`. No Windows, o build padrão usa OpenSSL vendorizado.

## Transição e recuperação

Para atualizar, feche as outras abas e instâncias e abra novamente pelo mesmo navegador, perfil e endereço HTTPS. Para conferir a conversão, guarde uma cópia privada do perfil legado. A fonte com a fila e o cursor permite retomar o envio. A exportação portátil preserva os dados do produto.

Abra o destino em separado. Após fechar e reabrir, confira projeções, espaços vinculados, seleção e operações candidatas a reenvio. Se a sessão nativa estiver expirada, reautentique com o ID da conta já vinculado antes de liberar a fila. Em caso de erro de quota, chave, abertura ou integridade, preserve os dois arquivos. Retome pelo perfil legado se a migração ainda não recebeu gravações. Depois da primeira gravação no SQLite, o destino passa a ser a fonte atual e precisa ser recuperado ou exportado. Após validar e liberar apenas o novo destino para gravação, descarte o armazenamento legado por ação explícita. No web, apague o IndexedDB legado da origem. No desktop, remova o arquivo antigo e seus artefatos de journal do perfil identificado, preservando a chave exigida pelo destino.

A prova de banco cheio força `SQLITE_FULL` e verifica que tarefa e fila continuam intactas. `secure_delete = ON` trata as páginas afetadas pelo descarte no SQLite web. Journal de recuperação após interrupção e retenção física pelo navegador ou pela mídia ainda precisam de validação. Os cookies permanecem sob o controle do navegador.

Permanecem pendentes a validação em Safari instalado e em dispositivos iOS e Android, o build completo no Firefox, a medição da memória e I/O físico, a quota real de OPFS em cada navegador e a redução do escopo para as mutações gerais e leituras de agenda, busca, etiquetas e contagens. A resposta perdida durante a sincronização usa a idempotência do servidor e os IDs preservados na fila. Não há recibo local para repetir uma ação de interface cujo commit já foi aceito e removido da fila.
