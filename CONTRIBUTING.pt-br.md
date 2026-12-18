# Como contribuir com o Feito

[English](CONTRIBUTING.md) | **Português (Brasil)**

Obrigado pelo interesse no Feito. O projeto está em beta e tem um único mantenedor, então leia este guia antes de abrir uma issue ou um pull request.

## Antes de começar

- **Bugs e ideias**: abra uma [issue](https://github.com/danilo-alm/feito/issues). Para um bug, diga o que você esperava, o que aconteceu, os passos para reproduzir, a versão e o app (web, desktop ou mobile). Para uma funcionalidade nova ou uma mudança maior, abra a issue antes e espere uma resposta antes de escrever código.
- **Problemas de segurança**: não abra issue pública. Siga a [política de segurança](SECURITY.pt-br.md).
- **Conduta**: todo mundo que participa segue o [Código de Conduta](CODE_OF_CONDUCT.pt-br.md).
- **Compatibilidade**: o Feito é feito para a versão atual. Não adicione camadas de compatibilidade, fallbacks ou opções que só existem para manter instalações antigas funcionando. Dados armazenados nunca podem se perder: migre-os.

O [AGENTS.pt-br.md](AGENTS.pt-br.md) descreve a arquitetura e as convenções de código em detalhe. Ele vale para pessoas, não só para agentes de código.

## Preparar o ambiente

Use Node.js 24 e pnpm 10. Para o app desktop, instale também Rust estável e os [pré-requisitos do Tauri](https://v2.tauri.app/start/prerequisites/). Os testes de integração precisam de PostgreSQL 18 e Garage, que o `compose.yaml` sobe.

```sh
pnpm install --frozen-lockfile
pnpm dev:desktop
```

[Operação e manutenção](docs/03-operations.md) explica o web em modo de desenvolvimento, os arquivos de ambiente e os testes. Guarde arquivos de ambiente e chaves fora do checkout, e use dados sintéticos e um banco descartável.

## Fazer uma mudança

1. Faça um fork do repositório e crie uma branch a partir da `main` atualizada, com o nome `<tipo>/<assunto>`, por exemplo `fix/offline-sync`.
2. Mantenha a mudança no escopo. Ao mudar um contrato, atualize os tipos, quem o chama, os testes e a documentação. Antes de adicionar um campo de tarefa ou um comando, leia o [guia do motor de produto](docs/07-product-engine.md).
3. Mudanças de interface valem para o web e o desktop, por um componente compartilhado em `packages/ui` sempre que possível. Confira larguras de desktop e celular, tema claro e escuro, navegação por teclado e movimento reduzido.
4. Ao corrigir um bug, adicione um teste de regressão na camada que reproduz o problema.

## Verificações

Rode as verificações ligadas à sua mudança antes de abrir o pull request:

```sh
pnpm typecheck
pnpm test
pnpm build
```

Os testes de integração, ponta a ponta e do núcleo nativo do desktop estão na [seção de testes do AGENTS.pt-br.md](AGENTS.pt-br.md#testes). A CI roda todos eles em cada pull request.

## Commits e pull requests

- Escreva as mensagens de commit no formato [Conventional Commits](https://www.conventionalcommits.org/pt-br/): `<tipo>(<escopo>): <descrição>`. `feat` é para algo novo para quem usa o app e `fix` para um comportamento corrigido; os dois aparecem no changelog. Refatorações, testes, documentação, CI e ferramentas usam `refactor`, `test`, `docs`, `ci`, `build` ou `chore`.
- Abra o pull request para a `main` com título em Conventional Commits, porque ele vira o único commit (squash) na `main`. Na descrição, diga o que mudou, por quê e como você testou, e ligue a issue com `Closes #<número>`.
- Não mude versões nem edite o `CHANGELOG.md`: o [release-please](release-please-config.json) cuida dos dois.

## Licença

Ao contribuir, você concorda que suas contribuições são licenciadas sob a [GNU General Public License v3.0](LICENSE), a mesma licença do projeto.
