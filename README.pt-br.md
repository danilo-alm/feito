# Feito

[English](README.md) | **Português (Brasil)**

Feito é um app de tarefas pessoais que você hospeda na sua máquina ou no seu servidor. Capture tarefas na Caixa de entrada, planeje o que fazer em Hoje e Em breve e organize seus projetos em listas ou painéis. O app oferece subtarefas, etiquetas, prioridades e recorrência, além de importação do Todoist e exportação de dados. Os dados de tarefas e projetos são armazenados cifrados. A interface segue o idioma do navegador ou do sistema, usa inglês quando ele não é oferecido e pode ser trocada nos Ajustes.

> _Captura de tela em breve._

## Como usar

- **[Web](apps/web/README.pt-br.md)**: instale no seu computador ou servidor com Docker Compose e acesse pelo navegador, inclusive no celular.
- **[Desktop](apps/desktop/README.pt-br.md)**: baixe o instalador para macOS, Windows ou Linux. Funciona sozinho, com as tarefas neste computador, ou sincroniza com uma instalação web.

## Desenvolvimento

Use Node.js 24 e pnpm 10. Para o desktop, instale também Rust estável e os [pré-requisitos do Tauri](https://v2.tauri.app/start/prerequisites/).

```sh
pnpm install --frozen-lockfile
pnpm dev:desktop
```

Na raiz do repositório, rode `pnpm dev:landing` e acesse a landing page em [http://127.0.0.1:1440](http://127.0.0.1:1440). O [guia da landing page](apps/landing/README.md) explica como gerar as capturas do app e testar a build de produção.

`pnpm typecheck`, `pnpm test` e `pnpm build` verificam os dois apps. O web em modo de desenvolvimento, os testes e as releases estão em [Operação e manutenção](docs/03-operations.md).

## Documentação

- [Operação e manutenção](docs/03-operations.md)
- [Arquitetura](docs/01-architecture-and-stack.md)
- [API](docs/02-backend-endpoints.md)
- [Movimento e interação](docs/04-motion-and-interaction.md)
- [Marca](docs/05-brand.md)
- [Armazenamento local e sincronização](docs/06-local-first-and-sync.md)
- [Motor de produto: campos e comandos novos](docs/07-product-engine.md)

## Como contribuir

Leia o [guia de contribuição](CONTRIBUTING.pt-br.md) antes de abrir uma issue ou um pull request. Todo mundo que participa segue o [Código de Conduta](CODE_OF_CONDUCT.pt-br.md).

## Segurança

Relate vulnerabilidades de forma privada, como descreve a [política de segurança](SECURITY.pt-br.md). Não abra issue pública.

## Licença

O Feito é software livre sob a [GNU General Public License v3.0](LICENSE).
