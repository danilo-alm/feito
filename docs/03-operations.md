# Operação e detalhes de desenvolvimento

O [guia de instalação web](../apps/web/README.md) mostra o caminho curto para rodar o Feito. Este documento reúne o resto: rodar sem Docker, detalhes das imagens, testes, backup, rotação de chaves e medições.

## Rodar sem Docker

Use Node.js 24, pnpm 10 e Docker Compose. Instale as dependências com `pnpm install --frozen-lockfile`.

Crie um arquivo privado **fora do checkout**. O [`scripts/new-env.sh`](../scripts/new-env.sh) gera um completo, com as URLs para `127.0.0.1`. Para montar à mão, parta de [`.env.example`](../.env.example), que contém apenas os nomes das variáveis. Use permissões `0600` e configure:

- `FEITO_ORIGIN` com a origem HTTPS exata, por exemplo `https://127.0.0.1:3000`, sem barra final.
- `BETTER_AUTH_SECRET` com um segredo independente de pelo menos 32 caracteres. Use `openssl rand -hex 32`. Defina `DATA_KEK_ACTIVE_VERSION` como `1` e gere outro segredo para `DATA_KEK_V1` com `openssl rand -base64 32`. Use uma KEK distinta em cada ambiente.
- `IMPORT_PREVIEW_SECRET` com um terceiro segredo independente, gerado com `openssl rand -hex 32`. Opcionalmente, configure `IMPORT_MAX_BYTES` em bytes. O padrão é 32 MiB e o máximo configurável é 64 MiB.
- As cinco senhas `POSTGRES_*_PASSWORD` com valores distintos. Use `openssl rand -hex 32` para cada uma. O Compose inicializa as roles ao criar o volume.
- As URLs de conexão no formato `postgresql://ROLE:SENHA@127.0.0.1:5432/feito`, usando a porta de `POSTGRES_PORT` se configurada. Cada URL usa a senha correspondente à role.

| Variável | Role | Senha |
| --- | --- | --- |
| `DOMAIN_DATABASE_URL` | `feito_app` | `POSTGRES_APP_PASSWORD` |
| `AUTH_DATABASE_URL` | `feito_auth` | `POSTGRES_AUTH_PASSWORD` |
| `MIGRATION_DATABASE_URL` | `feito_migrator` | `POSTGRES_MIGRATOR_PASSWORD` |
| `IDENTITY_ADMIN_DATABASE_URL` | `feito_identity_admin` | `POSTGRES_IDENTITY_ADMIN_PASSWORD` |

Para os anexos, configure o Garage do `compose.yaml` e o app com as mesmas credenciais:

- `ATTACHMENT_ACCESS_KEY` com `GK` seguido de `openssl rand -hex 16`, e `ATTACHMENT_SECRET_KEY` e `GARAGE_RPC_SECRET` com `openssl rand -hex 32` cada.
- `ATTACHMENT_STORAGE_URL` como `http://127.0.0.1:3900/feito-attachments`, usando a porta de `GARAGE_PORT` se configurada.
- `ATTACHMENT_MAX_BYTES`, opcional, com o tamanho máximo em bytes. O padrão é 50 MiB e o máximo é 200 MiB.

Execute a partir da raiz do projeto. Substitua os caminhos pelo arquivo e pelo diretório privados que você criou.

```sh
FEITO_ENV=/caminho/privado/feito.env
FEITO_LOCAL=/caminho/privado/feito-local

docker compose --env-file "$FEITO_ENV" up -d --wait postgres garage
set -a
. "$FEITO_ENV"
set +a
pnpm db:migrate
pnpm admin account:create --email pessoa@example.org
```

O comando de criação pede a senha provisória em um terminal interativo, com eco desativado. A conta é ativada com troca obrigatória no primeiro acesso. Idioma, fuso e nome são escolhidos no app, no primeiro acesso. Lista, redefinição, revogação, desativação, reativação e a permissão de administrar (`account:grant-admin` e `account:revoke-admin`) usam a mesma CLI. `account:list` escreve os dados solicitados no terminal. A auditoria fica na saída de erro, com usuário do sistema, operação, UUID da conta ou referência pseudonimizada, horário e resultado.

Gere um certificado local, mantenha sua chave no diretório privado e suba o Next.js em HTTPS:

```sh
(umask 077
 mkdir -p "$FEITO_LOCAL"
 openssl req -x509 -newkey rsa:2048 -nodes -days 7 \
   -subj '/CN=127.0.0.1' -addext 'subjectAltName=IP:127.0.0.1' \
   -keyout "$FEITO_LOCAL/tls.key" -out "$FEITO_LOCAL/tls.crt")
(
  unset MIGRATION_DATABASE_URL KEY_MAINTENANCE_DATABASE_URL
  unset POSTGRES_BOOTSTRAP_PASSWORD POSTGRES_MIGRATOR_PASSWORD POSTGRES_IDENTITY_ADMIN_PASSWORD
  unset POSTGRES_APP_PASSWORD POSTGRES_AUTH_PASSWORD
  pnpm dev --port 3000 \
    --experimental-https-key "$FEITO_LOCAL/tls.key" \
    --experimental-https-cert "$FEITO_LOCAL/tls.crt"
)
```

Em outro terminal, `curl --cacert /caminho/privado/feito-local/tls.crt https://127.0.0.1:3000/api/health` deve retornar `{"status":"ok"}`.

No acesso direto local, o limitador compartilha um bucket de origem. Atrás de um proxy confiável, configure `AUTH_CLIENT_IP_HEADER` com o nome do cabeçalho que o proxy sobrescreve com um único IP de cliente e restrinja o acesso direto ao Next.js. O limite inicial é de 8 tentativas por e-mail canônico e 30 por IP em 15 minutos, com até 2 logins simultâneos por processo. O JWT de acesso dura 15 minutos. Na primeira requisição após vencer, o servidor troca o token de renovação e reinicia o prazo de 14 dias.

Para ler segredos de arquivos, use `APP_SECRETS_DIR` apontando para um diretório privado com um arquivo por variável secreta de cada processo. Retire do ambiente os valores correspondentes. A origem, a versão ativa e o nome do cabeçalho continuam no ambiente. O processo HTTP exige apenas as credenciais de domínio e autenticação. A migração e a CLI usam suas próprias credenciais. No modo de arquivos, aponte cada processo para seu próprio diretório de segredos.

