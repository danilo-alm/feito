# Feito web: instalação

[English](README.md) | **Português (Brasil)**

O Feito web roda com Docker Compose a partir das imagens públicas no GitHub Container Registry. A instalação inclui o PostgreSQL 18, o Garage para os anexos e o Caddy para o HTTPS. Execute os comandos abaixo na raiz do repositório.

## Requisitos

- Docker com o plugin Docker Compose, Git e OpenSSL.
- Um host `linux/amd64`. Em hosts ARM, como Apple Silicon ou Raspberry Pi, as imagens rodam por emulação e ficam mais lentas.
- Para um servidor público: um domínio apontando para ele e as portas 80 e 443 abertas.

## Instalar

```sh
git clone https://github.com/danilo-alm/feito.git
cd feito
scripts/new-env.sh ~/.config/feito/feito.env --origin https://localhost:3000
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env up -d --wait
```

O `new-env.sh` gera senhas, segredos e as chaves de criptografia num arquivo privado fora do repositório. Em `--origin`, use o endereço HTTPS pelo qual você vai abrir o Feito: `https://localhost:3000` no seu computador ou o domínio num servidor, como `https://feito.example.org`.

O Compose sobe o banco, aplica as migrações e inicia o app atrás do Caddy:

- **Com domínio**, o Caddy emite o certificado automaticamente.
- **Em `localhost`**, o Caddy usa uma autoridade certificadora local. Para o navegador e o [Feito desktop](../desktop/README.pt-br.md) confiarem nela, exporte o certificado raiz e adicione-o às autoridades confiáveis do sistema:

  ```sh
  docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env cp caddy:/data/caddy/pki/authorities/local/root.crt ./feito-local-ca.crt
  ```

> [!IMPORTANT]
> Guarde uma cópia segura de `~/.config/feito/feito.env` e reutilize-a em todas as atualizações. Sem as chaves dele, um backup do banco não pode ser decifrado.

## Criar a primeira conta

O cadastro é fechado, então as contas são criadas pela linha de comando. O comando pede uma senha provisória, que o Feito pede para trocar no primeiro acesso. Idioma, fuso e nome são escolhidos no app.

```sh
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm cli pnpm admin account:create --email voce@example.org
```

Os outros comandos de conta rodam do mesmo jeito: `account:list` não recebe opção, e `account:reset-password`, `account:revoke-sessions`, `account:disable` e `account:enable` recebem `--email`.

Depois, abra o endereço configurado no navegador.

## Administrar pelo app

Para cuidar das contas sem o terminal, permita que a sua conta administre a instalação:

```sh
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm cli pnpm admin account:grant-admin --email voce@example.org
```

Depois, escolha **Administração** no menu do seu nome, no site ou no app de computador. Ela pede a sua senha e fica aberta por 15 minutos. Lá você pode:

- convidar pessoas com um link de uso único e criar links para redefinir senhas. O Feito não envia e-mail: você entrega o link;
- limitar anexos, espaço, MCP e links públicos, por grupo ou em uma conta;
- desativar ou excluir contas, e ver o que foi feito e o estado do servidor.

Você vê o e-mail, o último acesso e o espaço usado de cada conta, nunca as tarefas. `account:revoke-admin` retira a permissão.

## Anexos

