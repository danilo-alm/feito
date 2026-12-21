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

O app consulta o GitHub em busca de uma release mais nova logo depois de abrir e, depois, a cada hora. Quando existe uma, o botão **Nova versão disponível** aparece no canto da janela, e **Ajustes → Geral → Atualizações** também mostra a versão, com **Verificar atualização** para consultar na hora. **Atualizar e reiniciar** baixa o pacote do seu tipo de instalação, com o progresso na tela, confere a assinatura, instala e reabre o Feito. Com **Continuar usando**, o download segue em segundo plano e o botão do canto vira **Reiniciar para atualizar** quando estiver pronto. O que já foi salvo neste computador, inclusive a fila de sincronização, é mantido. No Linux, instalações por `.deb` e `.rpm` pedem a senha de administrador.

Em um espaço de servidor, atualize primeiro a instalação do Feito: o app só instala a atualização quando o servidor já conhece o protocolo de sincronização da versão nova. Os números de versão do app e do servidor não precisam ser iguais. O espaço local não depende de servidor.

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

O GitHub Actions roda os checks do desktop em pull requests, pushes para `main`, pushes de tags de versão e execuções manuais. O empacotamento roda em pushes de tags `desktop-vX.Y.Z` e em execuções manuais. Para testar o empacotamento, abra **Actions → Desktop CI and Release → Run workflow**. Os instaladores ficam disponíveis como artefatos da execução. Para publicar ou corrigir os assets de uma release existente, execute o workflow em uma branch cujo `tauri.conf.json` corresponda à versão da release e informe a tag em `release_tag`.

| Plataforma | Arquitetura | Pacotes |
| --- | --- | --- |
| Linux | x64 e ARM64 | `.deb`, `.rpm` e AppImage |
| Windows | x64 | `.msi` e `-setup.exe` |
| Windows | ARM64 | `-setup.exe` |
| macOS | Intel e Apple Silicon | `.dmg` e o pacote de atualização `.app.tar.gz` |

O workflow renomeia os arquivos de Windows, macOS e AppImage para `Feito-<versão>-<sistema>-<arquitetura>`, com `x64` ou `arm64` no Windows e no macOS e `x86_64` ou `aarch64` no Linux. Por exemplo: `Feito-1.0.0-windows-x64-setup.exe`, `Feito-1.0.0-macos-arm64.dmg` e `Feito-1.0.0-linux-x86_64.AppImage`. Os pacotes `.deb` e `.rpm` mantêm o formato nativo do Tauri em minúsculas, como `feito_1.0.0_amd64.deb` e `feito-1.0.0-1.x86_64.rpm`. Publicar de novo em uma release existente não remove os assets enviados com outros nomes.

Cada pacote, exceto o `.dmg`, também gera um arquivo `.sig`, assinado com a chave do atualizador. O job de publicação transforma essas assinaturas no `latest.json`, anexa o arquivo à release e o copia para a release fixa `desktop-updater`, cujo `latest.json` é lido pelo app. O endereço fixo é necessário porque o `/releases/latest` pode apontar para uma release cujos instaladores ainda estão sendo gerados. A chave pública fica em `plugins.updater.pubkey`, em `src-tauri/tauri.conf.json`. A chave privada é o secret `TAURI_SIGNING_PRIVATE_KEY` do repositório, com a senha, se houver, em `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Guarde uma cópia da chave privada fora do repositório: sem ela, os apps instalados não aceitam novas atualizações, e trocar a chave exige reinstalar o app manualmente. Builds locais com `pnpm tauri build` não geram pacotes de atualização nem precisam da chave.

Para lançar, execute **Actions → Release → Run workflow** com `desktop` e mescle o pull request que ele abre. Isso cria a tag `desktop-vX.Y.Z`, que corresponde ao campo `version` de `src-tauri/tauri.conf.json`. O servidor tem versão e release próprias.

O push da tag publica a release no GitHub depois que os seis alvos geram os 11 instaladores, os dois pacotes de atualização do macOS e o `latest.json`. Uma execução manual com `release_tag` também publica ou atualiza os assets de uma release existente. Os pacotes macOS são assinados com um certificado autoassinado fixo, sem notarização da Apple. A identidade fixa permite que o macOS lembre o "Permitir sempre" do item do chaveiro do Feito entre atualizações. Gere o certificado uma vez com `scripts/macos-signing-cert.sh` e guarde o resultado nos secrets `MACOS_CERTIFICATE` e `MACOS_CERTIFICATE_PASSWORD` do repositório. Sem os secrets, o workflow volta para a assinatura ad hoc, e o macOS pede acesso ao chaveiro de novo a cada atualização. Na primeira atualização que troca a identidade de assinatura, o macOS pergunta mais uma vez. Os instaladores Windows não têm assinatura de distribuição.