### Dados cifrados com a AAD da primeira revisão

A migração `0002_drop_legacy_aad` recusa a atualização se ainda houver chaves ou payloads cifrados com a AAD da primeira revisão da Fase 1. Nesse caso, ainda na versão anterior, rode a [rotação local](#rota%C3%A7%C3%A3o-local) com uma KEK nova (`kek:rewrap`, `dek:activate` e `dek:rekey` em cada tenant), que regrava chaves e payloads no formato atual, e repita `pnpm db:migrate`. O banco não é recriado.

A migração `0003_drop_initial_preferences` remove `initial_locale` e `initial_timezone` de `identity.user`. As preferências já gravadas no espaço continuam no domínio. Para uma conta que ainda não abriu seu espaço, idioma e fuso passam a ser escolhidos no primeiro acesso.

## Docker em detalhe

O [`Dockerfile`](../Dockerfile) é multi-stage. `dev` roda `next dev` com o código montado do host, `tools` contém apenas os CLIs de migração, administração, chaves e anexos empacotados por `apps/web/scripts/build-tools.mjs`, as migrações e o módulo nativo do argon2, sem Next.js nem devDependencies, e `prod` leva só a saída standalone do Next.js, sem devDependencies, executando como usuário `node`. Os Compose de produção usam as imagens públicas `ghcr.io/danilo-alm/feito:latest` para o app e `ghcr.io/danilo-alm/feito-tools:latest` para migrações e CLIs. A tag `latest` aponta para a release mais nova, não para a `main`: a estável, ou a beta enquanto não houver estável. Para fixar uma versão, defina `FEITO_VERSION` no arquivo de ambiente. No `compose.prod.yaml`, o [Caddy](../docker/Caddyfile) termina o TLS na frente do Next.js e sobrescreve `X-Real-IP`, lido via `AUTH_CLIENT_IP_HEADER`. No `compose.prod.tunnel.yaml`, o `cloudflared` encaminha direto ao Next.js e o app lê `Cf-Connecting-Ip`, que a Cloudflare sobrescreve na borda. Um serviço `migrate` aplica `pnpm db:migrate` antes de a aplicação subir.

O [`scripts/new-env.sh`](../scripts/new-env.sh) gera o arquivo privado de ambiente. No desenvolvimento e na produção, o Compose monta as URLs a partir das senhas `POSTGRES_*_PASSWORD`. As URLs `*_DATABASE_URL` do arquivo servem à execução sem Docker. Cada processo recebe apenas as credenciais que usa. As KEKs aceitas são `DATA_KEK_V1` a `DATA_KEK_V3`.

### Desenvolvimento

```sh
docker compose -f compose.dev.yaml --env-file "$FEITO_ENV" up --build
```

A origem padrão é `https://localhost:3000`; para outra porta, defina `FEITO_ORIGIN` e `FEITO_HTTPS_PORT` juntos. Use `localhost`, não `127.0.0.1`: o Next.js só aceita o websocket de live reload de origens permitidas. Alterações em `src/` recarregam o navegador sem reiniciar o contêiner. `node_modules` vive num volume do contêiner, com binários para Linux. Depois de mudar `package.json` ou `pnpm-lock.yaml`, rode `up --build -V`.

O certificado vem da CA interna do Caddy. Para o navegador confiar nele, exporte a raiz e adicione-a ao chaveiro do sistema:

```sh
docker compose -f compose.dev.yaml cp caddy:/data/caddy/pki/authorities/local/root.crt ./feito-dev-ca.crt
```

O projeto Compose se chama `feito-dev`. O PostgreSQL continua publicado em `127.0.0.1:${POSTGRES_PORT:-5432}` para ferramentas no host.

### Produção com Caddy

```sh
docker compose -f compose.prod.yaml --env-file "$FEITO_ENV" up -d --wait
```

`FEITO_ORIGIN` é o endereço HTTPS usado pelo navegador. `FEITO_HTTPS_PORT` define a porta HTTPS publicada pelo Compose. Inclua a porta em `FEITO_ORIGIN` quando o navegador acessá-la diretamente, como em `https://localhost:3000`.

Com um domínio público e as portas 80 e 443 acessíveis, o Caddy obtém o certificado via ACME. Com `localhost` ou um IP, o certificado vem da CA interna. O Next.js não publica portas no host, e o PostgreSQL só publica no loopback ([acesso ao banco](#acesso-ao-banco)). O contêiner da aplicação roda com sistema de arquivos somente leitura, sem capabilities, e tem healthcheck em `/api/health/live` a cada 30 segundos. Essa checagem verifica apenas se o servidor HTTP responde, sem consultar o banco. O Docker pode considerar o app saudável mesmo com o banco indisponível. Para diagnóstico e validação da instalação, `/api/health` continua verificando os dois acessos ao banco e retorna `503` se algum falhar.

#### Atrás de outro proxy

Quando outro proxy na mesma máquina já ocupa as portas 80 e 443 e termina o TLS, defina `FEITO_PROXY_PORT` no arquivo de ambiente, como `FEITO_PROXY_PORT=3000`. O Caddy do Feito passa a servir só HTTP nessa porta, publicada apenas em `127.0.0.1`, e deixa de publicar 80 e 443. `FEITO_ORIGIN` continua com o endereço público, sem porta. O Caddy confia nas faixas privadas para ler o IP do visitante em `X-Forwarded-For`; o proxy da frente deve sobrescrever esse cabeçalho. Exemplo com outro Caddy:

```caddyfile
feito.example.org {
	reverse_proxy 127.0.0.1:3000 {
		header_up X-Forwarded-For {client_ip}
	}
}
```

#### Acesso ao banco

Os dois Compose de produção publicam o PostgreSQL só em `127.0.0.1:5434` do servidor. Quem está dentro dele conecta direto; de outra máquina, só por túnel SSH. A porta não aparece na rede nem na internet. `POSTGRES_HOST_PORT` no arquivo de ambiente troca o número quando a 5434 já está em uso; o endereço é sempre o loopback. O `POSTGRES_PORT` que o `new-env.sh` grava vale só para o desenvolvimento.

No servidor, com `psql` instalado nele:

```sh
psql -h 127.0.0.1 -p 5434 -U postgres -d feito
```

De outra máquina, abra o túnel e aponte o cliente (DBeaver, por exemplo) para `127.0.0.1:5434`:

```sh
ssh -N -L 5434:127.0.0.1:5434 usuario@servidor
```

A senha do `postgres` é a `POSTGRES_BOOTSTRAP_PASSWORD` do arquivo de ambiente. É um superusuário, que ignora a RLS e pode alterar qualquer dado. O conteúdo das tarefas continua cifrado no banco.

### Produção com Cloudflare Tunnel

O [`compose.prod.tunnel.yaml`](../compose.prod.tunnel.yaml) estende os serviços do `compose.prod.yaml`, incluindo o PostgreSQL interno, e troca o Caddy pelo `cloudflared`. A única porta no host é a do PostgreSQL, no loopback ([acesso ao banco](#acesso-ao-banco)). Os dois arquivos usam o projeto `feito` e o mesmo volume `pgdata`: para passar de um para o outro, suba o novo com `--remove-orphans`, e os dados são mantidos.

O arquivo de ambiente precisa, além do que o `new-env.sh` gera, de `CLOUDFLARE_TUNNEL_TOKEN` com o token do conector do túnel. `FEITO_ORIGIN` é o domínio público, por exemplo `https://feito.example.org`.

Na rota do túnel (**Public Hostname**), use a Service URL `http://app:3000`. O HTTPS público termina na Cloudflare, e o `cloudflared` fala HTTP com o app pela rede do Compose. Não use `127.0.0.1` ou `localhost`: dentro do contêiner do `cloudflared`, esses endereços apontam para o próprio contêiner e a Cloudflare responde `502`. Mantenha só este conector no túnel. Outro conector no host ou em outro contêiner recebe parte das requisições e não alcança `app:3000`.

Para uma instalação nova, gere o arquivo privado, acrescente o token e suba os serviços:

```sh
FEITO_ENV="$HOME/.config/feito/prod.env"
scripts/new-env.sh "$FEITO_ENV" --origin https://feito.example.org
printf 'CLOUDFLARE_TUNNEL_TOKEN=%s\n' 'COLE_O_TOKEN' >> "$FEITO_ENV"
FEITO_COMPOSE=(-f compose.prod.tunnel.yaml)
docker compose "${FEITO_COMPOSE[@]}" --env-file "$FEITO_ENV" up -d --wait --remove-orphans
```

Versões anteriores deste arquivo usavam um banco externo e o projeto `feito-external`. O arquivo atual ignora as `*_DATABASE_URL` e inicia um banco interno vazio: transfira os dados com um `pg_dump` e um `pg_restore` antes de trocar. Encerre também o projeto antigo com `docker compose -p feito-external down`, para que o conector dele não continue recebendo requisições do túnel.

O serviço `migrate` aplica as migrações antes de iniciar o app, e o `cloudflared` só sobe depois que o healthcheck do app passa. Para criar contas e operar as chaves, use os comandos da seção a seguir com o mesmo arquivo Compose usado para subir o app.

Se o app não subir ou a Cloudflare responder `502`, confira o estado, os logs e o health a partir da rede do `cloudflared`:

```sh
docker compose "${FEITO_COMPOSE[@]}" --env-file "$FEITO_ENV" ps -a
docker compose "${FEITO_COMPOSE[@]}" --env-file "$FEITO_ENV" logs --no-color migrate
docker compose "${FEITO_COMPOSE[@]}" --env-file "$FEITO_ENV" logs --no-color --tail 50 cloudflared
docker compose "${FEITO_COMPOSE[@]}" --env-file "$FEITO_ENV" exec app \
  node -e "fetch('http://app:3000/api/health').then(r => r.text()).then(console.log)"
curl -sS https://feito.example.org/api/health
```

Para erros inesperados da API, procure pelo mesmo `requestId` nos logs de `app`.
Além do resumo com status e duração, a entrada de erro inclui `errorClass` e
`error`, com códigos de rede ou SQLSTATE, locais da stack e até três causas
encadeadas. Mensagens conhecidas de conexão e TLS também são registradas.
Mensagens arbitrárias, SQL, parâmetros e detalhes do banco são omitidos para
preservar credenciais e dados pessoais. Esses diagnósticos ficam nos logs do
servidor; a resposta HTTP continua usando a mensagem pública genérica.

O migrador informa se a falha ocorreu na conexão ou na aplicação das migrações e registra o código do erro quando disponível. A conexão inicial tem limite de 10 segundos. As tabelas do Feito ficam nos schemas `domain`, `identity` e `crypto_ops`.

### Anexos no Garage

O serviço `garage` guarda os anexos, já cifrados pelo app, nos volumes `garage-meta` e `garage-data`. Ele roda com um nó e sem réplica, então o [backup no R2](#backup-no-cloudflare-r2) é a única segunda cópia. Em produção, só a rede interna do Compose o alcança. A configuração está em [`docker/garage.toml`](../docker/garage.toml).

O Garage é obrigatório. O `new-env.sh` grava as credenciais, o Compose recusa subir sem elas, e o app espera o Garage ficar saudável para iniciar.

Se o arquivo de ambiente ainda não as tem, acrescente as variáveis uma única vez e repita o `up` do seu arquivo Compose:

```sh
{
  echo "ATTACHMENT_ACCESS_KEY=GK$(openssl rand -hex 16)"
  echo "ATTACHMENT_SECRET_KEY=$(openssl rand -hex 32)"
  echo "GARAGE_RPC_SECRET=$(openssl rand -hex 32)"
} >> "$FEITO_ENV"
docker compose -f compose.prod.yaml --env-file "$FEITO_ENV" up -d --wait --remove-orphans
```

Se você usa `feito_keys`, execute `scripts/postgres-maintenance.sql` de novo depois da migração para incluir as tabelas novas.

- **Tamanho.** `ATTACHMENT_MAX_BYTES` aceita até 200 MiB. O envio também precisa caber em 4min45s, o que exige cerca de 1,5 Mbit/s para 50 MiB e 6 Mbit/s para 200 MiB. Com o Tunnel vale ainda o limite de corpo da Cloudflare, de 100 MB nos planos Free e Pro. [Limites da Cloudflare](https://developers.cloudflare.com/workers/platform/limits/#request-and-response-limits)
- **Limpeza.** O app remove os objetos de anexos excluídos a cada 5 minutos. Para executar na hora, use `docker compose -f compose.prod.yaml --env-file "$FEITO_ENV" run --rm attachments-cli`. Falhas aparecem no log como `ATTACHMENT_CLEANUP_FAILED` e são repetidas.
- **Versão.** A imagem tem versão fixa. Leia as notas do Garage e faça backup antes de trocá-la: algumas versões migram os metadados sem volta. O [backup no R2](#backup-no-cloudflare-r2) copia os objetos pela API S3 e não depende do formato desses metadados.

### CLIs

O serviço `cli` pertence ao perfil `tools` e não sobe com `up`. Ele recebe as credenciais de administração de identidade e, se configurada, `KEY_MAINTENANCE_DATABASE_URL`:

```sh
docker compose -f compose.prod.yaml --env-file "$FEITO_ENV" run --rm cli pnpm admin account:create --email pessoa@example.org
docker compose -f compose.prod.yaml --env-file "$FEITO_ENV" run --rm cli pnpm keys kek:rewrap --tenant "$TENANT_ID"
```

Com o Tunnel, troque `compose.prod.yaml` por `compose.prod.tunnel.yaml`. Em desenvolvimento, troque por `compose.dev.yaml`. O [`compose.yaml`](../compose.yaml) segue disponível para subir só o banco, como nos testes de integração abaixo.

## Testes

```sh
pnpm typecheck
pnpm test
pnpm build
```

Os testes ponta a ponta usam Playwright com Chromium headless em HTTPS, nos perfis desktop e celular. O passo a passo está em [`tests/e2e/README.md`](../apps/web/tests/e2e/README.md).

Para a integração, use um arquivo privado de teste com chaves novas, outras portas em `POSTGRES_PORT` e `GARAGE_PORT` e URLs atualizadas. O banco precisa ser PostgreSQL 18. A suíte cria contas e dados sintéticos nesse banco, usando `feito_auth`, `feito_app` e a role da CLI para as operações administrativas.

```sh
FEITO_TEST_ENV=/caminho/privado/feito-test.env
docker compose -p feito-test --env-file "$FEITO_TEST_ENV" up -d --wait postgres garage
(
  set -a
  . "$FEITO_TEST_ENV"
  set +a
  pnpm db:migrate && pnpm test:integration
)
```

A suíte verifica isolamento entre contas pelo HTTP e pelas políticas do PostgreSQL. Também cobre revisões concorrentes, arquivamento, ordenação, seções, movimentação de tarefas, vínculos com etiquetas, conclusão idempotente de ocorrências, virada de dia no fuso da conta, busca paginada, anexos no Garage e portabilidade entre contas com chaves de dados distintas.

Com o mesmo ambiente de integração carregado, `pnpm test:coverage` executa Vitest com cobertura V8 para as suítes unitária e de integração. O relatório no terminal e o HTML em `coverage/index.html` incluem as rotas da API, o domínio, as validações, os módulos de servidor e a lógica em `src/client`. O back-end tem limites agregados de 90% de linhas e 80% de ramificações. Os fluxos das telas e dos componentes React são exercitados pelo Playwright.

### CI e imagens

O workflow roda em pull requests e em pushes na `main`. Três jobs rodam em paralelo: typecheck, testes unitários e de integração com cobertura, imagens e backup; a interface do desktop em Playwright; e build com o Playwright ponta a ponta. O job `test` resume os três e libera a publicação das imagens. Nas duas suítes Playwright, um teste que falha ganha mais uma tentativa; o que passa nela não bloqueia o PR, mas aparece como instável em aviso e no resumo do job, para ser corrigido. O workflow usa PostgreSQL 18 e Garage descartáveis e gera os segredos e o certificado HTTPS a cada execução. O [`docker/backup/roundtrip.sh`](../docker/backup/roundtrip.sh) ensaia dois backups e uma restauração em volumes vazios, com um segundo bucket do Garage no lugar do R2. Para repeti-lo localmente, passe o arquivo de ambiente de teste, a imagem construída de `docker/backup/Dockerfile` e o projeto Compose já migrado. [Workflow do GitHub Actions](../.github/workflows/web.yml)

Em push na `main`, com os testes aprovados, o workflow publica no GitHub Container Registry as imagens `ghcr.io/danilo-alm/feito` (alvo `prod`), `ghcr.io/danilo-alm/feito-tools` (alvo `tools`) e `ghcr.io/danilo-alm/feito-backup` ([`docker/backup/Dockerfile`](../docker/backup/Dockerfile)), com as tags `sha-<commit>` e `main`.

### Releases

Se as dependências mudaram desde a última release, rode `node scripts/generate-licenses.mjs` e inclua o `apps/web/public/third-party-licenses.txt` atualizado. Ele vai nos instaladores e nas imagens e aparece em **Ajustes → Licenças**.

O servidor (com o site), o desktop e o mobile têm versões, changelogs e releases separados. O que diz se eles se entendem é o [protocolo de sincronização](07-product-engine.md#protocolo-de-sincronização), não a versão. A `main` só muda por pull request:

1. Cada mudança nasce numa branch curta a partir da `main` atualizada, como `fix/sync-offline` ou `feat/etiquetas-cor`, e vira um PR para a `main`. O título do PR segue Conventional Commits, porque o PR é mesclado com squash e o título vira o único commit na `main`: é ele que decide a versão e a linha do changelog. Uma mudança que mereça duas linhas no changelog vira dois PRs. Com os checks aprovados, mescle com `gh pr merge --squash --delete-branch`.
2. Para lançar, execute **Actions → Release → Run workflow** e escolha o app. Isso abre o PR `chore(release): <app> X.Y.Z`, com a versão nos arquivos do app e a entrada no changelog dele. Cada push na `main` atualiza os PRs de release abertos.
3. O merge do PR, também com squash, cria a tag `<app>-vX.Y.Z` e a GitHub release com as notas do changelog.

| App | Tag | Changelog | O que a tag faz |
| --- | --- | --- | --- |
| Servidor e site | `server-vX.Y.Z` | `apps/web/CHANGELOG.md` | Publica as imagens e faz o deploy |
| Desktop | `desktop-vX.Y.Z` | `apps/desktop/CHANGELOG.md` | Gera e publica os instaladores e a atualização |
| Mobile | `mobile-vX.Y.Z` | `apps/mobile/CHANGELOG.md` | Só marca a versão: a build e o envio às lojas são manuais |

A versão sai dos commits desde a última tag do app: `feat` sobe a versão menor, `fix` sobe o patch e uma mudança incompatível (`!` ou rodapé `BREAKING CHANGE:`) sobe a maior. Para escolher outra, preencha `version` ao executar o workflow. Um commit entra em todos os apps cujas pastas ele toca, e `packages/core` e `packages/ui` contam para mais de um. Com o app no escopo, como `fix(mobile): ...`, ele entra só naquele. Mudar o código compartilhado não obriga a lançar os três: a mudança espera a próxima release de cada um. As pastas e os escopos ficam em [`scripts/release.mjs`](../scripts/release.mjs), e `node scripts/release.mjs plan <app>` mostra o que falta lançar sem gravar nada.

O PR do mobile também aumenta o número de build em `app.json`. Se uma loja recusar a build, aumente só esse número e envie de novo. O `CHANGELOG.md` da raiz guarda o histórico até a última versão compartilhada pelos apps (`vX.Y.Z`).

O workflow de release usa o secret `RELEASE_PLEASE_TOKEN`, um token fine-grained com **Contents** e **Pull requests** de escrita neste repositório: PRs e tags criados com o `GITHUB_TOKEN` não disparam os outros workflows. O nome vem da ferramenta usada antes. Para conferir uma tag localmente: `node scripts/release.mjs check server-vX.Y.Z`.

**Servidor.** A tag publica `feito`, `feito-tools` e `feito-backup` com a versão, como `1.2.0`, no GHCR. A tag `latest` passa para essa versão quando ela é a release mais nova do servidor no GitHub (tags sem release não contam). Com a variável `FEITO_DEPLOY_ENABLED=true` no repositório, o job `deploy` entra por SSH no servidor (environment `production`, secrets `FEITO_DEPLOY_HOST`, `FEITO_DEPLOY_USER`, `FEITO_DEPLOY_SSH_KEY` e `FEITO_DEPLOY_HOST_FINGERPRINT`), avança `/srv/feito` até a tag, grava `FEITO_VERSION` no arquivo de ambiente e sobe o `compose.prod.yaml`. Em seguida apaga as imagens do Feito de outras versões que nenhum contêiner usa; voltar a uma versão anterior baixa as imagens de novo. Os pushes na `main` publicam as imagens Docker com a tag `main`.

**Desktop.** O workflow desktop anexa os 11 instaladores, os pacotes de atualização e o `latest.json` à release e atualiza os assets quando ela já existe. Ele também copia o `latest.json` para a release fixa `desktop-updater`, que o app consulta para se atualizar. Quando o protocolo subir, lance o servidor antes: num espaço de servidor, o app só instala a versão nova depois que o servidor conhece o protocolo dela. A release fixa `updater` atende os apps até a 1.0 e fica parada na última versão compartilhada: não a apague. Para publicar de novo os instaladores de uma tag, execute **Actions → Desktop CI and Release → Run workflow** em uma branch cujo `tauri.conf.json` corresponda à versão e informe a tag em `release_tag`. [Formatos dos instaladores](../apps/desktop/README.md#ci-and-releases)

## Backup e chaves

A portabilidade exporta um JSON legível com os dados de uma conta, sem os anexos. O backup do servidor é outra coisa: cobre a instalação inteira, com o banco de todas as contas e todos os anexos, e só se restaura por inteiro. Ele contém identidades, hashes de senha e as DEKs encapsuladas, mas não as KEKs. Guarde as versões da KEK, o arquivo de ambiente e a senha do Restic fora do host e fora do bucket de backup: sem eles, o backup não pode ser decifrado.

O [`scripts/postgres-maintenance.sql`](../scripts/postgres-maintenance.sql) concede as operações de manutenção cifrada a `feito_keys`. Execute-o com `psql` como DBA depois das migrações, crie um login membro de `feito_keys` com senha definida pelo prompt `\password` do `psql` e use-o somente em `KEY_MAINTENANCE_DATABASE_URL`.

### Credencial da administração no app

O serviço `app` recebe `IDENTITY_ADMIN_DATABASE_URL`, da role `feito_identity_admin`, para o painel em `/admin` e os links de convite e de senha. Essa role lê e escreve contas, limites e o histórico da administração, sem acesso ao conteúdo das tarefas. Para administrar só pelo terminal, retire a variável do serviço `app` no Compose: o painel some, e o resto continua igual.

### Backup no Cloudflare R2

O serviço `backup` do `compose.prod.yaml` (e do `compose.prod.tunnel.yaml`) é opcional e fica no perfil `backup`. Uma vez por dia, no horário de `BACKUP_TIME`:

1. Copia para o bucket os anexos novos do Garage.
2. Envia o `pg_dump` do banco inteiro para um repositório [Restic](https://restic.readthedocs.io/) cifrado em `restic/`. O dump é um snapshot consistente, e o app continua no ar. Ele sai sem compressão para o Restic comprimir e guardar uma vez só os trechos iguais aos de dias anteriores. A economia depende de quantas linhas mudaram e de quão espalhadas estão: um dump quase igual ao anterior quase não ocupa espaço, e mudanças espalhadas pelo banco inteiro fazem o dia ocupar o dump todo.
3. Espelha o Garage em `attachments/current/`. Um objeto que saiu do Garage, porque o anexo foi excluído, vai para `attachments/deleted/AAAA-MM-DD/`, com a data UTC da execução, em vez de ser apagado.
4. Aplica a retenção do Restic. Aos domingos, também remove os dados sem uso (`prune`) e lê 5% do repositório para conferir a integridade (`check`).
5. Grava em `identity.backup_status` quando terminou, que a página Instalação da administração mostra. É a única escrita do serviço no banco.

Os anexos já chegam ao Garage cifrados com uma chave por arquivo, guardada no banco, e por isso vão ao bucket como estão. O bucket expõe o mesmo que o Garage: a quantidade, o tamanho e a data dos objetos. O serviço lê o banco como `feito_backup`, que tem `BYPASSRLS` e só leitura (fora `identity.backup_status`), e o Garage com uma chave própria, só de leitura. Ele não recebe as KEKs nem a chave de escrita do app.

| Variável | Padrão | Uso |
| --- | --- | --- |
| `COMPOSE_PROFILES` | | `backup` liga o serviço; `metrics` liga as [métricas](#métricas-para-o-prometheus). |
| `BACKUP_S3_URL` | | URL do bucket, como o R2 a mostra: `https://<ACCOUNT_ID>.r2.cloudflarestorage.com/feito-backup`. |
| `BACKUP_S3_ACCESS_KEY`, `BACKUP_S3_SECRET_KEY` | | Credenciais S3 do token do R2. |
| `RESTIC_PASSWORD` | gerada pelo `new-env.sh` | Chave do repositório Restic. Sem ela, o dump não abre. |
| `GARAGE_BACKUP_ACCESS_KEY`, `GARAGE_BACKUP_SECRET_KEY` | geradas pelo `new-env.sh` | Chave de leitura do Garage. |
| `POSTGRES_BACKUP_PASSWORD` | gerada pelo `new-env.sh` | Senha de `feito_backup`. |
| `BACKUP_TIME`, `BACKUP_TZ` | `03:00`, `UTC` | Horário diário, no fuso IANA indicado, como `America/Sao_Paulo`. |
| `BACKUP_PING_URL` | | Opcional. URL de um monitor externo que o backup avisa a cada execução. Veja [Acompanhar](../apps/web/README.pt-br.md#acompanhar). |
| `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY` | `7`, `4`, `2` | Snapshots do banco mantidos: os dos últimos 7 dias, um por semana nas últimas 4 semanas e o último de cada um dos 2 meses mais recentes. O Restic conta o mês corrente, então `2` mantém o fim do mês anterior, e o snapshot mais antigo tem no máximo 31 dias. |

O passo a passo para [ativar](../apps/web/README.pt-br.md#ativar), [acompanhar](../apps/web/README.pt-br.md#acompanhar) e [restaurar](../apps/web/README.pt-br.md#restaurar) está no guia de instalação web, que é a referência para quem instala. Ao mudar o backup, atualize-o lá, em inglês e em português.

Detalhes que o guia não cobre:

- O aviso de `BACKUP_PING_URL` tem 10 segundos por tentativa e até duas novas tentativas. Se o monitor estiver fora do ar, o backup segue e o log registra só que o aviso falhou: a URL carrega o token do monitor e não aparece no log.
- O healthchecks.io recebe o início em `<url>/start`, o sucesso em `<url>` e a falha em `<url>/fail`.
- A restauração cria as roles de manutenção, restaura o dump numa única transação preservando as permissões, apaga as sessões e copia `attachments/current/` e as pastas `attachments/deleted/` do dia do snapshot em diante. Objetos excluídos antes do snapshot não voltam, e os que sobram ficam no Garage sem uso, fora do alcance da limpeza.
- Se o snapshot reverteu contadores de cifragem, abra uma versão nova de KEK e ative uma nova DEK para cada tenant antes de retomar escritas. Em `revision` e em `single-process`, reinicie o app depois de restaurar, como descrito no [cache de leituras](#cache-interno-de-leituras-do-produto).

#### Atualizar uma instalação existente

As instalações anteriores não têm `feito_backup` como login, e a migração `0006_backup_role` falha sem ele. Antes de atualizar a imagem:

1. Acrescente ao arquivo de ambiente `POSTGRES_BACKUP_PASSWORD`, `GARAGE_BACKUP_ACCESS_KEY`, `GARAGE_BACKUP_SECRET_KEY` e `RESTIC_PASSWORD`, gerados como no `new-env.sh`:

   ```sh
   {
     echo "POSTGRES_BACKUP_PASSWORD=$(openssl rand -hex 32)"
     echo "GARAGE_BACKUP_ACCESS_KEY=GK$(openssl rand -hex 16)"
     echo "GARAGE_BACKUP_SECRET_KEY=$(openssl rand -hex 32)"
     echo "RESTIC_PASSWORD=$(openssl rand -hex 32)"
   } >> "$FEITO_ENV"
   ```

2. Crie ou ajuste a role como superusuário. A senha vai pelo `psql`, sem passar pela linha de comando:

   ```sh
   set -a; . "$FEITO_ENV"; set +a
   docker compose "${FEITO_COMPOSE[@]}" --env-file "$FEITO_ENV" exec -T -e POSTGRES_BACKUP_PASSWORD \
     postgres psql -X -U postgres -d feito -v ON_ERROR_STOP=1 <<'SQL'
   \getenv backup_password POSTGRES_BACKUP_PASSWORD
   SELECT format('CREATE ROLE feito_backup NOLOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB BYPASSRLS')
   WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'feito_backup') \gexec
   ALTER ROLE feito_backup LOGIN PASSWORD :'backup_password' BYPASSRLS;
   GRANT CONNECT ON DATABASE feito TO feito_backup;
   SQL
   ```

3. Atualize com o `up` de sempre. A migração concede a leitura de todas as tabelas, inclusive as que migrações futuras criarem, e o `postgres-maintenance.sql` não trata mais de `feito_backup`.

### Rotação local

Em um terminal de manutenção, carregue as KEKs antigas e a nova versão, com `DATA_KEK_ACTIVE_VERSION` apontando para a nova. Obtenha o UUID de tenant no schema de identidade por uma conexão administrativa.

```sh
pnpm keys kek:rewrap --tenant "$TENANT_ID"
pnpm keys dek:activate --tenant "$TENANT_ID"
pnpm keys dek:rekey --tenant "$TENANT_ID"
```

`kek:rewrap` reencapsula as DEKs em lotes, preservando os payloads. `dek:activate` cria uma versão nova a cada execução bem-sucedida. `dek:rekey` recifra os registros com a versão ativa e preserva IDs e revisões. Execute novamente `kek:rewrap` ou `dek:rekey` para retomar lotes interrompidos. Mantenha as KEKs necessárias aos snapshots retidos na custódia de backup. O passo a passo numa instalação com Docker está em [Rotação de chaves](../apps/web/README.pt-br.md#rotação-de-chaves).

## Métricas para o Prometheus

O app publica `/metrics` na porta `9464`, o Caddy em `:2020` e o Garage em `:3903`, sempre e só na rede do Compose: nenhuma dessas portas é publicada no host, e o Caddy não encaminha esses caminhos. Para um Prometheus no mesmo host, o perfil `metrics` do `compose.prod.yaml` acrescenta:

| Serviço | Função |
| --- | --- |
| `metrics-gateway` | Único serviço na rede compartilhada com o Prometheus, com o alias `feito-metrics`. Na porta `9100`, repassa `/app`, `/caddy`, `/garage` e `/postgres` ao `/metrics` de cada componente. |
| `postgres-exporter` | Conexões, transações, tamanho do banco e estatísticas das tabelas, com o papel `feito_monitoring`. |
| `metrics-role` | Cria `feito_monitoring` com `pg_monitor` (estatísticas, sem ler as tabelas) e sincroniza a senha a cada subida, com o superusuário do bootstrap. |

O passo a passo para ativar está no [guia de instalação web](../apps/web/README.pt-br.md#métricas). O `compose.prod.tunnel.yaml` não tem Caddy nem o perfil `metrics`.

### Métricas do app

| Métrica | Tipo | Labels |
| --- | --- | --- |
| `feito_http_request_duration_seconds` | histograma | `route` (o template, como `/api/v1/tasks/{id}`), `operation`, `status` |
| `feito_product_projection_reads_total` | contador | `projection`, `cache` (`hit`, `miss`, `coalesced`, `bypass`) |
| `feito_product_cache_entries` e `feito_product_cache_bytes` | gauge | — |

Além delas, as métricas padrão do processo Node.js (`process_*` e `nodejs_*`). Labels só com valores de um conjunto pequeno e conhecido: nada de ids, tokens, textos de busca ou conteúdo das contas.

## Medições

### Cache interno de leituras do produto

O `scripts/new-env.sh` gera o arquivo de ambiente com `FEITO_PRODUCT_CACHE_MODE=single-process`. Os dois arquivos Compose de produção leem a variável desse arquivo. Em uma instalação fora do Compose, passe a variável ao processo Node.js ao iniciá-lo.

- **`revision`** é o modo usado quando a variável está ausente. Mantém o cache de navegação, resumos de projetos ativos e arquivados e etiquetas. A cada leitura cacheável, o processo verifica `productRevision` no PostgreSQL primário com RLS. A revisão e a reconstrução da projeção usam o mesmo snapshot de leitura repetível. Use este modo quando houver mais de um processo atendendo a mesma instalação ou outros escritores com avanço de revisão.
- **`single-process`** requer um único processo Node.js para todas as leituras e gravações do produto. O cache também cobre Hoje, Em breve e páginas de projeto, incluindo a Caixa de entrada. Depois da autorização, um hit responde sem abrir uma transação de leitura do domínio. Os processos continuam validando a sessão pelo fluxo existente e as respostas da API mantêm `Cache-Control: private, no-store`.

Em `single-process`, um commit que avança `productRevision` invalida todas as projeções da conta antes que a mutação responda. Leituras que chegam durante a confirmação do commit aguardam sua conclusão. Cargas iniciadas antes do commit ficam isoladas das próximas leituras e perdem a capacidade de preencher o cache. Rollbacks confirmados e replays que preservam a revisão mantêm as entradas válidas. Se a conexão cair durante a confirmação e o resultado do commit ficar indeterminado, o processo descarta as entradas da conta. Cada projeção é recarregada quando for pedida. A virada do dia no fuso da conta revalida as projeções que dependem da data de referência, incluindo os atrasos em projetos. Uma mudança de fuso invalida as projeções no commit.

Ao usar `single-process`, suspenda o atendimento durante alterações administrativas diretas ou executadas em outro processo que possam afetar as projeções, como restauração, SQL manual e operações de rotação de chaves. Reinicie o Feito após a alteração, antes de retomar o atendimento. Em `revision`, reinicie todos os processos depois de restaurações ou mudanças diretas que possam reutilizar revisões ou deixar de avançá-las.

Os avisos de revisão usam `LISTEN/NOTIFY` do PostgreSQL. Cada processo do Feito abre sob demanda uma conexão adicional com `DOMAIN_DATABASE_URL` e a compartilha entre os streams SSE. Use uma conexão direta ou um pooler em modo de sessão para esse endereço. A rota [de avisos](02-backend-endpoints.md#313-avisos-de-revisão) também depende de o proxy encaminhar a resposta `text/event-stream` conforme os eventos chegam.

Os resumos calculam contagens lendo tarefas candidatas em lotes e descartando os registros decifrados assim que contribuem para os totais. O resumo de projetos arquivados lê apenas projetos. As listas de tarefas armazenam somente os DTOs das telas, separados por conta, projeção e parâmetros de leitura. Omissão de `includeCompleted` no projeto segue a preferência da página e tem uma entrada própria. Projeções com `descriptionExcerpt` preenchido são entregues normalmente, sem retenção. Descrições de tarefas, detalhes de tarefa, resultados de busca e de etiqueta, sessões, chaves e dados de compartilhamento ficam fora desse cache.

Os dois modos agrupam cargas concorrentes compatíveis e compartilham os limites de 64 entradas e 16 MiB estimados por processo, com descarte das entradas menos recentes. Cada entrada expira até 12 horas após a carga, independentemente da invalidação por gravação ou virada do dia. Projeções acima de 4 MiB estimados ou que falhem ao ser armazenadas são devolvidas sem retenção.

Os logs `product_projection_read` e `product_list_cache_read` registram o tipo de projeção, resultado do cache e duração. Os resumos também registram quantas consultas da projeção foram evitadas. `product_projection_cache` registra expiração e evicção. As métricas são agregáveis por tipo de lista e dispensam dados pessoais e IDs de conta.

#### Amostra local de processo único

O teste usou PostgreSQL 18.7 descartável, Node.js 24 e 241 tarefas sintéticas, sendo 161 no projeto consultado, com vencimentos distribuídos por oito dias a partir de Hoje. Foram medidos o primeiro GET, 30 GETs repetidos e o primeiro GET depois de editar uma tarefa. Os tempos incluem autenticação e serialização nos Route Handlers, sem trânsito HTTP. Nas colunas com dois valores, a ordem é `revision` / `single-process`. A massa desta tabela tinha descrições vazias.

| Rota | Frio | Mediana das repetições | p95 das repetições | Primeiro GET após edição |
| --- | ---: | ---: | ---: | ---: |
| Hoje | 6,94 / 7,59 ms | 4,61 / 1,61 ms | 6,24 / 2,13 ms | 4,64 / 5,48 ms |
| Em breve | 5,64 / 6,31 ms | 6,06 / 1,79 ms | 7,18 / 3,47 ms | 6,26 / 5,99 ms |
| Projeto | 6,54 / 6,16 ms | 6,09 / 1,66 ms | 7,17 / 2,60 ms | 6,35 / 4,98 ms |

Na linha de base e nos misses, a instrumentação contou uma leitura de tarefas por resposta e 6, 6 e 8 consultas de domínio, respectivamente. Os hits em `single-process` executaram zero consultas de domínio, inclusive de revisão, e validaram a sessão. Em uma massa com 12 tarefas com descrição, incluindo trechos nas três listas, o bypass manteve uma leitura de tarefas por GET e as medianas ficaram em 4,43 ms, 5,14 ms e 4,56 ms, respectivamente.

### Leituras e busca (Fase 3)

Next.js compilado, PostgreSQL 18 em Docker Compose e cliente HTTP no mesmo host ARM64. Cada cenário teve três chamadas de aquecimento e 20 medições sequenciais. A massa tinha 60% de tarefas concluídas, distribuídas em cinco grupos de projeto contando a Caixa de entrada, com descrições sintéticas de tamanhos variados. Hoje foi medido com `includeCompleted=true`. A busca seletiva filtrou por projeto, etiqueta e texto. A busca ampla comparou um trecho de descrição em toda a conta.

| Tarefas | Hoje p95 | Em breve p95 | Busca seletiva p95 | Busca ampla p95 |
| ---: | ---: | ---: | ---: | ---: |
| 1.000 | 69 ms | 38 ms | 11 ms | 33 ms |
| 5.000 | 235 ms | 165 ms | 93 ms | 200 ms |
| 10.000 | 559 ms | 389 ms | 27 ms | 416 ms |

Na busca seletiva, foram decifradas 19, 91 e 182 tarefas, respectivamente, com 0,02, 0,09 e 0,18 MiB de dados cifrados. Na busca ampla, os volumes foram 1,01, 5,05 e 10,11 MiB. A decifragem e validação das tarefas da busca ampla teve p95 de 7, 61 e 130 ms. O pico de RSS amostrado do processo Next.js em cada massa foi de 490, 564 e 570 MiB.

#### Limite conhecido: Hoje e Em breve no servidor

O PostgreSQL não conhece a data, o prazo nem o status das tarefas, porque eles ficam no conteúdo cifrado. Para montar Hoje e Em breve, o servidor decifra todas as tarefas dos projetos ativos da conta, inclusive as concluídas, e filtra em memória (`scanCandidates` em `apps/web/src/server/db/task-views.ts`). O custo cresce com o tamanho da conta, não com o tamanho da lista: na tabela acima, Hoje fica perto de 55 ms de p95 a cada mil tarefas. O cache interno ajuda pouco, porque cada escrita da conta invalida a projeção.

Hoje isso é aceitável porque o app não usa esse caminho. Navegador e desktop calculam Hoje e Em breve na cópia local em SQLite, e o servidor recebe deles só a sincronização por diferenças em `/api/v1/desktop-sync`. O cálculo no servidor atende o MCP remoto em `/api/mcp` e as rotas `/api/v1/views/*`, chamadas por clientes sem cópia local e pelos testes. A sincronização inicial de um dispositivo novo também decifra a conta inteira, mas uma única vez.

O limite passa a importar se clientes sem cópia local ficarem frequentes, como agentes consultando o MCP remoto o tempo todo ou um novo cliente que leia direto da API. Nesse caso, as saídas, em ordem de preferência:

1. **Índice de agenda cifrado por conta.** Um registro por conta, cifrado com a chave dela, com `id da tarefa → data da agenda` das tarefas ativas. A data da agenda é a mais cedo entre a data planejada e o prazo. O índice seria atualizado na mesma transação das escritas que mudam data, prazo, conclusão, projeto ou arquivamento. A leitura decifraria o índice e só as tarefas que entram na lista, então o custo passaria a acompanhar o tamanho de Hoje. O banco continuaria sem expor datas.
2. **Conclusão fora da criptografia.** Uma coluna indicando se a tarefa está concluída cortaria a maior parte da decifragem, já que contas antigas acumulam tarefas concluídas. Em troca, o banco revelaria quais tarefas estão concluídas e quando.
3. **Data da agenda em texto claro, com índice.** É a opção mais rápida, mas o banco passaria a revelar o calendário de cada pessoa, o que contraria a criptografia de envelope.

Antes de escolher, meça de novo com as massas desta seção e com a proporção real de chamadas do MCP remoto.

### Portabilidade e recuperação (Fase 4)

O ciclo por HTTPS com 10.000 tarefas sintéticas exportou 12.504.889 bytes. A exportação levou 573 ms, a prévia 367 ms e a confirmação 903 ms em um host local ARM64. A reexportação da conta de destino preservou o conteúdo. Em um segundo ensaio, o mesmo volume de tarefas foi transferido com um corpo JSON de exatamente 32 MiB, completado com espaços. A prévia e a confirmação aceitaram esse corpo. Com um byte a mais, a prévia respondeu `413`.

O ensaio de recuperação usou `pg_dump` com a role dedicada e `pg_restore` em um segundo PostgreSQL 18, com o material da KEK carregado separadamente. A transferência e a restauração SQL da massa pequena levaram 174 ms. Foram verificados a revogação das sessões restauradas, o reenvelopamento de KEK, a recifragem de DEK e um novo login e uma nova gravação.