Os anexos ficam guardados, cifrados, em um contêiner do [Garage](https://garagehq.deuxfleurs.fr/) que só a rede interna alcança. O `new-env.sh` já grava as credenciais. Cada arquivo pode ter até 50 MiB por padrão (`ATTACHMENT_MAX_BYTES`, em bytes, até 200 MiB).

O backup em JSON que você exporta pelo app não inclui os anexos. O backup do servidor, abaixo, inclui.

## Backup do servidor

O serviço opcional `backup` copia uma vez por dia o banco inteiro, de todas as contas, e todos os anexos para um bucket do Cloudflare R2. O dump do banco vai para um repositório Restic cifrado, e os anexos, já cifrados pelo app, são espelhados como estão. A restauração traz de volta a instalação inteira, nunca uma conta isolada.

O backup guarda identidades, hashes de senha e as chaves de dados encapsuladas, mas não as chaves que as abrem. Guarde o arquivo de ambiente, com as chaves `DATA_KEK_*` e a `RESTIC_PASSWORD`, fora deste host e fora do bucket de backup: sem eles, o backup não pode ser decifrado.

### Ativar

1. No painel da Cloudflare, crie um bucket R2, por exemplo `feito-backup`. Em **Settings → Object lifecycle rules**, acrescente uma regra que apague os objetos com prefixo `attachments/deleted/` depois de 45 dias. O prazo conta a partir da exclusão e precisa passar da idade do snapshot mais antigo, 31 dias com a retenção padrão, porque esse snapshot ainda cita os anexos excluídos depois dele. Se aumentar a retenção, aumente a regra na mesma medida.
2. Em **R2 → Manage API tokens**, crie um token com **Object Read & Write** restrito a esse bucket. Copie o Access Key ID e o Secret Access Key. A URL do bucket fica em **Settings** do bucket, em **S3 API**.
3. No arquivo de ambiente, acrescente `COMPOSE_PROFILES=backup` e preencha `BACKUP_S3_URL`, `BACKUP_S3_ACCESS_KEY` e `BACKUP_S3_SECRET_KEY`.
4. Registre no Garage a chave de leitura do backup. O Garage guarda as chaves nos próprios metadados, então repita este passo depois de restaurar em volumes novos.

   ```sh
   set -a; . ~/.config/feito/feito.env; set +a
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec garage \
     /garage key import --yes -n backup "$GARAGE_BACKUP_ACCESS_KEY" "$GARAGE_BACKUP_SECRET_KEY"
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec garage \
     /garage bucket allow --read feito-attachments --key backup
   ```

5. Suba os serviços. O primeiro backup roda assim que o serviço inicia, e os seguintes em `BACKUP_TIME` (`03:00` UTC por padrão; use `BACKUP_TZ` para outro fuso).

   ```sh
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env up -d --wait --remove-orphans
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env logs -f backup
   ```

Por padrão, ficam 7 snapshots diários, 4 semanais e 2 mensais (`BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY`). O R2 não cobra a transferência de saída, e os primeiros 10 GB armazenados por mês são gratuitos ([preços do R2](https://developers.cloudflare.com/r2/pricing/)). O token do R2 fica no host, então quem obtiver o host pode apagar o bucket: para se proteger disso, mantenha também uma cópia que o host não alcance.

### Acompanhar

O serviço fica `unhealthy` quando o último backup concluído tem mais de 26 horas, o que `docker compose ps` mostra. Uma falha aparece no log e é repetida no próximo horário. Para executar ou consultar um backup agora:

```sh
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec backup feito-backup run
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec backup feito-backup snapshots
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec backup feito-backup check
```

Para ser avisado quando um backup falhar ou deixar de rodar, crie um monitor no [healthchecks.io](https://healthchecks.io/) ou um monitor **Push** no Uptime Kuma, preencha `BACKUP_PING_URL` com a URL dele e rode `up -d` de novo. Uma URL sem query string segue o formato do healthchecks.io, com `/start` e `/fail`. Uma URL com query string, como a do Uptime Kuma, só é chamada no sucesso, então use no monitor um intervalo um pouco maior que 24 horas.

### Restaurar

A restauração parte de uma instalação com volumes vazios, antes do primeiro `up`, e usa o mesmo arquivo de ambiente, com as chaves da época do snapshot. Ela recusa um banco que já tenha tabelas do Feito ou um bucket de anexos com objetos.

```sh
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm backup-restore snapshots
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm backup-restore restore latest
```

Em vez de `latest`, você pode informar o ID de um snapshot da lista. O comando restaura o banco e os anexos e encerra todas as sessões, então todos entram de novo. Depois:

1. Repita o passo 4 de [Ativar](#ativar) e rode `up -d --wait`.
2. Confirme que consegue entrar, ler e gravar antes de abrir o acesso. Se o snapshot for anterior a dados gravados depois com as mesmas chaves, [rotacione as chaves](#rotação-de-chaves) **antes de voltar a gravar**.

Um anexo criado e excluído nos poucos segundos entre o dump do banco e a cópia dos arquivos fica na lista sem o arquivo.

## Acesso ao banco

O PostgreSQL é publicado só no loopback do servidor, em `127.0.0.1:5434`: dá para acessá-lo de dentro do servidor, ou de outra máquina por um túnel SSH, nunca direto pela rede. Defina `POSTGRES_HOST_PORT` no arquivo de ambiente se a 5434 estiver em uso.

```sh
ssh -N -L 5434:127.0.0.1:5434 usuario@servidor
```

Depois, conecte o cliente em `127.0.0.1:5434`, banco `feito`, usuário `postgres`, com a `POSTGRES_BOOTSTRAP_PASSWORD` do arquivo de ambiente. É um superusuário; o conteúdo das tarefas continua cifrado no banco.

## Métricas

Para coletar métricas com um Prometheus no mesmo host:

1. Crie a rede Docker que o Prometheus também usa, se ainda não existir: `docker network create metrics`. Para outro nome, defina `FEITO_METRICS_NETWORK`.
2. No arquivo de ambiente, acrescente `metrics` a `COMPOSE_PROFILES`, por exemplo `COMPOSE_PROFILES=backup,metrics`. O `new-env.sh` já grava `POSTGRES_MONITORING_PASSWORD`.
3. Rode `up -d --wait` de novo. No Prometheus, um job por caminho, todos no alvo `feito-metrics:9100`:

   ```yaml
   - job_name: feito-app
     metrics_path: /app
     static_configs: [{ targets: ["feito-metrics:9100"] }]
   ```

   Repita com `/caddy`, `/garage` e `/postgres`.

Nenhuma porta de métricas é publicada no host, e os labels não carregam ids, textos de busca nem conteúdo das contas.

## Rotação de chaves

Os dados de tarefas são cifrados com uma chave de dados por conta, que é encapsulada pela chave em `DATA_KEK_V1`. Para rotacioná-las:

1. Faça um [backup](#backup-do-servidor). No arquivo de ambiente, acrescente uma chave nova, `DATA_KEK_V2=` seguido da saída de `openssl rand -base64 32`, defina `DATA_KEK_ACTIVE_VERSION=2` e mantenha `DATA_KEK_V1`. Depois rode `up -d --wait`. São aceitas até `DATA_KEK_V3`.
2. Na primeira vez, crie o papel do banco que rotaciona as chaves e defina a senha dele no prompt:

   ```sh
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec -T postgres psql -U postgres -d feito < scripts/postgres-maintenance.sql
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec postgres psql -U postgres -d feito -c "CREATE ROLE feito_rotation LOGIN IN ROLE feito_keys"
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec postgres psql -U postgres -d feito -c "\password feito_rotation"
   ```

   Depois, acrescente ao arquivo de ambiente `KEY_MAINTENANCE_DATABASE_URL=postgresql://feito_rotation:SENHA@postgres:5432/feito`, com essa senha.
3. Liste o ID de cada conta:

   ```sh
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec postgres psql -U postgres -d feito -c 'SELECT email, tenant_id FROM identity."user"'
   ```

4. Para cada conta, defina `TENANT_ID` e rode:

   ```sh
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm cli pnpm keys kek:rewrap --tenant "$TENANT_ID"
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm cli pnpm keys dek:activate --tenant "$TENANT_ID"
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm cli pnpm keys dek:rekey --tenant "$TENANT_ID"
   ```

O `kek:rewrap` reencapsula as chaves de dados com a chave nova, o `dek:activate` cria uma chave de dados nova e o `dek:rekey` cifra os registros de novo com ela. Rode `kek:rewrap` ou `dek:rekey` outra vez para retomar um lote interrompido. Guarde as chaves antigas enquanto guardar snapshots que dependam delas.

## Atualizar e parar

Antes de atualizar, confira que há um [backup](#acompanhar) recente. Depois:

```sh
git pull
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env pull
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env up -d --wait --remove-orphans
```

Para parar sem apagar os dados, rode o mesmo comando com `down`.
