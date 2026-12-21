# Marca

Identidade visual do Feito. Os arquivos ficam em [`docs/brand/`](brand/): SVGs em `svg/` e o guia completo em `pdf/`.

- [Guia de marca](brand/pdf/guia-de-marca.pdf): paleta, tipografia, área de respiro e usos incorretos
- [Versões do logo](brand/pdf/logo-versoes.pdf)
- [Favicon e ícone do app](brand/pdf/favicon-e-icone.pdf)

## 1. Símbolo

O símbolo se chama **Visto-F**. Um visto sobe e vira a haste inclinada de um F, então concluir uma tarefa e o nome do app ficam no mesmo traço. Ele é desenhado com dois traços de 3,4 a cada 32 unidades, com pontas e juntas arredondadas.

O nome é escrito com maiúscula, porque o F do símbolo precisa ecoar no F de "Feito".

## 2. Arquivos

| Arquivo | Uso |
| --- | --- |
| `feito-horizontal.svg` | Símbolo e nome sobre fundo claro. É o uso principal. |
| `feito-horizontal-dark.svg` | Símbolo e nome sobre fundo escuro. |
| `feito-horizontal-ink.svg`, `-paper.svg` | Versão monocromática: tinta sobre fundo claro e papel sobre fundo escuro. |
| `feito-mark.svg` | Só o símbolo, sobre fundo claro. |
| `feito-mark-dark.svg` | Só o símbolo, sobre fundo escuro. |
| `feito-mark-ink.svg`, `-paper.svg` | Símbolo monocromático. |
| `feito-mark-currentcolor.svg` | Símbolo que herda a cor do texto. Use quando ele for embutido na interface. |
| `feito-mark-16.svg` | Desenho próprio para 16 px, com traço mais grosso. Use abaixo de 24 px. |
| `favicon.svg` | Favicon de 16 e 32 px: símbolo em papel sobre placa verde. |
| `app-icon-512.svg` | Ícone do PWA e da landing, com cantos de raio 112. |
| `app-icon-512-maskable.svg` | Ícone `maskable` do PWA, sem cantos, porque o sistema recorta a forma. |
| `app-icon-broto.svg`, `-dark.svg` | Ícone do desktop e do mobile, claro e escuro: o Broto atrás de uma tarefa concluída. |
| `app-icon-broto-small.svg` | O mesmo ícone redesenhado para 32 px ou menos. |
| `app-icon-broto-mono.svg` | Silhueta para o ícone temático do Android. |

Os SVGs horizontais escrevem o nome com `<text>` em Inter Tight. Eles aparecem certos no navegador quando a fonte está disponível. Para impressão, imagem ou qualquer uso fora do app, converta o texto em contornos antes.

### Ícone do desktop e do mobile

O desktop e o mobile usam o Broto, sempre sem enfeite de época. O web, o PWA e o favicon continuam com o Visto-F. No escuro, o fundo é quase preto, de `#2B2A27` a `#131210`, como nos ícones escuros da Apple.

| Sistema | Versões |
| --- | --- |
| macOS 26 ou mais novo | Clara e escura, em `Assets.car` |
| macOS até o 15, Windows e Linux | Só a clara |
| iOS | Clara, escura e monocromática |
| Android | Clara e temática (silhueta) |

Depois de mudar um dos SVGs, rode `node scripts/app-icons.mjs` no macOS, com Xcode 26 ou mais novo. O script refaz os arquivos de `apps/desktop/src-tauri/icons` e de `apps/mobile/assets`, que vão para o repositório. No mobile, o ícone novo só entra depois de refazer o projeto nativo com `expo prebuild`.

## 3. Cores

Os temas Feito Claro e Feito Escuro (`packages/ui/src/globals.css`) partem destes tons, e os neutros da interface puxam para o papel e para a noite. A marca não usa nenhuma cor nova.

| Nome | Hex | Papel |
| --- | --- | --- |
| Verde Feito | `#1E5B45` | Símbolo em fundo claro e placa dos ícones do web. Contraste de 7,2:1 sobre o papel. |
| Verde claro | `#8CD1AB` | Símbolo e texto de marca em fundo escuro. Contraste de 9,8:1 sobre a noite. |
| Verde noite | `#2F7D5A` | Folhas das ilustrações. Não é cor do símbolo. |
| Papel | `#F6F4EF` | Fundo claro e símbolo sobre a placa verde. |
| Tinta | `#2A2926` | Nome em fundo claro e versão monocromática. |
| Noite | `#1B1A18` | Fundo escuro. Sobre ele, o nome usa `#EDE9E2`. |

Vermelho, âmbar e azul são cores de prioridade e não aparecem na marca.

Na interface, o destaque verde se adapta ao fundo para manter contraste AA:

