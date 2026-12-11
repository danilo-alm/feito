# Dados de exemplo para capturas

Backups sintéticos do Feito em pt-BR e en, para capturas de tela, prévias e a landing page. O conteúdo inclui:

- **Projetos:** Casa nova, em Quadro com seis seções; Viagem a Lisboa; Trabalho; e Rotina, com tarefas que se repetem.
- **Tarefas:** subtarefas, etiquetas, prioridades, datas, horários com durações, prazos, descrições em Markdown e comentários.
- **Histórico:** dez semanas de tarefas concluídas e sessões de foco, inclusive uma em andamento.

Para carregar, use **Restaurar backup** num espaço novo (no desktop, fica em **Espaços de trabalho**) e escolha `feito-pt-BR.json` ou `feito-en.json`.

As datas são relativas a um dia, às 10:40 em `America/Sao_Paulo`. Os arquivos deste diretório usam segunda-feira, 14/12/2026. Para que Hoje e Em breve mostrem as datas de agora, gere de novo antes de capturar:

```bash
node scripts/preview-data.mjs                    # hoje
node scripts/preview-data.mjs --date 2026-12-14  # um dia fixo
```

Para que a tela corresponda aos dados, congele o relógio nesse dia às 10:40 no fuso `America/Sao_Paulo`, por exemplo com `page.clock` do Playwright. A sessão de foco em andamento começou às 10:31.

O conteúdo vem de `scripts/preview-data/backup.mjs`, que também alimenta as fotos e a demo da landing page (`apps/landing`): a demo gera as tarefas para o dia e o fuso de quem visita. O teste `apps/desktop/src/data/portability.test.ts` restaura os dois arquivos num espaço local em memória. Se o formato do backup mudar, ajuste `scripts/preview-data/backup.mjs` e gere os arquivos de novo.
