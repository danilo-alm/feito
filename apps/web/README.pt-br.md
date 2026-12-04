# Feito web: instalação

[English](README.md) | **Português (Brasil)**

O Feito web roda com Docker Compose a partir das imagens públicas no GitHub Container Registry. Os dois caminhos incluem o PostgreSQL. Escolha um:

| Caminho | Quando usar | O que você precisa |
| --- | --- | --- |
| [A. Caddy](#a-caddy) | Testar no seu computador ou publicar num servidor com IP público | Portas 80 e 443 abertas, se for publicar |
| [B. Cloudflare Tunnel](#b-cloudflare-tunnel) | Servidor sem portas abertas | Domínio na Cloudflare |

Os comandos abaixo funcionam em Bash, Zsh e Fish e devem ser executados na raiz do repositório.

## Uso no navegador

A interface abre no idioma do seu navegador quando o Feito o oferece ou, se não, em inglês. Um espaço local novo também usa esse idioma e, se o seu não estiver disponível, pede que você escolha um (fechar a lista escolhe inglês). O fuso horário vem do aparelho. Uma conta no servidor abre no idioma e no fuso horário definidos ao criá-la. Para trocar, vá em **Ajustes → Aparência → Idioma**. Idiomas escolhidos anteriormente são preservados.

As descrições das tarefas aceitam Markdown: títulos, negrito, itálico, listas, links, citações, código e tabelas. Clique na descrição para editar a fonte; ao sair do campo, o texto volta a aparecer formatado. No detalhe, a descrição é salva ao sair do campo; na criação e na edição em linha, confirme o formulário. Listas com caixas de seleção são exibidas como parte do texto; clique na descrição para alterar seus marcadores. A formatação também aparece no desktop e nos detalhes de projetos compartilhados.

Na tela **Entrar**, escolha **Usar neste navegador, sem conta** ou entre na sua conta Feito. O espaço sem conta fica separado da cópia sincronizada da conta. Depois que **Ajustes → Acesso offline** indicar que a preparação terminou, o Feito pode ser reaberto sem conexão. A preparação inicial usa a rede e funciona no build de produção.

O navegador guarda a cópia e as alterações pendentes no SQLite em OPFS. A primeira abertura na mesma origem copia o espaço anterior e sua fila do IndexedDB para o SQLite. Na conta, as alterações sincronizam quando a conexão volta. A sessão expirada pede um novo login e preserva a fila. A ação **Sair** apaga a cópia dessa conta e pede confirmação se houver pendências. Use **Ajustes → Dados** para exportar um backup do espaço aberto. [Implementação dos espaços no navegador](../../docs/06-browser-local-first-implementation.md#implementa%C3%A7%C3%A3o).

## Requisitos

- Docker com o plugin Docker Compose, Git e OpenSSL.
- Um host `linux/amd64`. Em hosts ARM, como Apple Silicon ou Raspberry Pi, as imagens rodam por emulação e ficam mais lentas.

## Baixar e configurar

```sh
git clone https://github.com/danilo-alm/feito.git
cd feito
```

O script `new-env.sh` gera senhas, segredos e as chaves de criptografia num arquivo privado fora do repositório. Informe o endereço HTTPS pelo qual você vai abrir o Feito:

- No seu computador: `https://localhost:3000`.
- Num servidor: o domínio, por exemplo `https://feito.example.org`.

O arquivo gerado vem com `FEITO_PRODUCT_CACHE_MODE=single-process`, que ativa o cache em RAM para Hoje, Em breve e projetos em instalações com um único processo do Feito. Se mais de um processo atende à instalação ou grava dados do Feito, use `FEITO_PRODUCT_CACHE_MODE=revision`. Para ativar o cache em uma instalação existente de processo único, adicione `FEITO_PRODUCT_CACHE_MODE=single-process` ao arquivo de ambiente e repita o comando `up -d --wait` do caminho escolhido. As condições de operação e o procedimento após alterações administrativas estão no [guia do cache](../../docs/03-operations.md#cache-interno-de-leituras-do-produto).

> [!IMPORTANT]
> Guarde uma cópia segura de `~/.config/feito/feito.env`. Sem as chaves desse arquivo, um backup do banco não pode ser decifrado. Reutilize o mesmo arquivo em todas as atualizações.

## A. Caddy

```sh
scripts/new-env.sh ~/.config/feito/feito.env --origin https://localhost:3000
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env up -d --wait
```

O Compose sobe o PostgreSQL 18, aplica as migrações e coloca o Caddy na frente do app para cuidar do HTTPS.

- **Com domínio**: aponte o DNS para o servidor e deixe as portas 80 e 443 acessíveis. O Caddy emite o certificado automaticamente.
- **Em `localhost`**: o Caddy usa uma autoridade certificadora local. Para o navegador e o [Feito desktop](../desktop/README.pt-br.md) confiarem nela, exporte o certificado raiz e adicione-o às autoridades confiáveis do sistema:

  ```sh
  docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env cp caddy:/data/caddy/pki/authorities/local/root.crt ./feito-local-ca.crt
  ```

Siga para [Criar a primeira conta](#criar-a-primeira-conta).

## B. Cloudflare Tunnel

Este caminho sobe os mesmos serviços do caminho A, incluindo o PostgreSQL 18 no Docker, com o `cloudflared` no lugar do Caddy. Ele leva o tráfego da Cloudflare até o app, e nenhum contêiner publica portas.

**Gerar a configuração** com o domínio público:

```sh
scripts/new-env.sh ~/.config/feito/feito.env --origin https://feito.example.org
```

**Token do túnel.** No painel Zero Trust da Cloudflare, abra **Networks → Tunnels**, escolha o túnel e copie o valor após `--token` no comando de instalação do conector.

```sh
printf 'CLOUDFLARE_TUNNEL_TOKEN=%s\n' 'COLE_O_TOKEN' >> ~/.config/feito/feito.env
```

Em **Public Hostname**, aponte o domínio para o serviço `HTTP` com URL `app:3000`. Mantenha só este conector no túnel e ative **Always Use HTTPS** na zona.

**Subir o app.**

```sh
docker compose -f compose.prod.tunnel.yaml --env-file ~/.config/feito/feito.env up -d --wait --remove-orphans
```

Para confirmar o acesso público, `curl -sS https://feito.example.org/api/health` deve retornar `{"status":"ok"}`. O diagnóstico de erros `502` está em [Operação](../../docs/03-operations.md#produção-com-cloudflare-tunnel).

## Criar a primeira conta

O cadastro é fechado: cada conta é criada pela linha de comando. Use o mesmo arquivo Compose do caminho escolhido. O comando pede uma senha provisória, e o Feito solicita a troca no primeiro acesso.

```sh
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm cli pnpm admin account:create --email voce@example.org
```

O comando também pergunta o idioma e o fuso horário da conta. Digite para filtrar a lista, mova com as setas e confirme com Enter. Para pular as listas, informe os dois, como em `--language pt-BR --timezone America/Sao_Paulo`.

No caminho B, troque `compose.prod.yaml` por `compose.prod.tunnel.yaml` neste e nos próximos comandos. Depois, abra o endereço configurado no navegador.

## Anexos

Os anexos das tarefas ficam guardados, cifrados, em um contêiner do [Garage](https://garagehq.deuxfleurs.fr/) que só a rede interna alcança. Ele é obrigatório, e o `new-env.sh` já grava as credenciais. Se o seu arquivo de ambiente não as tem, [acrescente-as](../../docs/03-operations.md#anexos-no-garage) antes de atualizar. Cada arquivo pode ter até 50 MiB por padrão (`ATTACHMENT_MAX_BYTES`, em bytes, até 200 MiB).

Os anexos não entram no backup em JSON, nas cópias offline, na sincronização do desktop, nos links públicos nem nas tarefas duplicadas. Faça o backup dos volumes do Garage [junto com o banco](../../docs/03-operations.md#backup-dos-anexos).

## Atualizar e parar

Antes de atualizar, faça um [backup](../../docs/03-operations.md#backup-e-restauração-isolada). Para baixar as imagens novas e reiniciar, atualize o repositório e repita o `up`:

```sh
git pull
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env pull
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env up -d --wait --remove-orphans
```

Para parar sem apagar os dados, use `down` no lugar de `up -d --wait`. Rotação de chaves, outras operações da CLI e a execução sem Docker estão em [Operação e manutenção](../../docs/03-operations.md).