| Tema | Destaque (botões) | Texto e foco | Fundo | Texto |
| --- | --- | --- | --- | --- |
| Feito Claro | `#1E6B4E`, com texto branco | `#1E6449` | `#F6F4EF` | `#2A2926` |
| Feito Escuro | `#6CCB98`, com texto `#10241A` | `#8CD1AB` | `#1B1A18` | `#EDE9E2` |
| Feito Darker | `#3DD68C`, com texto `#05281A` | `#5EE3A1` | `#141518` | `#ECEDEF` |
| Feito Preto | `#46F29C`, com texto `#00210F` | `#46F29C` | `#000000` | `#FFFFFF` |

Feito Darker recupera a paleta fria usada pelo Feito Escuro antes dos neutros da marca.

Os temas de terceiros (Catppuccin, Nord e outros) mantêm as próprias paletas.

## 4. Tipografia

- **Inter Tight Semibold:** nome e títulos grandes, com espaçamento de −2%.
- **Inter:** toda a interface. Já é carregada pelo app.
- **Literata:** títulos e saudação da cara aconchegante, com tamanho óptico. A clássica usa Inter Tight.

## 5. Regras de uso

- **Área de respiro:** em volta do logo fica uma margem igual a x, o comprimento do braço de cima do F (cerca de um terço da altura do símbolo).
- **Tamanho mínimo:** 16 px para o símbolo e 20 px de altura para a versão horizontal.
- Não use cores de prioridade no logo.
- Não coloque o símbolo dentro de um círculo ou de outra moldura. A única placa permitida é a dos ícones do web e do PWA.
- Não use o verde `#1E5B45` sobre fundo escuro. No escuro, o símbolo é `#8CD1AB`.

## 6. Ilustrações

As telas vazias usam ilustrações pintadas à mão, com grão e textura de pincel seco. Elas ficam em `packages/ui/src/assets/empty/` e aparecem pelo componente `EmptyState` (`packages/ui/src/components/empty-state.tsx`).

| Arquivo | Assunto | Onde aparece |
| --- | --- | --- |
| `today.webp` | Caneca fumegando, caderno fechado e vaso pequeno | Hoje sem nada planejado nem atrasado |
| `inbox.webp` | Bandeja de cartas vazia com uma folha | Entrada vazia |
| `project.webp` | Vaso de barro com broto e regador | Projeto sem tarefas |
| `label.webp` | Etiqueta de papel em branco com barbante | Etiqueta sem tarefas ativas |
| `search.webp` | Lupa apoiada numa pedra | Busca e filtro sem resultados |
| `completed.webp` | Prancheta com linhas em branco e lápis | Concluídas e adiadas sem resultados |
| `sync.webp` | Avião de papel na grama | Fila de sincronização vazia, com o servidor respondendo |
| `connection.webp` | Telefone de latinha com o barbante solto na grama | Servidor sem responder, na fila (com ou sem alterações) e na abertura do web sem cópia no navegador |
| `focus.webp` | Ampulheta com a areia toda embaixo | Foco sem sessão em andamento |

### Como gerar uma nova

As ilustrações foram feitas no Gemini (Nano Banana). Gere todas na mesma conversa, para o modelo manter o traço. Para uma peça nova, anexe duas ou três das existentes como referência.

1. Envie o prompt de estilo com o assunto da primeira peça:

   ```text
   Create a small spot illustration for an empty state in a calm productivity app.

   Style: hand-painted digital illustration with visible grain and dry-brush texture, soft gouache feel, simple rounded shapes, no outlines, flat lighting with a subtle soft shadow under the object, slightly imperfect edges. Cozy, quiet, restful mood. Single centered subject with small decorative grass or leaves at the base. Generous empty space around it.

   Palette (use only these): soft mint #8CD1AB, forest green #2F7D5A, sage grey #9A968C, warm sand #D9C9A8, cream #EDE9E2, muted ochre #D8A657 as a small accent only. Mid-tone colors that read well on both a light cream background and a near-black background. No pure white, no pure black, no red, no blue.

   Background: solid flat pure magenta #FF00FF, no gradient, no texture on the background, no floor line.
   No text, no letters, no numbers, no logos, no faces, no people.
   Square 1:1.

   Subject: <assunto>
   ```

2. Para as seguintes, troque só o assunto: `Same style, same palette, same texture, same size and framing, same magenta background. Subject: <assunto>`.
3. Recorte e exporte com `uv run scripts/empty-art.py <imagem> <nome>`. O script tira o magenta, neutraliza a sobra rosada nas bordas e no vapor e salva um WebP de 480×480 na mesma escala das outras.
4. Confira a peça sobre o papel (`#F6F4EF`) e sobre a noite (`#1B1A18`) antes de usar. Se ela sumir no escuro, peça ao Gemini `slightly lighter values` só para ela.

Regras:

- Um objeto do dia a dia por tela, sem pessoas, rostos ou texto. Vermelho, âmbar forte e azul ficam de fora, porque são cores de prioridade.
- Não copie ilustrações de outros apps nem cite o estilo deles no prompt. Descreva o estilo com as palavras acima.
- A imagem é decorativa (`alt=""`). O título e o texto do `EmptyState` carregam o sentido.
