# Feito

[English](README.md) | **Português (Brasil)**

Feito é um app de tarefas pessoais que você hospeda na sua máquina ou no seu servidor. Conheça em [getfeito.app](https://getfeito.app).

![Feito em tema escuro com o projeto New home na visualização em quadro](docs/feito-board.png)

## Recursos

- **Planeje o dia**: capture tarefas na Caixa de entrada e trabalhe a partir de Hoje e Em breve.
- **Organize**: projetos em Lista, Painel, Calendário e Tabela, com seções, subtarefas, etiquetas, prioridades, recorrência e busca.
- **Guarde os detalhes**: descrições em Markdown, comentários e anexos, incluindo arquivos, fotos e áudios gravados.
- **Foque**: sessões de Pomodoro ligadas às tarefas, com o mesmo cronômetro em todos os aparelhos de uma conta sincronizada.
- **Compartilhe**: um link público, somente para leitura, de um projeto.
- **Trabalhe offline**: no navegador e no desktop, com um servidor ou num espaço sem conta.
- **Conecte assistentes**: Claude Code, Claude Desktop, Codex e outros clientes MCP podem consultar e atualizar suas tarefas.
- **Leve seus dados**: importe do Todoist e exporte ou restaure backups.
- **Deixe com a sua cara**: temas claros e escuros, estilo aconchegante ou clássico e interface em português (do Brasil e de Portugal), inglês, espanhol, francês, italiano ou alemão.

O cadastro é fechado, cada conta é isolada e os dados de tarefas e projetos são armazenados cifrados.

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

`pnpm typecheck`, `pnpm test` e `pnpm build` verificam os dois apps. As [orientações para agentes](AGENTS.pt-br.md) descrevem a estrutura do projeto, os outros comandos e as convenções.

## Licença

[GNU Affero General Public License v3.0 (AGPL-3.0-only)](LICENSE).

O Feito inclui uma [permissão adicional para a App Store e o Google Play](COPYING.stores). Ao enviar uma [contribuição](CONTRIBUTING.md), você concede a mesma permissão nos termos da seção 7 da AGPLv3.
