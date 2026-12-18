# Feito para desktop

[English](README.md) | **Português (Brasil)**

O Feito desktop usa a mesma interface do site numa janela nativa. Ele funciona sem servidor, com as tarefas guardadas neste computador, ou sincroniza com uma [instalação web do Feito](../web/README.pt-br.md).

## Instalar

Baixe o instalador da sua plataforma na [página de releases](https://github.com/danilo-alm/feito/releases/latest):

| Sistema | Arquivo |
| --- | --- |
| macOS (Intel ou Apple Silicon) | `.dmg` da sua arquitetura |
| Windows x64 | `.msi` ou `-setup.exe` |
| Windows ARM64 | `-setup.exe` |
| Linux x64 ou ARM64 | `.deb`, `.rpm` ou AppImage |

Os instaladores ainda não têm assinatura de distribuição:

- **macOS**: na primeira abertura, o sistema bloqueia o app. Abra **Ajustes do Sistema → Privacidade e Segurança** e clique em **Abrir Mesmo Assim**. Se o macOS disser que o app está danificado, execute `xattr -dr com.apple.quarantine /Applications/Feito.app`.
- **Windows**: no aviso do SmartScreen, clique em **Mais informações → Executar assim mesmo**.
- **Linux**: o app guarda a chave de criptografia no Secret Service da sessão gráfica, como o GNOME Keyring ou o KWallet.

### Atualizações

O app consulta o GitHub em busca de uma release mais nova logo depois de abrir e, depois, a cada hora. Quando existe uma, o botão **Nova versão disponível** aparece no canto da janela, e **Ajustes → Geral → Atualizações** também mostra a versão, com **Verificar atualização** para consultar na hora. **Atualizar e reiniciar** baixa o pacote do seu tipo de instalação, confere a assinatura, instala e reabre o Feito. O que já foi salvo neste computador, inclusive a fila de sincronização, é mantido. No Linux, instalações por `.deb` e `.rpm` pedem a senha de administrador.

Em um espaço de servidor, atualize primeiro a instalação do Feito: o app só oferece a atualização quando o servidor já usa a mesma versão secundária ou uma mais nova. O espaço local não depende de servidor.

## Uso

A interface usa inicialmente o idioma do sistema quando ele está disponível no Feito, ou inglês. No primeiro acesso, você escolhe o idioma, o fuso e o formato de hora. Ao concluir a configuração em um espaço vazio, o Feito adiciona tarefas de exemplo e um projeto no idioma e no fuso escolhidos.

As descrições das tarefas aceitam Markdown, incluindo títulos, listas, links, código e tabelas. Clique na descrição formatada para editá-la. Ao sair do campo, a formatação reaparece. No detalhe, o campo é salvo ao perder o foco; ao criar uma tarefa ou editar em linha, confirme o formulário. O mesmo formato funciona no web e nos espaços locais sem conexão.

- Durante uma sessão de foco, incluindo as pausas, o contador do Pomodoro aparece na barra superior do macOS ou do GNOME. No macOS, o clique esquerdo pausa ou retoma e o direito abre a próxima fase já pausada. No GNOME, o contador é exibido pelo AppIndicator com o estilo do painel. Em **Ajustes → Geral**, ative **Sempre mostrar o Pomodoro na barra do sistema** para ver a duração do próximo foco entre sessões. O contador usa a última duração de foco definida neste dispositivo, ou 25 minutos por padrão. A escolha vale para este dispositivo.
- Abra o aplicativo para começar no espaço **Somente neste computador**. As tarefas ficam no SQLCipher, com uma chave derivada da chave guardada no cofre do sistema.
- Se os dados locais não puderem ser abertos, o app informa o motivo e oferece o que resolve. Com o cofre bloqueado, **Permitir acesso ao cofre** lê o cofre de novo. Com erro de disco, **Abrir meus dados** lê a pasta de novo. Dados de uma versão mais nova exigem atualizar o app.
- **Espaços de trabalho → Chave de recuperação**, no menu do seu nome, cria um código opcional de 28 caracteres, que abre tudo o que está guardado neste computador se o cofre do sistema perder a chave. O app mostra o código uma vez e não o guarda. Criar outro substitui o anterior. Quando a chave do cofre sumiu ou não abre os dados, o app pede o código, confere com os dados e devolve a chave ao cofre. O código também abre a pasta de dados copiada para outro computador. Ele não substitui o backup: não resolve uma pasta apagada nem um disco com defeito.
- Sem o código, **Abrir o Feito vazio** move os arquivos do banco, os anexos e o arquivo da chave de recuperação para `recovery/<data em milissegundos>`, dentro da pasta de dados do app, sem apagá-los, e cria um espaço local novo. Os servidores exigem nova entrada; as alterações que estavam na fila ficam só nos arquivos movidos. Para recuperar os dados antigos, feche o app e devolva esses arquivos à pasta de dados, no lugar dos novos. Depois, abra o app e digite o código, ou restaure antes o item original no cofre.
- Em **Espaços de trabalho**, escolha **Conectar a um servidor**, informe a origem HTTPS da instalação e entre com sua conta Feito. A instalação precisa incluir a rota de sincronização e ter as migrações aplicadas. O certificado deve ser confiável para o sistema; numa instalação em `localhost`, [importe a autoridade local](../web/README.pt-br.md#instalar). Senhas provisórias precisam ser trocadas no site.
- Os espaços têm dados independentes. O vínculo carrega os dados da conta. As tarefas já criadas no espaço local continuam acessíveis em **Espaços de trabalho**. Use **Conectar outro servidor** para adicionar endereços e **Abrir** para alternar entre os espaços. Cada endereço tem uma conta. Selecione um espaço para ver a página dele, com sincronização, conexão, anexos e remoção. O app sincroniza somente o espaço aberto e mantém as outras filas guardadas.
- **Excluir espaço local** remove suas tarefas, projetos, etiquetas, anexos e preferências locais após confirmação. Os espaços remotos e suas filas continuam disponíveis. Você pode criar um novo espaço local a qualquer momento. Ele começa com algumas tarefas e um projeto que mostram como usar o app.
- As alterações no espaço sincronizado são gravadas localmente antes de serem enviadas. O servidor avisa o app sobre mudanças por SSE. O app também consulta ao ganhar foco, ao detectar retorno da rede e a cada 30 segundos se o canal de avisos estiver indisponível ou a sincronização precisar de nova tentativa. **Agora**, na página do servidor, permite tentar de imediato. Encerrar a sessão preserva a fila e exige autenticação para voltar a enviá-la.
- Em **Espaços de trabalho**, abra a página de um servidor e desligue **Sincronizar** para continuar trabalhando localmente. A pausa permanece ao reabrir o app. Ao ligar de novo, o app envia as alterações da fila e recebe atualizações quando esse espaço está aberto.
- **Remover deste computador** apaga daqui as tarefas, a fila e as cópias de anexos de uma conta. No servidor, nada muda. Se algo ainda não foi enviado, o app diz o que se perderia e oferece enviar antes.
- Se duas edições concorrerem no mesmo campo de uma tarefa, vence a mais recente, com desempate estável. Exclusões prevalecem sobre edições atrasadas. Operações que deixaram de ser aplicáveis são informadas nos Ajustes. Uma rejeição que bloqueie a fila pode ser descartada após confirmação. Alterações estruturais de projetos, seções e etiquetas ainda seguem as revisões usadas pelo site.
- Em um projeto sincronizado, **Compartilhar** permite ativar ou desativar o link público da instalação vinculada, copiar o endereço e abri-lo no navegador. A ação precisa de uma conexão com o servidor. Em um espaço local, o botão indica que é preciso conectar-se a um servidor.
- **Espaços de trabalho → Dados deste espaço** importa arquivos do Todoist, exporta um backup e restaura um backup em um espaço novo, sem alterações, no lugar das tarefas iniciais. O menu de cada projeto também importa e exporta. As exportações usam a cópia do computador, funcionam sem conexão e ficam na pasta Downloads, sem substituir arquivos existentes. Em um espaço sincronizado, a importação passa pelo servidor e precisa de conexão, sincronização ativa e fila vazia.
- As tarefas aceitam arquivos, fotos e áudios gravados no app. No espaço local, arquivos de até 200 MB ficam cifrados na pasta `attachments` dos dados do app e são excluídos com a tarefa ou com o espaço. O backup do espaço local com anexos é um ZIP com `dados.json`, os arquivos em `anexos/` e um índice em `anexos.json`. Ele não é cifrado. Ao restaurá-lo em um espaço local novo, os arquivos voltam com as tarefas, e se um deles falhar, nada é restaurado. No site ou em um espaço sincronizado, restaure só o `dados.json` extraído, sem os anexos. Em um espaço sincronizado, os originais ficam no servidor, e o app guarda cópias cifradas dos que você abre ou adiciona, que abrem na hora e sem conexão. Arquivos adicionados sem conexão esperam neste computador e são enviados quando ela volta. **Espaços de trabalho** define o limite de disco de todas as cópias, com 2 GB por padrão. Quando ele enche, saem as que você não abre há mais tempo. O que falta enviar e os arquivos do espaço local nunca saem sozinhos. A página de cada conta permite limpar as cópias dela ou deixar de guardá-las. O sistema pede acesso ao microfone antes da primeira gravação. No Linux, o WebView não oferece gravação, e o app sugere enviar um arquivo.
- **Ajustes → MCP** permite que assistentes, como o Claude Code, o Claude Desktop e o Codex, consultem, criem, editem, movam, concluam e reabram tarefas, leiam e escrevam comentários, leiam anexos, vejam as concluídas, criem, editem e arquivem projetos, criem e editem seções, e criem e renomeiem etiquetas. Escolha de onde eles leem as tarefas. **Este computador** usa o espaço aberto, local ou sincronizado, e o Feito precisa estar em execução. Esse acesso começa desativado. **Servidor** usa a conta no servidor Feito conectado, mesmo com o Feito fechado, e precisa de um servidor que ofereça MCP. Nos dois casos, use **Conectar** no Claude Desktop, no Claude Code ou no Codex. O Feito acrescenta a própria entrada à configuração do assistente, e **Desconectar** a remove. A entrada é uma só, então conectar no outro modo a substitui. No modo servidor, o Feito também cria uma chave de acesso para aquele cliente, guarda a chave na configuração do assistente e a revoga ao desconectar. A mesma tela lista e revoga as chaves da conta e cria chaves para assistentes em outros computadores. No Claude Desktop, o arquivo anterior fica ao lado, como `claude_desktop_config.feito-backup.json`. O app e o terminal do Codex compartilham a configuração. Depois de conectar, reinicie o app do Codex ou abra uma nova sessão no terminal. Em outro computador, copie a configuração mostrada ao criar uma chave. Cada resposta informa o espaço usado. Não há ferramenta para excluir tarefas ou seções. O conteúdo consultado é enviado ao serviço de IA do assistente.
- **Foco**, na barra lateral, conduz sessões em ciclos de foco e pausa. Aperte F, use **Focar** na barra superior ou **Focar nesta tarefa** no menu de uma tarefa, e escolha tarefas, um projeto ou nenhum plano. Nada começa sozinho: no fim de cada fase o app toca um som, mostra uma notificação do sistema e espera o seu clique. O cronômetro é o mesmo em todos os aparelhos de uma conta sincronizada. O resumo da sessão lista as tarefas concluídas nela e guarda uma nota.
- Troca de senha e links de tarefas continuam disponíveis no website.

## Desenvolvimento

Use Node.js 24, pnpm 10 e Rust estável. Instale os pré-requisitos do Tauri da plataforma de destino. No Linux, o armazenamento de credenciais requer um serviço Secret Service disponível na sessão gráfica. [Pré-requisitos do Tauri](https://v2.tauri.app/start/prerequisites/)

Da raiz do monorepo:

```sh
pnpm install --frozen-lockfile
pnpm dev:desktop
```

O Feito Dev usa um perfil separado (`app.feito.desktop.dev`) e começa com um espaço novo. A chave de criptografia do SQLite dele fica em `workspace.key`, ao lado do banco, para que recargas e reinícios o abram sem consultar o cofre do sistema. Use dados e contas de teste nesse perfil. Os pacotes gerados usam o cofre do sistema.

Em `apps/desktop`, para compilar, use `pnpm tauri build`. Para validar sem gerar um instalador, use `pnpm tauri build --debug --no-bundle`. Os comandos `pnpm typecheck`, `pnpm test`, `cargo fmt --check --manifest-path src-tauri/Cargo.toml` e `cargo test --locked --manifest-path src-tauri/Cargo.toml` verificam as duas camadas.

Na raiz, rode `pnpm --filter @feito/web exec playwright test -c playwright.desktop.config.ts` para verificar a abertura do espaço local e os menus de contexto com Chromium e uma ponte Tauri simulada. Para conferir os arquivos de produção e o carregamento das telas sob demanda, primeiro rode `pnpm --filter @feito/desktop build` e execute a suíte com `FEITO_DESKTOP_PREVIEW=1`. A suíte cobre as barras de título de Linux, Windows e macOS, além de uma janela estreita em tema escuro, e falha se houver erros JavaScript não tratados. A ponte fica em `apps/web/tests/desktop/fixtures.ts`; ao mudar a API nativa, atualize também essa simulação. Traces de falhas ficam em `apps/web/test-results/desktop/`, separados dos testes web em `apps/web/test-results/web/`.

## CI e releases

O GitHub Actions roda os checks do desktop em pull requests, pushes para `main`, pushes de tags de versão e execuções manuais. O empacotamento roda em pushes de tags `vX.Y.Z` e em execuções manuais. Para testar o empacotamento, abra **Actions → Desktop CI and Release → Run workflow**. Os instaladores ficam disponíveis como artefatos da execução. Para publicar ou corrigir os assets de uma release existente, execute o workflow em uma branch cujo `tauri.conf.json` corresponda à versão da release e informe a tag em `release_tag`.

| Plataforma | Arquitetura | Pacotes |
| --- | --- | --- |
| Linux | x64 e ARM64 | `.deb`, `.rpm` e AppImage |
| Windows | x64 | `.msi` e `-setup.exe` |
| Windows | ARM64 | `-setup.exe` |
| macOS | Intel e Apple Silicon | `.dmg` e o pacote de atualização `.app.tar.gz` |

O workflow renomeia os arquivos de Windows, macOS e AppImage para `Feito-<versão>-<sistema>-<arquitetura>`, com `x64` ou `arm64` no Windows e no macOS e `x86_64` ou `aarch64` no Linux. Por exemplo: `Feito-1.0.0-windows-x64-setup.exe`, `Feito-1.0.0-macos-arm64.dmg` e `Feito-1.0.0-linux-x86_64.AppImage`. Os pacotes `.deb` e `.rpm` mantêm o formato nativo do Tauri em minúsculas, como `feito_1.0.0_amd64.deb` e `feito-1.0.0-1.x86_64.rpm`. Publicar de novo em uma release existente não remove os assets enviados com outros nomes.

Cada pacote, exceto o `.dmg`, também gera um arquivo `.sig`, assinado com a chave do atualizador. O job de publicação transforma essas assinaturas no `latest.json`, anexa o arquivo à release e o copia para a release fixa `updater`, cujo `latest.json` é lido pelo app. O endereço fixo é necessário porque o `/releases/latest` do GitHub ignora as prereleases `-beta`. A chave pública fica em `plugins.updater.pubkey`, em `src-tauri/tauri.conf.json`. A chave privada é o secret `TAURI_SIGNING_PRIVATE_KEY` do repositório, com a senha, se houver, em `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Guarde uma cópia da chave privada fora do repositório: sem ela, os apps instalados não aceitam novas atualizações, e trocar a chave exige reinstalar o app manualmente. Builds locais com `pnpm tauri build` não geram pacotes de atualização nem precisam da chave.

Envie uma tag `vX.Y.Z` que corresponda ao campo `version` de `src-tauri/tauri.conf.json`. A mesma tag publica as imagens Docker versionadas da web.

O push da tag publica a release no GitHub depois que os seis alvos geram os 11 instaladores, os dois pacotes de atualização do macOS e o `latest.json`. Uma execução manual com `release_tag` também publica ou atualiza os assets de uma release existente. Os pacotes macOS são assinados com um certificado autoassinado fixo, sem notarização da Apple. A identidade fixa permite que o macOS lembre o "Permitir sempre" do item do chaveiro do Feito entre atualizações. Gere o certificado uma vez com `scripts/macos-signing-cert.sh` e guarde o resultado nos secrets `MACOS_CERTIFICATE` e `MACOS_CERTIFICATE_PASSWORD` do repositório. Sem os secrets, o workflow volta para a assinatura ad hoc, e o macOS pede acesso ao chaveiro de novo a cada atualização. Na primeira atualização que troca a identidade de assinatura, o macOS pergunta mais uma vez. Os instaladores Windows não têm assinatura de distribuição.
