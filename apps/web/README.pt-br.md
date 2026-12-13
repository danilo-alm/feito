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

Depois, abra o endereço configurado no navegador.

## Uso no navegador

Na tela **Entrar**, entre na sua conta ou escolha **Usar neste navegador, sem conta**, um espaço separado guardado só neste navegador. O navegador mantém uma cópia das tarefas e das alterações pendentes, que sincronizam quando a conexão volta. Depois que **Ajustes → Acesso offline** indicar que a preparação terminou, o Feito abre sem conexão. **Sair** apaga a cópia dessa conta do navegador.

A interface segue o idioma do navegador e usa inglês quando ele não é oferecido; para trocar, vá em **Ajustes → Aparência → Idioma**. As descrições das tarefas aceitam Markdown. Use **Ajustes → Dados** para exportar um backup do espaço aberto.

## Anexos

Os anexos ficam guardados, cifrados, em um contêiner do [Garage](https://garagehq.deuxfleurs.fr/) que só a rede interna alcança. O `new-env.sh` já grava as credenciais. Cada arquivo pode ter até 50 MiB por padrão (`ATTACHMENT_MAX_BYTES`, em bytes, até 200 MiB).

Os anexos não entram no backup em JSON, nas cópias offline nem na sincronização do desktop. O backup do servidor, abaixo, inclui os anexos.

## Backup do servidor

O serviço opcional `backup` copia uma vez por dia o banco inteiro, de todas as contas, e todos os anexos para um bucket do Cloudflare R2. O dump do banco vai para um repositório Restic cifrado, e os anexos, já cifrados pelo app, são espelhados como estão. A restauração traz de volta a instalação inteira, nunca uma conta isolada. Para ligar, crie o bucket e um token do R2, acrescente `COMPOSE_PROFILES=backup` e as variáveis `BACKUP_S3_*` ao arquivo de ambiente e siga [Backup no Cloudflare R2](../../docs/03-operations.md#backup-no-cloudflare-r2). A mesma seção explica como restaurar e como atualizar uma instalação existente.

Para coletar métricas com um Prometheus no mesmo host, acrescente `metrics` a `COMPOSE_PROFILES` e siga [Métricas para o Prometheus](../../docs/03-operations.md#métricas-para-o-prometheus).

## Atualizar e parar

Antes de atualizar, confira que há um [backup](../../docs/03-operations.md#backup-no-cloudflare-r2) recente, por exemplo com `docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec backup feito-backup run`. Depois:

```sh
git pull
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env pull
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env up -d --wait --remove-orphans
```

Para parar sem apagar os dados, rode o mesmo comando com `down`. Rotação de chaves, o cache de leituras e outras operações da CLI estão em [Operação e manutenção](../../docs/03-operations.md).
