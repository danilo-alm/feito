# Política de segurança

[English](SECURITY.md) | **Português (Brasil)**

## Versões com suporte

O Feito está em beta. As correções de segurança saem apenas na [release mais recente](https://github.com/danilo-alm/feito/releases), para o app web, os apps desktop e mobile e as imagens Docker. Confirme que o problema ainda acontece na release mais recente antes de relatar.

## Como relatar uma vulnerabilidade

Não abra issue, discussão ou pull request público para uma vulnerabilidade. Relate de forma privada pelo formulário de [relato privado de vulnerabilidade](https://github.com/danilo-alm/feito/security/advisories/new) do GitHub.

Inclua no relato:

- a parte afetada: app web, API, app desktop, app mobile, imagens Docker, backup ou CI;
- a versão ou o commit;
- os passos para reproduzir, ou uma prova de conceito;
- o impacto esperado, como dados expostos entre contas ou autenticação contornada.

Use apenas dados sintéticos. Nunca envie tarefas reais, senhas, chaves ou arquivos de ambiente.

## O que esperar

O mantenedor procura responder em até 14 dias, mantém você informado enquanto prepara a correção e dá o crédito no aviso publicado, a menos que você prefira o contrário. Não divulgue o problema publicamente antes de existir uma release corrigida.

## Escopo

Relatos são especialmente bem-vindos sobre isolamento de contas e tenants, autenticação e sessões, cifragem em envelope e uso de chaves, links públicos de compartilhamento, sincronização entre os apps e um servidor, armazenamento de anexos e dados locais no desktop e no mobile.

Fora do escopo: instalações que contrariam a configuração documentada (por exemplo, segredos guardados dentro do checkout ou o app servido sem HTTPS) e vulnerabilidades em dependências que não podem ser exploradas pelo Feito. Relate essas ao projeto da própria dependência.
