# Guia de endpoints do backend

Contrato HTTP proposto em 17 de novembro de 2026 para o MVP descrito em [Arquitetura e stack](01-architecture-and-stack.md). Este guia orienta quem vai implementar o backend. A interface web será construída depois, consumindo exatamente este contrato. As telas de referência estão no design do MVP (Hoje, Em breve, Caixa de entrada, Projeto em Lista e Painel, Detalhe, Criação rápida, Busca, Ajustes e Entrar).

**Decisão.** Todas as leituras interativas e mutações são expostas por Route Handlers JSON em `/api/v1`, no mesmo deploy Next.js. Isso substitui o uso de Server Actions previsto antes e permite desenvolver e testar o backend sem a interface. Os Route Handlers continuam finos: validam a entrada com Zod, resolvem sessão e tenant e chamam os casos de uso em `src/server/services`. Server Components podem chamar os mesmos casos de uso diretamente na carga inicial, desde que devolvam os mesmos DTOs.

## 1. Convenções

| Tema | Regra |
| --- | --- |
| Base e formato | Prefixo `/api/v1`. Corpo e resposta em JSON UTF-8 com chaves em `camelCase`. Exceções: download da exportação e corpo bruto da importação. |
| Autenticação | Cookie de sessão com JWT de 15 minutos e token de renovação rotativo de 14 dias, atualizado por Set-Cookie nas respostas privadas (`HttpOnly`, `Secure`, `SameSite=Lax`). Exigem sessão válida e conta ativa as rotas privadas. `POST /auth/login`, `GET /api/health`, `GET /api/health/live` e `GET /api/v1/public/projects/{token}` aceitam acesso sem sessão. Rotas privadas sem sessão devolvem `401 UNAUTHENTICATED`. |
| Identidade vinculada | Em requisições com sessão, o cabeçalho opcional `X-Feito-Account` informa o ID esperado da conta. Se o cookie autenticar uma conta diferente, a requisição recebe `409 DESKTOP_ACCOUNT_CHANGED`. |
| Senha provisória | Enquanto a conta tiver `mustChangePassword`, só respondem `GET /auth/session`, `GET /me`, `POST /auth/password` e `POST /auth/logout`. As demais devolvem `403 PASSWORD_CHANGE_REQUIRED`. |
| Origem | Métodos que alteram estado (`POST`, `PATCH`, `PUT`, `DELETE`) exigem `Origin` igual à origem configurada da instalação. Caso contrário: `403 FORBIDDEN_ORIGIN`. |
| Tenant | As rotas privadas obtêm o tenant da sessão. A leitura pública resolve o tenant e o projeto pelo token do compartilhamento. IDs de outra conta, inexistentes ou de entidades excluídas respondem `404 NOT_FOUND`, sem distinguir os casos. |
| Cache | Todas as respostas usam `Cache-Control: private, no-store`. Nenhum conteúdo pessoal vai para query string: busca e filtros usam corpo `POST`. |
| IDs | UUIDs opacos gerados pelo servidor. O cliente só gera `operationId` da importação. |
| Concorrência | Cada entidade editável tem `revision` inteiro. Mutações recebem a `revision` observada. Divergência: `409 REVISION_CONFLICT` com o estado atual em `error.details.current`. |
| Datas | Data civil `YYYY-MM-DD`, horário local `HH:mm` no fuso do perfil e instantes em ISO 8601 UTC (`2026-11-17T12:30:00Z`). O servidor calcula o dia de referência; respostas de agenda e listas incluem `referenceDate`. |
| Prioridade | Inteiro `1` a `4`. `1` é a mais alta; `4` é o padrão e significa sem prioridade. |
| Texto | Títulos passam por `trim` e não podem ficar vazios. Descrição é texto simples com várias linhas, sem HTML. Limites sugeridos: título até 500 caracteres, descrição até 10 000, nomes de projeto, seção e etiqueta até 120. |
| Listas longas | Busca e listas transversais paginam por `cursor` opaco e `limit` (padrão 50, máximo 200). Listas de projeto e agenda respondem completas. |
| Logs | Registrar rota, operação, duração, contagens e código de erro. Nunca registrar corpo, títulos, descrições, e-mail, cookies, tokens ou arquivos. |

### Formato de erro

```json
{
  "error": {
    "code": "INVALID_PARENT",
    "message": "Uma tarefa não pode ficar abaixo de uma de suas subtarefas.",
    "details": {}
  }
}
```

`message` é um texto curto em português que a interface pode exibir. A interface decide pelo `code`.

| HTTP | `code` | Quando |
| --- | --- | --- |
| 400 | `MALFORMED_REQUEST` | JSON inválido ou corpo ausente. |
| 401 | `UNAUTHENTICATED` | Sessão ausente, expirada ou revogada. |
| 401 | `INVALID_CREDENTIALS` | Login recusado, inclusive conta desativada. Mensagem sempre genérica. |
| 403 | `INVALID_CREDENTIALS` | Senha errada ao abrir a administração. Não é `401`, que os clientes tratam como fim da sessão. |
| 403 | `PASSWORD_CHANGE_REQUIRED` | Conta com senha provisória. |
| 403 | `ADMIN_REQUIRED` / `ADMIN_LOCKED` | A conta não administra a instalação, ou precisa confirmar a senha de novo. |
| 403 | `ATTACHMENTS_DISABLED` / `PUBLIC_LINKS_DISABLED` / `MCP_DISABLED` | Recurso desligado nos [limites da conta](#316-administração). |
| 403 | `FORBIDDEN_ORIGIN` | Mutação sem a origem esperada. |
| 404 | `NOT_FOUND` | Entidade inexistente ou de outro tenant. |
| 409 | `REVISION_CONFLICT` | Revisão desatualizada. |
| 409 | `TASK_COMPLETED` | Edição ou movimento de tarefa concluída sem reabrir. |
| 409 | `PROJECT_ARCHIVED` | Mutação em projeto arquivado ou em suas seções e tarefas. |
| 409 | `PROJECT_NOT_EMPTY` | Exclusão de projeto com tarefas abertas sem `withTasks=true`. |
| 409 | `HAS_ACTIVE_CHILDREN` | Conclusão de uma tarefa com descendentes ativos sem `includeChildren`. |
| 409 | `HAS_CHILDREN` | Exclusão de pai sem `withChildren=true`. |
| 409 | `SORT_NOT_MANUAL` | Reordenação por posição com o projeto em ordenação automática. |
| 409 | `OCCURRENCE_STALE` | Conclusão recorrente com `occurrenceId` que não é o aberto e não foi registrado. |
| 409 | `LABEL_EXISTS` | Nome de etiqueta já usado na conta. |
| 409 | `LAST_ADMIN` | A ação deixaria a instalação sem ninguém que administre. |
| 409 | `EMAIL_TAKEN` / `INVITE_EXISTS` / `GROUP_NAME_TAKEN` | Já existe conta, convite ou grupo com esse valor. |
| 409 | `ACCOUNT_DISABLED` / `DEFAULT_GROUP` | Link de senha para conta desativada, ou exclusão do grupo das contas novas. |
| 410 | `LINK_EXPIRED` | Convite ou link de senha usado, cancelado, vencido ou inexistente. |
| 410 | `PREVIEW_EXPIRED` | Token de prévia da importação vencido. |
| 413 | `PAYLOAD_TOO_LARGE` | Arquivo ou corpo acima do limite configurado. |
| 422 | `VALIDATION_FAILED` | Campos inválidos. `details.fieldErrors` traz `{ campo: mensagem }`. |
| 422 | `INVALID_PARENT` | O pai está concluído, é recorrente, pertence a outro projeto ou criaria um ciclo. |
| 422 | `MUST_PROMOTE_FIRST` | Subtarefa enviada para outro projeto ou para um novo pai em outra seção sem antes virar tarefa raiz. |
| 422 | `INVALID_ANCHOR` | `beforeId` ou `afterId` fora do grupo de destino. |
| 422 | `RECURRENCE_NOT_ALLOWED` | Recorrência em subtarefa ou em tarefa com filhos. |
| 422 | `INBOX_PROTECTED` | Renomear, arquivar ou excluir a Caixa de entrada, ou criar seção nela. |
| 422 | `WEAK_PASSWORD` | Senha fora da política de 5 a 128 caracteres. |
| 422 | `IMPORT_INVALID` | Arquivo com erros de validação. `details.errors` lista os caminhos. |
| 429 | `RATE_LIMITED` | Excesso de tentativas ou de logins simultâneos. Enviar `Retry-After`. |
| 400 / 408 | `UPLOAD_INTERRUPTED` / `UPLOAD_TIMEOUT` | O envio de um anexo não chegou completo ou demorou demais. |
| 409 | `ATTACHMENT_ID_CONFLICT` | `X-Attachment-Id` já usado em outra tarefa. |
| 411 | `LENGTH_REQUIRED` | Envio de anexo sem `Content-Length`. |
| 413 | `ATTACHMENT_TOO_LARGE` | Anexo acima do limite. `details.maxBytes` traz o limite. |
| 413 | `ATTACHMENT_STORAGE_FULL` | O anexo não cabe no espaço da conta. |
| 416 | `RANGE_NOT_SATISFIABLE` | Intervalo fora do anexo. |
| 422 | `ATTACHMENT_LIMIT` | A tarefa já tem 50 anexos. |
| 500 | `INTERNAL_ERROR` | Falha inesperada. Mensagem genérica, sem detalhes internos. |
| 503 | `ADMIN_UNAVAILABLE` | O servidor não tem a credencial da administração. |
| 503 | `ATTACHMENTS_UNAVAILABLE` | O storage de anexos não responde. |
| 503 | `SERVICE_UNAVAILABLE` | O banco de identidade ou de domínio está indisponível na checagem de saúde. |

## 2. Objetos de resposta

```ts
type Priority = 1 | 2 | 3 | 4;
type Frequency = "daily" | "weekly" | "weekdays" | "monthly" | "yearly";
type RecurrenceOptions = {
  interval?: number;                 // 1 a 999, padrão 1
  basis?: "scheduled" | "completion"; // padrão "scheduled"
  endsAtDeadline?: boolean;          // encerra a série no prazo, inclusive
};

// Linha da Lista, cartão do Painel e item de agenda ou busca
type TaskItem = {
  id: string;
  revision: number;
  title: string;
  descriptionExcerpt: string | null; // primeira linha não vazia, até 140 caracteres
  priority: Priority;
  status: "active" | "completed";
  completedAt: string | null;        // instante UTC
  dueDate: string | null;            // data efetiva da agenda
  dueTime: string | null;
  durationMinutes: number | null;    // 1 a 1440; exige dueTime
  overdue: boolean;                  // ativa e dueDate < referenceDate
  recurrence: { frequency: Frequency; interval?: number; basis?: "completion" } | null;
  occurrenceId: string | null;       // obrigatório para concluir recorrente
  projectId: string;
  sectionId: string | null;
  parentId: string | null;
  childIds: string[];                // filhos diretos visíveis, em ordem manual
  subtasks: { total: number; completed: number }; // conta filhos diretos
  labels: { id: string; name: string }[];
  attachmentCount: number;           // anexos da tarefa; a lista vem de GET /tasks/{id}/attachments
  origin?: {                         // detalhe e vistas transversais (Hoje, Em breve, busca, etiqueta)
    projectName: string;
    isInbox: boolean;
    sectionName: string | null;
    parentTitle: string | null;
  };
};

type TaskDetail = TaskItem & {
  description: string;
  createdAt: string;
  recurrenceRule: {
    frequency: Frequency;
    anchorDate: string;
    time: string | null;
    nominalDate: string;             // data da regra para a ocorrência aberta
    interval?: number;               // só quando maior que 1
    basis?: "completion";            // só quando a próxima data parte da conclusão
    endsAtDeadline?: true;
  } | null;
  children: TaskItem[];              // filhos diretos, incluindo os concluídos
  commentCount: number;              // comentários da tarefa; a lista vem de GET /tasks/{id}/comments
};

// Comentário de uma tarefa. A conta tem um único usuário: o autor é sempre o dono da conta (`GET /me`).
type TaskComment = {
  id: string;
  taskId: string;
  revision: number;
  body: string;                      // texto sem espaços nas pontas, de 1 a 10.000 caracteres
  createdAt: string;                 // instante UTC
  editedAt: string | null;           // instante UTC da última edição
};

type Section = { id: string; revision: number; name: string; taskCount: number };

type ProjectView = {
  layout: "list" | "board" | "calendar" | "table"; // Caixa de entrada não aceita "board"
  sortMode: "manual" | "date" | "priority";
  showCompleted: boolean;
};

type ProjectSummary = {
  id: string;
  revision: number;
  name: string;
  defaultSectionName: string | null; // null: seção inicial sem nome
  description: string;
  color: ProjectColor | null;        // null: cor automática pela posição na lista
  icon: ProjectIcon;                 // padrão "hash"
  parentId: string | null;           // projeto principal; null no topo da lista
  isInbox: boolean;
  status: "active" | "archived";
  activeCount: number;               // tarefas e subtarefas ativas
};

type Label = { id: string; revision: number; name: string; activeCount: number };

type Preferences = {
  timezone: string; theme: "light" | "dark" | "system"; locale?: "pt-BR" | "en";
  timeFormat?: "12h" | "24h"; // padrão "24h"
  displayName?: string; nickname?: string; // perfil: nome (até 80) e como prefere ser chamado (até 40)
  avatar?: Avatar; // "broto" | "novelo" | "castanha" | "pipoca" | "picole" | "tux" | "livros" | "codigo" | "computador" | "terminal" | "cafe" | "planta" | "musica" | "camera" | "lua"
  todayLayout?: Layout; upcomingLayout?: Layout; // layout de Hoje e Em breve; ausente, vale "list"
  lightTheme?: LightTheme; darkTheme?: DarkTheme; accent?: Accent; // temas usados pelo modo; ausentes, Feito Claro, Feito Escuro e verde
};
```

## 3. Endpoints

A coluna Fase segue o [plano de implementação](01-architecture-and-stack.md#10-plano-recomendado-de-implementação).

### 3.1 Saúde e sessão

| Método e rota | Fase | Entrada | Resposta |
| --- | --- | --- | --- |
| `GET /api/health` | 1 | Sem autenticação. | `200 { "status": "ok" }` com os dois acessos ao banco disponíveis. Caso contrário, `503 SERVICE_UNAVAILABLE`. Sem detalhes internos. |
| `GET /api/health/live` | 1 | Sem autenticação. | `200 { "status": "ok", "version": "1.1.0", "protocol": { "oldest": 1, "current": 1 } }` se o servidor HTTP responder. `version` informa a versão da instalação, e `protocol`, os [protocolos de sincronização](#312-sincronização-desktop-e-navegador) que ela aceita. Sem acesso ao banco. Usado pelo healthcheck do Docker a cada 30 segundos. |
| `POST /api/v1/auth/login` | 1 | `{ email, password }` | `200 Session`, como em `GET /auth/session`, e cookie de sessão. `401 INVALID_CREDENTIALS`, `429 RATE_LIMITED`. |
| `POST /api/v1/auth/logout` | 1 | Vazio. | `204`. Revoga só a sessão atual. |
| `GET /api/v1/auth/session` | 1 | Vazio. | `200 { user: { id, email }, mustChangePassword, admin, limits, passwordNotice }` ou `401`. `limits` traz os limites em vigor, e `passwordNotice`, `{ by, at }` depois de uma senha trocada por link. |
| `DELETE /api/v1/auth/password-notice` | | Vazio. | `204`. Dispensa o aviso. |
| `POST /api/v1/auth/link/read` | | `{ token }`, sem sessão. | `200 { kind: "invite" \| "password", email, createdBy }` ou `410 LINK_EXPIRED`. `email` é nulo em um convite sem e-mail. |
| `POST /api/v1/auth/link/accept` | | `{ token, password, email? }`, sem sessão. `email` só no convite sem e-mail. | `200 { email }`. Cria a conta ou troca a senha e gasta o link. Não inicia sessão. Conta no limite de tentativas. |
| `POST /api/v1/auth/password` | 1 | `{ currentPassword, newPassword }` | `204`. Limpa `mustChangePassword` e revoga as outras sessões. `401 INVALID_CREDENTIALS` se a senha atual falhar, `422 WEAK_PASSWORD` fora da política e `422 VALIDATION_FAILED` se a nova senha for igual à atual. |

- Normalizar o e-mail com `trim` e caixa baixa antes de consultar.
- Cadastro público fica desligado. As rotas internas do Better Auth não fazem parte do contrato e a interface não as chama.
- O limite de tentativas vale por e-mail canônico e por IP. O servidor pode limitar também a concorrência do login.
- Os corpos JSON da Fase 1 têm limite de 16 KiB. As rotas de produto aceitam até 256 KiB.

### 3.2 Conta, navegação e preferências

| Método e rota | Fase | Entrada | Resposta |
| --- | --- | --- | --- |
| `GET /api/v1/me` | 1 | Vazio. | `200 { user, mustChangePassword, preferences, inboxProjectId, referenceDate }`. Provisiona de forma idempotente tenant, DEK, preferências e Caixa de entrada no primeiro acesso. |
| `GET /api/v1/navigation` | 2 | Vazio. | `200 { inbox: { projectId, activeCount }, todayCount, projects: ProjectSummary[], archivedCount, labels: Label[], referenceDate }`. Alimenta a barra lateral e a navegação do celular. `todayCount` soma atrasadas e de hoje. Projetos ativos e etiquetas na ordem manual; os que nunca foram movidos seguem no fim, projetos por criação e etiquetas por nome. Projetos vêm em árvore: cada projeto principal seguido dos subprojetos, na ordem manual entre irmãos. Um projeto cujo principal está arquivado, ausente ou num ciclo aparece no topo, com `parentId: null`. |
| `PATCH /api/v1/preferences` | 1 | `{ timezone?, timeFormat?, displayName?, nickname?, avatar?, theme?, locale?, todayLayout?, upcomingLayout?, lightTheme?, darkTheme?, accent? }` | `200 Preferences`. `timezone` precisa ser um identificador IANA válido. Trocar o fuso muda o cálculo de Hoje sem alterar datas e horas gravadas. `timeFormat` define a exibição e os seletores de hora. É sincronizado e exportado, e os horários das tarefas continuam no formato `HH:mm`. `displayName`, `nickname` e `avatar` formam o perfil usado na saudação e no menu lateral; texto vazio limpa o campo. São sincronizados e exportados, e ficam cifrados como as demais preferências. `locale` seleciona o idioma da interface; quando ausente em dados antigos, vale `pt-BR`. É sincronizado e exportado com as preferências. `todayLayout` e `upcomingLayout` (`list`, `board`, `calendar` ou `table`) guardam o layout das agendas. Os apps guardam a aparência só em cada aparelho e não leem nem enviam `theme`, `lightTheme`, `darkTheme` e `accent`. `theme` é o modo (`light`, `dark` ou `system`); `lightTheme` e `darkTheme` escolhem o tema usado em cada modo. Os temas escuros nativos usam os valores `feito-dark`, `feito-darker` e `feito-black`. `accent` se aplica ao Feito Claro, Feito Escuro, Feito Darker e Feito Preto e aceita `green`, `teal`, `mint`, `lime`, `cyan`, `sky`, `blue`, `indigo`, `violet`, `lavender`, `purple`, `magenta`, `pink`, `red`, `coral`, `orange`, `terracotta`, `amber`, `yellow`, `graphite` e uma cor RGB hexadecimal no formato `#RRGGBB`. Valores hexadecimais são salvos em minúsculas. A sincronização desktop resolve cada campo pela edição mais recente. |

### 3.3 Projetos

A descrição do projeto é opcional e aceita até 500 caracteres Unicode na criação ou quando enviada em uma edição. Envie `description: ""` para limpar o campo ou omita-o no `PATCH` para manter o texto gravado.

| Método e rota | Fase | Entrada | Resposta |
| --- | --- | --- | --- |
| `GET /api/v1/projects?status=active\|archived` | 2 | Padrão `active`. | `200 { projects: ProjectSummary[] }`, na mesma ordem em árvore da navegação. |
| `POST /api/v1/projects` | 2 | `{ name, description?, color?, icon?, parentId? }`. `color` é uma das cores de `packages/core/src/validation/project-style.ts` ou `null` (automática, padrão); `icon` é um dos ícones de `packages/core/src/validation/project-icons.ts`, padrão `hash`. `parentId` é outro projeto ativo, que passa a ser o projeto principal; o novo projeto vai para o fim dos subprojetos dele. | `201 ProjectSummary`. View inicial: `list`, `manual`, `showCompleted: false`. Principal ausente, arquivado ou a Caixa de entrada: `422 INVALID_PARENT`. |
| `GET /api/v1/projects/{id}` | 2 | `?includeCompleted=true\|false`. Padrão: o `showCompleted` salvo. | `200 ProjectPage` (abaixo). Funciona também para a Caixa de entrada e para projetos arquivados, em modo leitura. |
| `PATCH /api/v1/projects/{id}` | 2 | `{ revision, name?, defaultSectionName?, description?, color?, icon?, parentId? }`, com pelo menos um campo editável. Envie `defaultSectionName: null` para limpar o nome da primeira seção e `parentId: null` para levar o projeto ao topo. Ao trocar de principal, o projeto vai para o fim dos novos irmãos, com os subprojetos. | `200 ProjectSummary`. Caixa de entrada: `422 INBOX_PROTECTED`. O próprio projeto, um subprojeto dele, um projeto arquivado ou ausente como principal: `422 INVALID_PARENT`. |
| `PATCH /api/v1/projects/{id}/view` | 2 | `{ layout?, sortMode?, showCompleted? }` | `200 ProjectView`. Sem `revision`: vale a última escrita. Caixa de entrada com `board`: `422 VALIDATION_FAILED`. |
| `POST /api/v1/projects/{id}/move` | 2 | `{ beforeId? \| afterId?, parentId? }`. A âncora é outro projeto com o mesmo principal; sem âncora, vai para o fim dos irmãos. `parentId` troca o projeto principal (`null` leva ao topo); ausente, mantém o atual. Os subprojetos acompanham o projeto. | `200 { projectIds }` com a nova ordem em árvore dos projetos ativos. Sem `revision`: vale a última escrita. Caixa de entrada: `422 INBOX_PROTECTED`; arquivado: `409 PROJECT_ARCHIVED`; âncora fora dos irmãos: `422 INVALID_ANCHOR`; principal inválido, como em `PATCH`: `422 INVALID_PARENT`. |
| `POST /api/v1/projects/{id}/archive` | 2 | `{ revision }` | `200 ProjectSummary`. Caixa de entrada: `422 INBOX_PROTECTED`. |
| `POST /api/v1/projects/{id}/unarchive` | 2 | `{ revision }` | `200 ProjectSummary`. Tarefas voltam com os mesmos estados, datas e posições. |
| `DELETE /api/v1/projects/{id}?revision=N&withTasks=true` | 2 | Vazio. | `204`. As tarefas concluídas e as seções vão junto, com comentários e anexos, e os subprojetos sobem para o topo. Tarefas abertas também vão junto só com `withTasks=true`; sem ele, `409 PROJECT_NOT_EMPTY` com `{ activeCount, completedCount }`. |

```ts
type ProjectPage = {
  referenceDate: string;
  project: Omit<ProjectSummary, "parentId"> & { view: ProjectView }; // a hierarquia vem da navegação
  sections: Section[];                 // ordem manual das seções
  groups: {
    sectionId: string | null;          // null = seção inicial, sempre primeiro
    rootIds: string[];                 // raízes já na ordem do sortMode
  }[];
  tasks: TaskItem[];                   // raízes e descendentes referenciados por rootIds e childIds
};
```

- A coleção `GET /projects` lista projetos comuns. A Caixa de entrada é identificada por `/me` ou `/navigation` e consultada pelo mesmo endpoint individual.
- `ProjectSummary` e `Section` incluem `description: string`. A descrição aceita até 10 000 caracteres. Ao criar, omitir o campo equivale a `""`. Ao editar, omitir preserva o valor e enviar `""` remove a descrição.
- Lista, Painel, Calendário e Tabela usam a mesma resposta: cada grupo é uma seção na Lista e na Tabela e uma coluna no Painel; o Calendário distribui as tarefas pela data e pelo horário planejados na grade de sete dias. O layout não altera dados.
- A visão geral mostra até cinco níveis de subtarefas abaixo da raiz. O detalhe mostra os filhos diretos e permite navegar para o próximo nível ou voltar ao pai.
- `sortMode` `date` ordena as raízes de cada grupo por data e hora, sem data por último. `priority` ordena de P1 a P4. Empate: posição manual e depois `id`. Filhos ficam sempre na ordem manual. A ordem manual persistida não muda; voltar a `manual` a recupera.
- Com `includeCompleted`, as concluídas aparecem na seção e posição originais, com `status: "completed"`.
- Projetos arquivados ficam fora de agendas, busca, contagens e destinos de movimento até a reativação.

#### Compartilhamento público de projetos

| Método e rota | Entrada | Resposta |
| --- | --- | --- |
| `GET /api/v1/projects/{id}/share` | ID do projeto e sessão do dono. | `200 { enabled: false, token: null }` ou `200 { enabled: true, token: string }`. |
| `PUT /api/v1/projects/{id}/share` | ID do projeto, sessão do dono e `Origin` da instalação. Sem corpo ou `revision`. | `200 { enabled: true, token: string }`. Repetir enquanto o compartilhamento estiver ativo devolve o mesmo token. Projeto arquivado devolve `409 PROJECT_ARCHIVED`. |
| `DELETE /api/v1/projects/{id}/share` | ID do projeto, sessão do dono e `Origin` da instalação. Sem corpo ou `revision`. | `204`, inclusive se o compartilhamento já estiver desativado. |
| `GET /api/v1/public/projects/{token}` | Token do compartilhamento. Sessão opcional. `?includeCompleted=true\|false` é opcional. | `200 PublicProjectPage`. Token inválido, desconhecido ou revogado, inclusive por arquivamento, devolve `404 NOT_FOUND`. |

1. No menu do projeto, consulte `GET /projects/{id}/share`. Use `PUT` para ativar e `DELETE` para revogar. A Caixa de entrada, projetos de outro dono e projetos excluídos devolvem `404 NOT_FOUND` nessas rotas. As mutações autenticadas seguem as regras de sessão e origem da seção 1.
2. Monte o link a partir do token e da rota pública do front, sugerida como `/shared/{token}` na mesma origem. Use o token de `GET` ou `PUT` para copiar o link enquanto o compartilhamento estiver ativo.
3. Na página pública, chame `GET /api/v1/public/projects/{token}` sem exigir login. Use `groups` e `childIds` para montar Lista, Painel ou Tabela e `dueDate` para o Calendário. Abra em `project.view.layout` e deixe o visitante trocar de layout só na página dele, sem gravar no projeto. Leia `description` no próprio payload ao abrir uma tarefa. Use texto simples na renderização. O DTO público tem tipos próprios e a interface deve apresentar somente controles de leitura. Para `404`, mostre que o link do projeto está indisponível.

Quem tem o link pode consultar o estado atual do projeto, incluindo descrições, subtarefas, datas e etiquetas vinculadas. Omitir `includeCompleted` usa `project.view.showCompleted` como valor inicial. O visitante pode escolher `true` ou `false` no GET sem salvar uma preferência. As rotas privadas de tarefas, seções, projetos e exportação seguem exigindo a sessão do dono.

Arquivar ou excluir o projeto revoga o link. Para projetos arquivados, o `GET /projects/{id}/share` retorna `{ enabled: false, token: null }` e o menu deve desabilitar a ação de publicar. Após reativar o projeto, o dono pode publicá-lo novamente via `PUT` e receber um novo token. Publicar após revogação manual também gera outro token. As respostas usam `Cache-Control: private, no-store`. A leitura pública também retorna `X-Robots-Tag: noindex` no `200`.

```ts
type PublicProjectPage = {
  referenceDate: string; // YYYY-MM-DD no calendário do projeto
  project: {
    id: string;
    name: string;
    defaultSectionName: string | null;
    status: "active";
    view: ProjectView;
    activeCount: number;
  };
  sections: { id: string; name: string; taskCount: number }[];
  groups: { sectionId: string | null; rootIds: string[] }[];
  tasks: PublicTask[];
};

type PublicTask = {
  id: string;
  sectionId: string | null;
  parentId: string | null;
  title: string;
  description: string;
  descriptionExcerpt: string | null;
  status: "active" | "completed";
  completedAt: string | null;
  priority: 1 | 2 | 3 | 4;
  dueDate: string | null;
  dueTime: string | null;
  durationMinutes: number | null;
  overdue: boolean;
  recurrence: TaskItem["recurrence"];
  childIds: string[];
  subtasks: { total: number; completed: number };
  labels: { id: string; name: string }[];
};
```

### 3.4 Seções

| Método e rota | Fase | Entrada | Resposta |
| --- | --- | --- | --- |
| `POST /api/v1/projects/{id}/sections` | 2 | `{ name, description?, afterSectionId? \| beforeSectionId? }`. Sem âncora: fim. | `201 Section`. Caixa de entrada: `422 INBOX_PROTECTED`. |
| `PATCH /api/v1/sections/{id}` | 2 | `{ revision, name?, description? }`, com pelo menos um campo editável. | `200 Section`. |
| `POST /api/v1/sections/{id}/move` | 2 | `{ revision, afterSectionId? \| beforeSectionId? }` | `200 { sectionIds }` com a nova ordem do projeto. |
| `DELETE /api/v1/sections/{id}?revision=N` | 2 | Vazio. | `200 { movedTaskCount }`. As árvores da seção vão para o fim do grupo Sem seção, mantendo ordem relativa, filhos, etiquetas e estados. |

`Section.taskCount` (ativas e concluídas, com subtarefas) permite à interface avisar o impacto antes de excluir.

### 3.5 Tarefas

O cliente web inclui `X-Feito-Task-Changes: 1` nas escritas de tarefa para receber `{ result, changes }`. `result` contém a resposta normal. `changes` contém a revisão do produto após a operação, as linhas afetadas antes e depois da gravação e a ordem dos grupos alterados quando aplicável. A exclusão nesse formato devolve `200` com `result: null`. Consumidores sem o cabeçalho mantêm as respostas originais, incluindo `204` na exclusão. Os formatos compartilham a mesma autenticação, validação e política `private, no-store`.

`POST /api/v1/tasks` também aceita uma âncora opcional `beforeId` ou `afterId` para inserir na posição indicada no mesmo commit. A tarefa entra no fim do grupo quando a âncora deixou de pertencer ao destino ou o projeto usa ordenação automática. `POST /api/v1/tasks/{id}/duplicate` devolve `201` e copia a tarefa existente com descrição completa, programação, prioridade e etiquetas. A cópia entra após a original em ordenação manual e tem sua própria identidade. Subtarefas da original ficam com ela. A regra de recorrência também está disponível nas projeções privadas de tarefa para prever a próxima ocorrência.


| Método e rota | Fase | Entrada | Resposta |
| --- | --- | --- | --- |
| `POST /api/v1/tasks` | 2 | `CreateTask` (abaixo). | `201 TaskDetail`. |
| `GET /api/v1/tasks/{id}` | 2 | Vazio. | `200 TaskDetail`. Abre o detalhe; inclui tarefas concluídas e de projetos arquivados. |
| `PATCH /api/v1/tasks/{id}` | 2 e 3 | `{ revision, title?, description?, priority?, dueDate?, dueTime?, durationMinutes?, labelIds?, recurrence?, destination? }` | `200 TaskDetail`. |
| `POST /api/v1/tasks/{id}/complete` | 2 e 3 | `{ revision, occurrenceId?, includeChildren? }` | `200 { task: TaskItem, completedChildIds: string[], alreadyProcessed: boolean }`. |
| `POST /api/v1/tasks/{id}/reopen` | 2 | `{ revision }` | `200 { task: TaskItem, reopenedParentId: string \| null }`. |
| `POST /api/v1/tasks/{id}/undo-completion` | 2 e 3 | `{ revision, occurrenceId?, completedChildIds? }`. Envie a revisão retornada por `complete`; para recorrências, envie também o `occurrenceId` concluído. | `200 { task: TaskItem, reopenedChildIds: string[], reopenedParentId: string \| null }`. Reverte a conclusão e remove o registro da ocorrência recorrente quando aplicável. |
| `DELETE /api/v1/tasks/{id}?revision=N&withChildren=true` | 2 | Vazio. | `204`. Com filhos e sem `withChildren=true`: `409 HAS_CHILDREN` com `{ childCount }`. |

O `PATCH` aplica campos, etiquetas, recorrência e destino juntos, com uma revisão. Em `recurrence`, envie `{ frequency, anchorDate, time?, interval?, basis?, endsAtDeadline? }` para definir uma nova regra e usar a âncora como data planejada. Envie `null` para remover a recorrência e, se quiser limpar também o agendamento, inclua `dueDate: null`. O `destination` recebe `{ projectId, sectionId }` com a seção ou `null`. Mover para outro grupo coloca a tarefa como raiz no fim do destino e leva as subtarefas junto. Se uma validação falhar, a edição inteira é revertida.

```ts
type CreateTask = {
  title: string;
  description?: string;
  projectId?: string;           // padrão: Caixa de entrada
  sectionId?: string | null;
  parentId?: string | null;     // cria subtarefa; herda projeto e seção do pai
  priority?: Priority;          // padrão 4
  dueDate?: string | null;
  dueTime?: string | null;
  durationMinutes?: number | null;
  labelIds?: string[];
  recurrence?: ({ frequency: Frequency; anchorDate?: string; time?: string | null } & RecurrenceOptions) | null;
};
```

**Regras de criação.** A nova tarefa vai para o fim do seu grupo (seção do projeto ou lista de irmãos). Com `parentId`, o pai precisa estar ativo, sem recorrência e em um projeto ativo. A subtarefa herda o projeto e a seção do pai. A hierarquia aceita qualquer profundidade. `dueTime` exige `dueDate`, e `durationMinutes` exige `dueTime`. `recurrence` só vale sem `parentId`. A data padrão de `anchorDate` é `dueDate`. Em `weekdays`, uma âncora no fim de semana passa para a segunda-feira seguinte. Sem nenhuma das duas, a API retorna `422`. Para um projeto arquivado, retorna `409 PROJECT_ARCHIVED`.

**Regras de edição.**

- Tarefa concluída: qualquer `PATCH`, movimento ou recorrência devolve `409 TASK_COMPLETED`. A interface reabre antes.
- `dueDate: null` remove também o horário. Mudar só `dueDate` preserva o horário atual. `dueTime` sem data: `422`.
- `dueTime: null` remove também a duração. `durationMinutes` sem horário: `422`.
- Em tarefa recorrente, `dueDate` e `dueTime` mudam apenas a ocorrência aberta (data e hora efetivas) e mantêm `occurrenceId` e a data nominal. Mudar `dueTime` também passa a ser o horário das próximas ocorrências. `dueDate: null` em recorrente: `422`; para encerrar a série, usar `DELETE /recurrence`.
- `labelIds` substitui o conjunto inteiro. IDs de etiquetas de outra conta: `404`.
- A identidade da tarefa nunca muda em edição ou movimento.

**Regras de conclusão.**

- Tarefa avulsa: registra `completedAt` e sai das listas ativas, mantendo seção e posição para reabertura.
- Com descendentes ativos, `includeChildren: true` conclui toda a hierarquia na mesma transação e retorna os IDs recém-concluídos em `completedChildIds`. Sem confirmação, a API retorna `409 HAS_ACTIVE_CHILDREN` com `{ activeChildCount }`. Concluir subtarefas isoladamente preserva o estado do pai.
- Recorrente: `occurrenceId` obrigatório. Na mesma transação, gravar a ocorrência concluída única por `(tenant, tarefa, occurrenceId)` e avançar a tarefa para a primeira data da regra estritamente posterior a `max(data nominal, data efetiva, dia local da conclusão)`, com novo `occurrenceId` e o horário da regra. A resposta traz a tarefa já avançada, ainda `active`. Repetir uma conclusão registrada devolve `200` com `alreadyProcessed: true` e o estado atual, inclusive após alterar ou encerrar a regra. `occurrenceId` diferente do aberto e sem registro: `409 OCCURRENCE_STALE`.
- Exemplos que precisam passar: diária de ontem concluída hoje vai para amanhã; semanal de segunda antecipada para o domingo anterior e concluída nesse domingo vai para a segunda da semana seguinte à nominal; mensal de 31 de janeiro vai para o último dia de fevereiro e depois volta a 31 de março.

**Regras de reabertura.** Aplicam-se a tarefas avulsas concluídas. A tarefa volta à mesma seção e posição. Com data passada, aparece como atrasada. Reabrir uma subtarefa reabre seus ancestrais concluídos e informa o ID do pai direto reaberto em `reopenedParentId`. Para desfazer uma conclusão em cascata, envie `completedChildIds` retornado pela conclusão para reabrir só as subtarefas afetadas.

**Regras de exclusão.** Com `withChildren=true`, a exclusão permanente apaga todos os descendentes, vínculos de etiqueta, histórico de ocorrências, comentários e anexos. `childCount` conta todos os descendentes.

#### Comentários

| Método e rota | Entrada | Resposta |
| --- | --- | --- |
| `GET /api/v1/tasks/{id}/comments` | Vazio. | `200 { comments: TaskComment[] }`, do mais antigo ao mais novo. Inclui tarefas concluídas e de projetos arquivados. |
| `POST /api/v1/tasks/{id}/comments` | `{ body }` | `201 TaskComment`. |
| `PATCH /api/v1/comments/{id}` | `{ revision, body }` | `200 TaskComment`. Um texto igual ao atual não muda a revisão nem `editedAt`. |
| `DELETE /api/v1/comments/{id}?revision=N` | Vazio. | `204`. |

- O texto é cifrado com a DEK da conta, como a descrição da tarefa, e fica fora do cache de leituras, das URLs e dos logs. `commentCount` vem da contagem de linhas, sem decifrar os comentários.
- Comentar, editar ou excluir avança a revisão do produto. A revisão do comentário protege a edição e a exclusão: `409 REVISION_CONFLICT` traz o comentário atual em `details.current`.
- Tarefa concluída aceita comentários. Projeto arquivado devolve `409 PROJECT_ARCHIVED` nas escritas. Cada tarefa guarda até 1.000 comentários; acima disso, `422 COMMENT_LIMIT`.
- Tarefa ou comentário de outra conta, ou já excluído, devolve `404 NOT_FOUND`.

#### Anexos

```ts
type TaskAttachment = {
  id: string; taskId: string; name: string; contentType: string;
  kind: "image" | "audio" | "video" | "file";  // decidido no servidor pelo tipo
  size: number;                                // bytes do arquivo original
  durationMs: number | null;                   // só áudio e vídeo, informado no envio
  thumbnail: string | null;                    // JPEG pequeno em base64, só de imagens
  createdAt: string; revision: number;
};
```

| Método e rota | Entrada | Resposta |
| --- | --- | --- |
| `GET /api/v1/tasks/{id}/attachments` | Vazio. | `200 { attachments: TaskAttachment[], maxBytes, maxPerTask }`, do mais antigo ao mais novo. |
| `POST /api/v1/tasks/{id}/attachments` | O arquivo cru no corpo e os cabeçalhos abaixo. | `201 TaskAttachment`. |
| `PATCH /api/v1/attachments/{id}` | `{ name, revision }` | `200 TaskAttachment`. Um nome igual ao atual não muda a revisão. |
| `PUT /api/v1/attachments/{id}/thumbnail` | `{ thumbnail }` | `200 TaskAttachment`. A primeira miniatura fica; repetir não muda a revisão. |
| `DELETE /api/v1/attachments/{id}` | Vazio. | `204`. |
| `GET /api/v1/attachments/{id}/content` | `Range` opcional com um intervalo. `?download=1` força o download. | `200` ou `206` com o arquivo. |
| `GET /api/v1/storage` | Vazio. | `200 AttachmentStorage`: total, quantidade, bytes em tarefas abertas, concluídas e de projetos arquivados, os 5 maiores anexos, `measuring`, `retentionDays`, `limitBytes` (nulo sem limite) e `allowed`, falso com os anexos desligados. |
| `GET /api/v1/storage/removal?olderThanDays=` | `30`, `90`, `180` ou `365`. | `200 AttachmentRemovalPreview` com quantidade, bytes, tarefas e os maiores anexos que sairiam. |
| `POST /api/v1/storage/removal` | `{ olderThanDays }` | `200 { count, bytes }`. Remove o que está no prazo quando a requisição roda. Sem nada no prazo, a revisão não muda. |
| `PUT /api/v1/storage/retention` | `{ days }`, um dos prazos ou `null`. | `200 { retentionDays }`. O app remove sozinho, uma vez por hora, o que passar do prazo. |

Cabeçalhos do envio:

- `Content-Length` é obrigatório. O navegador o envia sozinho quando o corpo é um `Blob` ou `File`. Sem ele, `411 LENGTH_REQUIRED`.
- `Content-Type` é o tipo do arquivo. Parâmetros como `codecs` são descartados. Sem tipo, o servidor usa a extensão de formatos comuns de imagem, áudio e vídeo.
- `X-Attachment-Id` é um UUID gerado no cliente. Repetir o envio para a mesma tarefa devolve o anexo já criado, também com `201`. Em outra tarefa, `409 ATTACHMENT_ID_CONFLICT`.
- `X-File-Name` é o nome com `encodeURIComponent`, de 1 a 255 caracteres, sem barras nem caracteres de controle. O nome nunca vai na URL nem nos logs.
- `X-Attachment-Duration-Ms` é um inteiro opcional.

Regras:

- O tamanho máximo vem de `ATTACHMENT_MAX_BYTES` (50 MiB por padrão, até 200 MiB), com `413 ATTACHMENT_TOO_LARGE`. Cada tarefa guarda até 50 anexos, com `422 ATTACHMENT_LIMIT`.
- O envio precisa terminar em até 4min45s e não pode ficar 30 segundos sem receber dados: `408 UPLOAD_TIMEOUT`. Um corpo incompleto ou diferente do tamanho declarado devolve `400 UPLOAD_INTERRUPTED`. Em todos os casos nenhum anexo é criado.
- O cliente cria a miniatura depois do envio e a manda como JPEG em base64, com até 32.768 caracteres. Outro formato, ou um anexo que não é imagem, devolve `422 VALIDATION_FAILED`. A lista traz as miniaturas, e a interface só pede `content` quando a foto é aberta. Se a miniatura faltar, a lista mostra um ícone, e abrir a foto cria a que falta.
- Com o storage fora do ar, envio e conteúdo devolvem `503 ATTACHMENTS_UNAVAILABLE`. Listar, renomear e excluir continuam funcionando.
- JPEG, PNG, GIF, WebP, AVIF e os formatos comuns de áudio e vídeo saem `inline`, com o próprio tipo. O resto, inclusive SVG, HTML e PDF, tem `kind: "file"` e sai como `application/octet-stream` com `Content-Disposition: attachment`. Todas as respostas têm `nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` e `Cache-Control: private, no-store`.
- Um intervalo fora do arquivo devolve `416 RANGE_NOT_SATISFIABLE` com `Content-Range: bytes */tamanho`. Vários intervalos ou um valor inválido são ignorados e a resposta é o arquivo inteiro. O Next.js remove `Content-Length` das respostas: use `size` para mostrar progresso.
- `attachmentCount` das tarefas vem da contagem de linhas, sem decifrar os metadados. O detalhe só mostra o esqueleto da lista quando a contagem é maior que zero, e as linhas das tarefas mostram um clipe com o número.
- Enviar, renomear, guardar a miniatura ou excluir avança a revisão do produto. Tarefa concluída aceita anexos. Projeto arquivado devolve `409 PROJECT_ARCHIVED` nas escritas. Recurso de outra conta, ou já excluído, devolve `404 NOT_FOUND`.
- Anexos ficam fora da exportação e restauração em JSON, da sincronização do desktop e do navegador (que recebe só a contagem), dos links públicos e de “Duplicar tarefa”. No navegador, o arquivo só abre com conexão. O backup do espaço local do desktop leva os anexos em um [ZIP](01-architecture-and-stack.md#backup-com-anexos-no-desktop). O desktop guarda [cópias cifradas](01-architecture-and-stack.md#cópias-dos-anexos-do-servidor-no-desktop) e envia depois o que foi anexado sem conexão, com o mesmo ID. No desktop, o espaço local atende estas rotas com arquivos do próprio computador, sem `PATCH`. [Anexos no espaço local](01-architecture-and-stack.md#anexos-no-espaço-local-do-desktop)

### 3.6 Mover, reordenar e criar subtarefa

Um único endpoint atende arrastar e soltar na Lista e no Painel, o menu “Mover para…”, os comandos de teclado e a criação de subtarefa por arraste.

`POST /api/v1/tasks/{id}/move` · Fase 2

```ts
type MoveRequest = {
  revision: number;
  target:
    | {
        type: "position";
        projectId: string;
        sectionId: string | null;
        parentId: string | null;   // preenchido = vira ou continua subtarefa desse pai
        beforeId?: string;         // no máximo um dos dois;
        afterId?: string;          // sem nenhum = fim do grupo
      }
    | { type: "promote" };         // sobe um nível e fica depois do antigo pai
};

type MoveResponse = {
  task: TaskItem;
  groups: {                        // ordem canônica de cada grupo afetado
    projectId: string;
    sectionId: string | null;
    parentId: string | null;
    orderedIds: string[];
  }[];
};
```

| Gesto na interface | Requisição |
| --- | --- |
| Reordenar na mesma seção (linha de inserção) | `position` com o mesmo projeto, seção e pai, e `beforeId` ou `afterId` do vizinho. |
| Arrastar cartão para outra coluna do Painel | `position` com o `sectionId` da coluna; com âncora se soltou entre cartões, sem âncora se soltou no fundo da coluna. |
| Arrastar subtarefa para outra seção na Lista ou no Painel | `position` com o `sectionId` de destino e `parentId: null`. Uma soltura entre tarefas mantém a posição indicada. |
| Soltar sobre o centro de uma tarefa | `position` com `parentId` dessa tarefa e sem âncora. |
| “Mover para…” outro projeto ou seção | `position` com o destino e sem âncora. Projeto sem seção escolhida: `sectionId: null`. |
| Alt+↑ e Alt+↓ | `position` com `beforeId` do irmão anterior ou `afterId` do seguinte. |
| Alt+→ (tornar subtarefa da anterior) | `position` com `parentId` do irmão anterior. |
| Alt+← (promover) | `promote`. |

**Validação no servidor, em transação com bloqueio do tenant:**

1. Tarefa concluída: `409 TASK_COMPLETED`. Projeto de origem ou destino arquivado: `409 PROJECT_ARCHIVED`.
2. `beforeId` ou `afterId` com o projeto de destino fora de `manual`: `409 SORT_NOT_MANUAL`. Sem âncora, a mudança de seção, de projeto e a criação de subtarefa continuam permitidas em ordenação automática.
3. Uma âncora que não resolve no tenant responde `404 NOT_FOUND`. Uma âncora visível precisa estar no grupo de destino (mesmo projeto, seção e pai) e ser outra tarefa: senão `422 INVALID_ANCHOR`. A mesma regra vale para âncoras de seção.
4. Com `parentId`, o pai precisa ser ativo, não recorrente e do mesmo projeto. Se for a própria tarefa ou um descendente, a API retorna `422 INVALID_PARENT`. Mover uma tarefa recorrente para baixo de outra retorna `422 RECURRENCE_NOT_ALLOWED`. A subtarefa assume a seção do pai.
5. No mesmo projeto, `position` com `parentId: null` torna a subtarefa uma raiz na seção de destino em uma transação. Trocar de pai dentro da mesma seção é permitido. Em `/move`, mover uma subtarefa para outro projeto ou para um novo pai em outra seção exige torná-la raiz primeiro (`422 MUST_PROMOTE_FIRST`). Para mover como raiz diretamente, envie `destination` ao `PATCH /tasks/{id}`.
6. Qualquer tarefa movida leva todos os descendentes e atualiza o projeto e a seção de cada um.
7. Reescrever as posições do grupo de origem e do de destino e devolver `groups` com a ordem final. A interface aplica a mudança de forma otimista e substitui pelo resultado; em erro, restaura a posição original.

### 3.7 Recorrência

| Método e rota | Fase | Entrada | Resposta |
| --- | --- | --- | --- |
| `PUT /api/v1/tasks/{id}/recurrence` | 3 | `{ revision, frequency, anchorDate, time?, interval?, basis?, endsAtDeadline? }` | `200 TaskDetail`. Define ou substitui a regra, com novo `occurrenceId` e datas nominal e efetiva iguais à âncora. O histórico anterior permanece. |
| `DELETE /api/v1/tasks/{id}/recurrence?revision=N` | 3 | Vazio. | `200 TaskDetail`. Remove a regra e mantém a data e o horário efetivos como tarefa avulsa. |

- `daily`: todo dia a partir da âncora. `weekly`: mesmo dia da semana da âncora. `weekdays`: de segunda a sexta. `monthly`: mesmo dia do mês da âncora, usando o último dia nos meses mais curtos e voltando ao dia original quando possível. `yearly`: mesmo dia e mês da âncora, com 28 de fevereiro nos anos não bissextos.
- `interval` repete a cada N dias, semanas, meses ou anos contados da âncora; em `weekdays` é ignorado. A regra só guarda `interval` quando é maior que 1.
- `basis: "completion"` calcula a próxima data a partir do dia da conclusão, somando o intervalo (ou indo ao próximo dia útil), em vez de seguir a sequência da âncora.
- `endsAtDeadline: true` vale enquanto a tarefa tiver prazo; sem prazo, a série continua. A conclusão cuja próxima data passaria do prazo encerra a série: a ocorrência fica registrada e a tarefa fica concluída, sem `occurrenceId` e sem regra visível. Desfazer essa conclusão reabre a série; reabrir a tarefa a devolve como avulsa.
- Só tarefas raiz sem filhos: senão `422 RECURRENCE_NOT_ALLOWED`. Uma recorrente também não recebe filhos.
- Listas e agendas mostram apenas a ocorrência aberta de cada série.

### 3.8 Etiquetas

| Método e rota | Fase | Entrada | Resposta |
| --- | --- | --- | --- |
| `GET /api/v1/labels` | 2 | Vazio. | `200 { labels: Label[] }` na ordem manual; as nunca movidas seguem no fim, em ordem alfabética. |
| `POST /api/v1/labels` | 2 | `{ name }` | `201 Label`. Duplicata: `409 LABEL_EXISTS` com o `id` existente em `details`. |
| `PATCH /api/v1/labels/{id}` | 2 | `{ revision, name }` | `200 Label`. |
| `POST /api/v1/labels/{id}/move` | 2 | `{ beforeId? \| afterId? }`, com o id de outra etiqueta. Sem âncora, vai para o fim. | `200 { labelIds }` com a nova ordem. Sem `revision`: vale a última escrita. Âncora desconhecida: `422 INVALID_ANCHOR`. |
| `DELETE /api/v1/labels/{id}?revision=N` | 2 | Vazio. | `204`. Remove os vínculos de tarefas ativas e concluídas e preserva as tarefas. Reabrir uma tarefa não recria a etiqueta. |
| `GET /api/v1/labels/{id}/tasks` | 2 | `?cursor=&limit=` | `200 { referenceDate, tasks: TaskItem[] com origin, nextCursor }`. Só tarefas ativas de projetos ativos e da Caixa de entrada. |

A listagem por etiqueta emite um cursor vinculado à etiqueta. Um cursor inválido responde `422 VALIDATION_FAILED`.

Unicidade: comparar o nome depois de `trim`, normalização Unicode e caixa baixa, preservando acentos. Serializar criação e renomeação no bloqueio do tenant.

### 3.9 Agenda: Hoje e Em breve

| Método e rota | Fase | Entrada | Resposta |
| --- | --- | --- | --- |
| `GET /api/v1/views/today` | 3 | `?includeCompleted=true\|false`, padrão `false`. | `200 { referenceDate, timezone, overdue: TaskItem[], today: TaskItem[], completedToday?: TaskItem[] }`, todos com `origin`. |
| `GET /api/v1/views/upcoming` | 3 | `?start=YYYY-MM-DD`, padrão amanhã. | `200 { referenceDate, start, days: { date, tasks: TaskItem[] }[] }` com sete dias consecutivos, inclusive os vazios. `start` antes de amanhã: `422`. |
| `GET /api/v1/views/activity` | 3 | Vazio. | `200 { referenceDate, timezone, start, projects, days: { date, projectId, count, recurring }[] }`. Conclusões por dia e projeto nas últimas 53 semanas, a partir da segunda-feira `start`. `recurring` é a parte de `count` que vem de tarefas recorrentes. |
| `GET /api/v1/views/completed` | 3 | `?from=YYYY-MM-DD&to=YYYY-MM-DD`, de 1 a 31 dias. | `200 { referenceDate, timezone, from, to, entries }`, da conclusão mais recente para a mais antiga. Período inválido: `422`. |
| `GET /api/v1/views/postponed` | 3 | Vazio. | `200 { referenceDate, tasks: { task: TaskItem, postponements: { from, to, at }[] }[] }`. Tarefas ativas adiadas duas vezes ou mais, da mais adiada para a menos. |
| `GET /api/v1/tasks/{id}/history` | 3 | Vazio. | `200 { referenceDate, timezone, start, frequency, slots: { date, state, completedAt, daysLate }[] }`. Situação de cada ocorrência: `done`, `late`, `missed` ou `pending`. |

- O histórico soma tarefas avulsas, subtarefas e cada ocorrência concluída, com a data no fuso da conta. Projetos arquivados continuam nele. Excluir uma tarefa remove as conclusões dela.
- Um adiamento é a mudança de `dueDate` para um dia posterior. Definir a primeira data, antecipar, trocar a regra ou avançar uma recorrente ao concluir não conta. Voltar para a data anterior desfaz o último. Ficam guardados os 100 mais recentes.

- Entram só tarefas ativas de projetos ativos e da Caixa de entrada, incluindo subtarefas com data própria. Cada tarefa aparece uma vez; subtarefa traz `origin.parentTitle`.
- Atrasada: data efetiva anterior a `referenceDate`. Horário já passado no mesmo dia continua em Hoje.
- `overdue` em ordem de data crescente. Cada dia de Hoje e Em breve: horários crescentes, depois itens sem horário, depois prioridade de P1 a P4 e desempate estável.
- Em breve exclui atrasadas e tarefas sem data. A interface avança de sete em sete dias pelo parâmetro `start`. A janela inteira deve caber no formato `YYYY-MM-DD`.
- `completedToday` traz tarefas avulsas cujo `completedAt` cai no dia local de referência. O histórico de recorrências permanece fora da agenda.

### 3.10 Busca e filtros temporários

`POST /api/v1/search` · Fase 3

```ts
type SearchRequest = {
  text?: string;                   // trecho literal; sem curingas
  projectId?: string;              // projeto ou Caixa de entrada
  labelId?: string;
  priority?: Priority;
  date?:
    | { kind: "today" | "overdue" | "none" }
    | { kind: "range"; from: string; to: string };   // inclusivo
  includeCompleted?: boolean;      // padrão false
  order?: "relevance";            // usado pela busca global
  cursor?: string;
  limit?: number;
};
// Resposta: { referenceDate, results: (TaskItem com origin, descriptionMatch: string | null e matchRank: number)[], nextCursor }
```

- Comparar título e descrição com a mesma normalização Unicode, sem acentos e em caixa baixa, tratando o texto como substring literal.
- `descriptionMatch` traz o trecho da descrição em volta da primeira ocorrência, sem a marcação Markdown, com "…" onde foi cortado. É `null` quando o título já contém o texto ou a busca não tem texto.
- Critérios presentes combinam por interseção. Sem nenhum critério, responder `200` com lista vazia. Texto vazio, paginação e `includeCompleted` sozinhos não são critérios.
- A ordem padrão põe ativas antes de concluídas e usa o ID para desempatar. `overdue` considera só ativas, mesmo com `includeCompleted`.
- Com `order: "relevance"`, título vem antes de descrição. Em cada campo, a ordem é texto exato, início do campo, início de outra palavra e trecho dentro de uma palavra. `matchRank` vai de 0 a 3 para título e de 4 a 7 para descrição. Sem ordenação por relevância ou sem texto, vale 0. Em caso de empate, aplica-se a ordem padrão.
- Na busca global, a interface exibe projetos, tarefas encontradas pelo título, etiquetas, telas, tarefas encontradas pela descrição e atalhos, nessa ordem. Subtarefas têm o mesmo peso que tarefas.
- Projetos arquivados ficam de fora. Subtarefas entram nas mesmas condições, com `origin.parentTitle`.
- Avaliar todo o conjunto autorizado antes de cortar a página, para não perder resultados.
- O cursor é vinculado à conta e aos filtros da busca. Com `today` ou `overdue`, o cursor vale para a data local de referência. Cursor incompatível ou inválido responde `422 VALIDATION_FAILED`.

### 3.11 Exportação e importação

| Método e rota | Fase | Entrada | Resposta |
| --- | --- | --- | --- |
| `GET /api/v1/export` | 4 | Vazio. | `200 application/json` com `Content-Disposition: attachment; filename="feito-dados-YYYY-MM-DD.json"`. Documento versionado com todos os dados de produto da conta, incluindo arquivados, concluídas, ocorrências, comentários e sessões de foco, conforme o [contrato do formato](01-architecture-and-stack.md#7-exportação-e-importação). A exportação usa a versão 3, a única que a importação aceita. |
| `POST /api/v1/import/preview` | 4 | Corpo bruto `application/json` com o arquivo. Cabeçalho `X-Operation-Id` opcional (UUID). | `200 ImportPreview`. Se houver token, a resposta inclui `X-Operation-Id`. Arquivo grande demais: `413`. |
| `POST /api/v1/import/confirm` | 4 | Corpo bruto com o mesmo arquivo e cabeçalhos `X-Preview-Token`, `X-Operation-Id` (UUID gerado pela interface), `X-Restore-Mode` (`merge` ou `replace`) e `X-Restore-Preferences` (`current` ou `backup`). Sem os dois últimos: `422 IMPORT_INVALID`. | `200 { operationId, summary }`. Repetir a mesma operação já registrada devolve o mesmo resumo. |
| `GET /api/v1/import/operations/{operationId}` | 4 | Vazio. | `200 { operationId, status: "completed", summary }` ou `404`. Serve para recuperar o resultado se a resposta da confirmação se perder. |

```ts
type ImportCounts = {
  projects: number; archivedProjects: number; sections: number;
  tasks: number; completedTasks: number; labels: number; occurrences: number;
};

type RestoreDestination = {
  empty: boolean;            // só a Caixa de entrada, ou o conteúdo inicial sem alterações
  projects: number;          // sem a Caixa de entrada; o que substituir apaga
  tasks: number;
  attachments: number;
  sharedProjects: number;    // links públicos que substituir desfaz
  matchingLabels: number;    // etiquetas do backup que juntar une às de mesmo nome
};

type ImportPreview = {
  schemaVersion: number | null;
  counts: ImportCounts | null;
  errors: { path: string; message: string }[];   // vazio quando válido
  destination: RestoreDestination;
  previewToken: string | null;   // só quando válido
  expiresAt: string | null;
};
```

- O primeiro acesso de uma conta provisiona só a Caixa de entrada. Ao concluir a configuração inicial, o app pode adicionar tarefas de exemplo e um projeto no idioma e no fuso escolhidos, conforme o [contrato de sincronização](#312-sincronização-desktop-e-navegador). A restauração também pode provisionar a Caixa de entrada em uma conta ainda sem espaço.
- Conta vazia: tema inicial, qualquer idioma e fuso, e só a Caixa de entrada, ou também o conteúdo inicial sem nenhuma alteração, comentário, anexo ou link de compartilhamento. Nela, a restauração sempre ocupa o lugar do conteúdo inicial, em qualquer modo.
- Conta com dados, `merge`: o que existe continua. Os projetos do backup entram depois dos atuais; os projetos de topo que nunca foram movidos recebem a posição que já mostravam. As tarefas e seções da Caixa de entrada do backup vão para o fim da Caixa de entrada atual, que mantém nome e visualização. Etiquetas com o mesmo nome normalizado viram uma só. Sessões de foco abertas no backup chegam encerradas.
- Conta com dados, `replace`: apaga tarefas, seções, projetos, etiquetas e sessões de foco antes de restaurar. Comentários, ocorrências e anexos saem com as tarefas, e os anexos entram na fila de remoção do armazenamento. Links públicos deixam de existir com os projetos.
- `X-Restore-Preferences: backup` grava as preferências do arquivo; `current` mantém as da conta. A interface envia `merge` quando a prévia mostrou a conta vazia, para que dados criados depois da prévia não sejam apagados.
- O token é assinado, dura 15 minutos e é vinculado à sessão, ao tenant, à operação e ao hash dos bytes. Se a interface omitir o ID na prévia, o servidor gera um. Na confirmação, use o ID devolvido e reenvie os bytes originais. Arquivo ou vínculo diferente devolve `422 IMPORT_INVALID`. Após `410 PREVIEW_EXPIRED`, consulte o recibo com a rota de operações.
- Importar em uma transação: remapear IDs, reutilizar a Caixa de entrada provisionada, cifrar com a DEK do destino e gravar o recibo da operação. Qualquer falha mantém a conta como estava.
- Prévia e confirmação têm limite padrão de 32 MiB, configurável até 64 MiB com `IMPORT_MAX_BYTES` em bytes. Um documento estruturalmente inválido retorna erros por caminho na prévia, sem token. `counts.projects` inclui a Caixa de entrada.
- Não gravar o arquivo em disco nem em logs.

#### Importação de outros apps

Diferente da restauração, é **aditiva**: cria projetos novos em qualquer conta ou, com `projectId`, acrescenta tarefas e seções ao fim de um projeto existente, sem alterar os dados existentes. Na interface, fica em Ajustes → Importar e em “Importar…” nos menus do projeto (cabeçalho e barra lateral). As fontes ficam em [`src/domain/import-sources.ts`](../packages/core/src/domain/import-sources.ts) (metadados para a interface) e [`src/server/importers`](../apps/web/src/server/importers) (um parser por fonte que produz um plano neutro de projetos, seções, tarefas, subtarefas e etiquetas). Hoje a única fonte é `todoist`.

| Método e rota | Entrada | Resposta |
| --- | --- | --- |
| `POST /api/v1/import/sources/{source}/preview` | Corpo `application/json` `{ files: [{ name, content }], projectId? }`, de 1 a 100 arquivos. `X-Operation-Id` opcional. | `200 SourceImportPreview`. Fonte ou projeto desconhecido: `404`. Projeto arquivado: `409 PROJECT_ARCHIVED`. |
| `POST /api/v1/import/sources/{source}/confirm` | Os mesmos bytes, com `X-Preview-Token` e `X-Operation-Id`. | `200 { operationId, summary, projectIds }`. Repetir a operação devolve o mesmo `summary`, sem `projectIds`. |

```ts
type SourceImportPreview = {
  source: string;
  target: { id: string; name: string } | null;   // projeto de destino, quando há projectId
  counts: ImportCounts | null;   // labels conta só as etiquetas novas
  projects: { name: string; layout: "list" | "board" | "calendar" | "table"; sections: number; tasks: number;
    subtasks: number; dated: number; recurring: number }[];
  warnings: string[];            // o que foi adaptado ou ignorado, já agregado
  errors: { path: string; message: string }[];
  referenceDate: string;
  previewToken: string | null; expiresAt: string | null;
};
```

- Token, recibo e `GET /import/operations/{operationId}` funcionam como na restauração; o token também é vinculado à fonte.
- Etiquetas são reaproveitadas pelo nome normalizado; as que faltam são criadas.
- Com `projectId`, todos os arquivos vão para esse projeto: tarefas soltas depois das raízes existentes e seções depois das existentes. `counts.projects` é `0` e o layout do arquivo é ignorado. Na Caixa de entrada, as seções são desfeitas, com aviso.

**Todoist.** Cada CSV de projeto (Projeto → Importar e exportar → Exportar como CSV) vira um projeto com o nome do arquivo. O formato oficial está na [central de ajuda do Todoist](https://www.todoist.com/help/articles/import-or-export-a-project-as-a-CSV-file-in-todoist-YC8YvN); exemplos reais em [`tests/fixtures/todoist`](../apps/web/tests/fixtures/todoist).

| CSV do Todoist | No Feito |
| --- | --- |
| `TYPE=section` | Seção; as tarefas seguintes ficam nela. |
| `TYPE=task`, `INDENT` | `1` indica tarefa raiz. Cada nível maior indica um nível de subtarefa. |
| `@etiqueta` no `CONTENT` | Etiqueta, removida do título. |
| `PRIORITY` | Igual: `1` é a mais alta; vazio vira `4`. |
| `DATE`, `DATE_LANG` | Texto em linguagem natural, em inglês ou português: `today`, `tomorrow`, `in 3 days`, `nov 20`, `20 de novembro 2027 14:30`, `monday`. Sem ano, vale o ano corrente. Datas relativas contam a partir do dia da importação. |
| `every day/week/month`, `every monday`, `every 20th`, `toda segunda` | Recorrência diária, semanal ou mensal. Em subtarefas ou tarefas com filhos, só a próxima data. |
| `TYPE=note` | Anexada à descrição da tarefa acima, em “Comentários do Todoist”. |
| Datas não reconhecidas (`every 2 weeks`, `every workday`), `DEADLINE` | Texto original copiado para a descrição. |
| `meta view_style=board` | Projeto em Painel. |
| `RESPONSIBLE`, `DURATION`, `REMINDER_*`, `AUTHOR`, `ICON`, `IS_COLLAPSED`, `TIMEZONE` | Ignorados (os três primeiros geram aviso). |

#### Exportação de um projeto em outros modelos

| Método e rota | Entrada | Resposta |
| --- | --- | --- |
| `GET /api/v1/projects/{id}/export?format=todoist` | `format` obrigatório; opções do modelo como `?<opção>=true\|false`. Parâmetro desconhecido ou repetido: `422 VALIDATION_FAILED`. | `200` com o arquivo e `Content-Disposition: attachment` (nome do projeto, com `filename*` em UTF-8). |

Os modelos ficam em [`export-formats.ts`](../packages/core/src/domain/export-formats.ts) (nome, descrição e opções para a interface) e [`portability/exporters`](../packages/core/src/portability/exporters) (um gerador por modelo). Na interface, “Exportar…” nos menus do projeto pergunta o modelo; hoje só existe `todoist`.

**Todoist** (`text/csv`, UTF-8 com BOM). O arquivo usa o mesmo cabeçalho de 20 colunas da exportação oficial, com `meta view_style`, seções e tarefas ativas na ordem manual. `INDENT` preserva a profundidade de cada tarefa a partir de `1` para a raiz. Datas e recorrências são escritas em inglês, como `Nov 20 2026 at 09:30` e `every monday at 07:00`. Etiquetas viram `@nome` no conteúdo, com espaços trocados por `_`. A opção `relativeDates=true` escreve `today`, `tomorrow` e `in N days` para datas de hoje em diante.

### 3.12 Sincronização desktop e navegador

As duas operações em `/api/v1/desktop-sync` exigem a sessão da conta. O envio exige o `Origin` da instalação, assim como as gravações do site.

Antes do login e a cada rodada de sincronização, o desktop e o mobile consultam `GET /api/health/live` sem credenciais e comparam o **protocolo de sincronização** do servidor com o seu, em [protocol.ts](../packages/core/src/domain/protocol.ts). As versões do produto servem só para mostrar. Cada lado tem o protocolo atual (`current`) e o mais antigo que ainda entende (`oldest`):

| Situação | Resultado |
| --- | --- |
| O `current` do app é menor que o `oldest` do servidor | Não sincroniza. Pede para atualizar o app. |
| O `current` do servidor é menor que o `oldest` do app, ou o servidor não informa um protocolo legível | Não sincroniza. Pede para atualizar o servidor. |
| O `current` do servidor é menor que o do app, mas ainda aceito por ele | Sincroniza com aviso: o servidor pode recusar recursos novos. |
| Os demais casos | Sincroniza. |

Sem sincronizar, a fila fica guardada no aparelho. O servidor `1.0.x` não informa o protocolo e é lido como `1`. O site não faz essa verificação, porque vem do próprio servidor. Quando mudar esses números: [Protocolo de sincronização](07-product-engine.md#protocolo-de-sincronização).

- **GET** devolve `{ cursor, user, workspace }`. A primeira leitura devolve a base da conta com projetos, seções, tarefas, etiquetas, vínculos, ocorrências concluídas, comentários, sessões de foco e preferências. Quando `cursor` corresponde à revisão atual, `workspace` é nulo. Com `incremental=1` e um cursor anterior ainda coberto pelo diário, a resposta traz `changes` e `workspace: null`. Projetos, seções, tarefas, etiquetas, comentários e sessões de foco (`focusSessions`) usam `{ upsert, remove }`. Excluir uma tarefa remove os comentários dela sem listá-los em `comments.remove`. `attachmentCounts` traz pares `[taskId, total]`: na base, só as tarefas com anexos; em `changes`, a contagem atual de cada tarefa cujos anexos mudaram, com zero quando não restou nenhum. Cada par em `taskLabels` ou `occurrences` substitui os vínculos ou o histórico da tarefa correspondente, incluindo listas vazias. Uma lacuna, excesso de alterações ou cursor antigo aciona uma nova base completa.
- **POST** recebe `{ id, userId?, authoredAt, method, path, body?, generatedIds? }`. `id` é o UUID persistido junto à operação local. O desktop e o navegador enviam o `userId` esperado para prevenir gravação em outra conta após nova autenticação. `path` é relativo a `/api/v1`. `generatedIds` preserva os IDs criados offline. O servidor aceita as mutações de tarefas, comentários, sessões de foco, projetos, seções, etiquetas e preferências previstas no serviço e responde `{ outcome: "applied" }` ou `{ outcome: "ignored", message }`. Repetir a mesma operação retorna o recibo original. Reusar o ID com outro conteúdo retorna conflito.

Ao concluir a configuração inicial, os apps executam a operação local `POST /starter` com `{ locale, timezone, ids }`. `ids` contém os UUIDs distintos das entidades e ocorrências de exemplo, em quantidade definida por `starterIdCount` em [`starter.ts`](../packages/core/src/product/starter.ts). A operação retorna localmente `{ added }` e, quando há conta vinculada, segue pela fila de `POST /api/v1/desktop-sync`. O servidor executa a operação somente se o espaço tiver apenas a Caixa de entrada vazia, sem seções nem etiquetas. As datas usam o fuso escolhido e o instante em que a operação foi criada.

O diário guarda referências às entidades afetadas nas últimas 512 revisões. O limite por leitura incremental é de 1.000 referências. O servidor monta os dados canônicos e as exclusões usando o mesmo snapshot que fornece o cursor.

Edições de tarefa e preferências recebem ordenação por campo ou grupo de campos. Em um empate de milissegundo, as gravações diretas na API prevalecem sobre as operações sincronizadas. Entre operações sincronizadas, a ordem usa o UUID da operação. Horários mais de cinco minutos adiantados são recusados. Exclusões não são revertidas por edições pendentes. Revisões das entidades ainda protegem operações estruturais de projeto, seção e etiqueta e as edições e exclusões de comentários. A recorrência confirma a ocorrência específica e usa a data civil do instante da ação no fuso da conta para calcular a próxima.

### 3.13 Avisos de revisão

`GET /api/v1/product-events` usa a sessão da conta e responde com `text/event-stream`. O evento `revision` contém o número da revisão atual na abertura e quando ela muda após uma gravação confirmada. Uma conexão pode agrupar várias alterações em um único aviso. O navegador e o desktop consultam `/api/v1/desktop-sync` usando o cursor salvo para aplicar as mudanças à cópia local.

A resposta envia comentários de keepalive a cada 15 segundos e é renovada após cinco minutos. Ao reconectar, o cliente recebe a revisão atual para recuperar mudanças feitas durante a interrupção. Se o canal estiver indisponível, as consultas periódicas continuam funcionando.

### 3.14 Acesso de assistentes por MCP

Um assistente usa a conta com uma chave de acesso, enviada em `Authorization: Bearer`. A chave tem 256 bits aleatórios e o prefixo `feito_mcp_`. O banco guarda só o hash SHA-256 dela em `identity.mcp_key`. Trocar ou redefinir a senha, revogar as sessões pela administração e desativar a conta apagam todas as chaves da conta.

| Rota | Entrada | Resposta |
| --- | --- | --- |
| `GET /api/v1/mcp-keys` | Sessão da conta. | `200 { keys: [{ id, name, createdAt, lastUsedAt }] }`, da mais nova para a mais antiga. `lastUsedAt` é atualizado no máximo a cada 5 minutos. |
| `POST /api/v1/mcp-keys` | Sessão, `Origin` da instalação e `{ name }`, de 1 a 120 caracteres. | `201` com a chave e o campo `secret`, que só aparece nessa resposta. Acima de 20 chaves, `409 MCP_KEY_LIMIT`. |
| `DELETE /api/v1/mcp-keys/{id}` | Sessão e `Origin` da instalação. | `204`. Chave de outra conta ou inexistente devolve `404 NOT_FOUND`. |
| `DELETE /api/v1/mcp-keys/current` | A própria chave em `Authorization`. | `204`. O desktop usa essa rota ao desconectar um assistente. |
| `POST /api/mcp` | A chave em `Authorization` e uma mensagem JSON-RPC 2.0 do MCP, de até 256 KB. | `200` com a resposta em JSON, ou `202` sem corpo para notificações. |

`/api/mcp` segue o transporte Streamable HTTP sem sessão nem fluxo de eventos. Atende `initialize`, `ping`, `tools/list` e `tools/call`. As ferramentas ficam em `packages/core/src/mcp/tools.ts`, são as mesmas do desktop e usam os serviços das rotas de produto. Para ler muitas tarefas numa chamada, `get_tasks` aceita até 50 ids e devolve cada uma como `get_task`, com os ids ausentes ou de outra conta em `notFound`; `get_project` aceita `sectionId` (ou `null`, para as tarefas sem seção) e `includeDescriptions`, que troca `descriptionExcerpt` pela descrição completa em até 50 tarefas e 100 mil caracteres e lista as demais em `descriptionsOmitted`. Também há ferramentas para ler e escrever comentários, reabrir tarefas (com `occurrenceId`, `reopen_task` desfaz a última conclusão de uma recorrente), criar e editar projetos, editar seções, criar e renomear etiquetas, listar anexos e ler o conteúdo de imagens PNG, JPEG, GIF e WebP de até 1 MB, devolvidas como imagem, e de textos de até 200 KB. `edit_tasks` aplica até 50 edições em ordem, cada uma salva por conta própria, e lista as que falharam em `failed`. `get_completed` lista as concluídas de um período de até 31 dias. `archive_project` arquiva ou restaura um projeto, e `list_projects` com `includeArchived` traz os arquivados em `archivedProjects`. As ferramentas de edição leem a revisão atual antes de gravar. Não há ferramenta para excluir tarefas, seções, projetos, etiquetas ou anexos, nem para enviar anexos. Erros de uma ferramenta voltam em `result` com `isError: true`. Chave ausente, inválida ou revogada devolve `401 INVALID_MCP_KEY` com `WWW-Authenticate: Bearer`. A chave não vale nas rotas de `/api/v1`, exceto para revogar a si mesma, e a sessão do navegador não vale em `/api/mcp`. Um `Origin` diferente do da instalação é recusado.

### 3.15 Sessões de foco

Uma sessão de foco guarda o plano, os tempos do ciclo e as fases como segmentos. Cada aparelho calcula o cronômetro a partir desses dados, então o mesmo tempo aparece no celular e no computador. Nenhuma fase começa sozinha: quando uma fase atinge a duração, a sessão fica esperando um clique e mostra o tempo excedente só como informação. O tempo de foco de cada fase é limitado à duração dela, e uma fase de foco que chega à duração conta como um pomodoro. A conta tem no máximo uma sessão em andamento: começar outra encerra a anterior no instante em que a nova começa.

| Método e rota | Entrada | Resposta |
| --- | --- | --- |
| `GET /api/v1/focus-sessions/current` | Vazio. | `200 FocusSessionView`, com `session: null` quando nada está em andamento. |
| `GET /api/v1/focus-sessions?from=YYYY-MM-DD&to=YYYY-MM-DD` | Período de 1 a 31 dias, pela data civil do início no fuso da conta. | `200 FocusHistory`, da sessão mais recente para a mais antiga. |
| `POST /api/v1/focus-sessions` | `{ scope, settings }` | `201 FocusSession`. |
| `GET /api/v1/focus-sessions/{id}` | Vazio. | `200 FocusSessionView` da sessão. |
| `PATCH /api/v1/focus-sessions/{id}` | `{ revision, note?, taskIds? }`, com ao menos um dos dois campos. `taskIds` só vale para um plano de tarefas. | `200 FocusSession`. |
| `DELETE /api/v1/focus-sessions/{id}?revision=N` | Vazio. | `204`. As tarefas continuam concluídas. |
| `POST /api/v1/focus-sessions/{id}/pause` ou `resume` | `{ segment }`, o índice da fase que a pessoa via. | `200 FocusSession`. |
| `POST /api/v1/focus-sessions/{id}/next` | `{ segment, startPaused? }`, com `startPaused` opcional. | `200 FocusSession`. Encerra a fase atual e abre a seguinte. Com `startPaused: true`, a nova fase fica pausada com a duração inteira disponível. |
| `POST /api/v1/focus-sessions/{id}/end` | Vazio. | `200 FocusSession` encerrada. |

Os comandos usam o instante em que foram feitos, que nas operações sincronizadas é o `authoredAt`. Um comando que já não se aplica, porque outro aparelho mudou a fase, a sessão terminou ou o comando é anterior ao início da fase, devolve `409 FOCUS_STATE_CHANGED`. Pela sincronização, ele vira `{ outcome: "ignored" }`. O plano e a nota usam a revisão da sessão.

```ts
type FocusSettings = { focusMinutes: number; breakMinutes: number; longBreakMinutes: number; longBreakEvery: number }; // 1-180, 1-60, 1-90, 2-12
type FocusScope = { kind: "tasks"; taskIds: string[] } | { kind: "project"; projectId: string } | { kind: "free" };
type FocusSegment = { phase: "focus" | "break" | "longBreak"; startedAt: string; endedAt: string | null; pausedAt: string | null; pausedMs: number };
type FocusSession = {
  id: string; revision: number; scope: FocusScope; settings: FocusSettings;
  startedAt: string; endedAt: string | null; segments: FocusSegment[]; note: string;
};
type FocusCompletion = {
  taskId: string; occurrenceId: string | null; title: string; projectId: string; completedAt: string;
  planned: boolean; // tarefa do plano, subtarefa dela ou tarefa do projeto escolhido e dos subprojetos
  subtask: boolean;
};
type FocusSessionView = {
  referenceDate: string; timezone: string; session: FocusSession | null; projects: HistoryProject[];
  plan: TaskItem[];                   // tarefas escolhidas, ou até 100 tarefas abertas do projeto
  completions: FocusCompletion[];     // conclusões do histórico entre o início e o fim, da mais antiga à mais nova
};
type FocusHistory = { referenceDate: string; timezone: string; from: string; to: string; projects: HistoryProject[];
  sessions: (FocusSession & { completions: FocusCompletion[] })[] };
```

O servidor guarda as sessões em `domain.focus_sessions`, com a carga cifrada, RLS e revisão. A coluna `active` fica em claro para que começar uma sessão encontre a que está em andamento sem decifrar o histórico. Gravar uma sessão avança `productRevision`, entra no diário de sincronização e participa da rotação de chaves, da exportação e da importação.

### 3.16 Administração

Todas exigem a sessão de uma conta que administra, e, fora `unlock`, a senha confirmada nos últimos 15 minutos. Os tipos estão em [`packages/core/src/admin.ts`](../packages/core/src/admin.ts). [Regras do painel](01-architecture-and-stack.md#administração-de-contas)

| Rota | Entrada | Resposta |
| --- | --- | --- |
| `POST /api/v1/admin/unlock` | `{ password }` | `200 { until }`. `403 INVALID_CREDENTIALS`, `429 RATE_LIMITED`. |
| `GET /api/v1/admin/overview` | Vazio. | `200 AdminOverview`: contas, grupos, convites pendentes, `maxFileBytes` e versão. |
| `GET /api/v1/admin/accounts/{id}` | Vazio. | `200 AdminAccountDetail`: sessões, chaves MCP e a atividade recente. |
| `GET /api/v1/admin/accounts/{id}/events?page=` | Página a partir de 1. | `200 { events, total }`, com 8 por página. |
| `PATCH /api/v1/admin/accounts/{id}` | Um só entre `{ groupId }`, `{ overrides }`, `{ admin }` e `{ enabled }`. | `204`. `overrides` substitui o conjunto inteiro: um limite ausente volta ao grupo. Desativar encerra sessões e chaves. |
| `DELETE /api/v1/admin/accounts/{id}` | Vazio. | `204`. Apaga a conta e os dados dela. Os arquivos saem do storage pela fila de limpeza. |
| `POST /api/v1/admin/accounts/{id}/password-link` | Vazio. | `201 AdminLink`, válido por 24 horas. O `token` só aparece aqui. |
| `POST /api/v1/admin/accounts/{id}/sign-out` | Vazio. | `204`. Encerra sessões e chaves MCP. |
| `POST /api/v1/admin/invites` | `{ email, groupId, days }`. `email` pode ser nulo, e `days` é 1, 7 ou 30. | `201 AdminLink`. |
| `POST /api/v1/admin/invites/{id}/renew` | Vazio. | `201 AdminLink`. O link anterior deixa de valer. |
| `DELETE /api/v1/admin/invites/{id}` | Vazio. | `204`. |
| `POST /api/v1/admin/groups` | `{ name, attachments, storageBytes, fileBytes, mcp, publicLinks }`. Tamanho nulo é sem limite próprio. | `201 { id }`. |
| `PATCH /api/v1/admin/groups/{id}` | Qualquer campo acima ou `{ isDefault: true }`. | `204`. |
| `DELETE /api/v1/admin/groups/{id}` | Vazio. | `204`. As contas do grupo passam ao grupo das contas novas. |
| `POST /api/v1/admin/events` | `{ account?, filter?, cursor? }`. É `POST` para o e-mail buscado não ir na URL. | `200 { events, next }`, com 30 por página. |
| `GET /api/v1/admin/installation` | Vazio. | `200 AdminInstallation`: versão, banco, storage e último backup. |

## 4. Comandos administrativos

Os comandos locais (`pnpm admin <comando>`) usam os mesmos serviços do painel e registram quem executou, a conta, o momento e o resultado.

| Comando | Efeito |
| --- | --- |
| `account:create --email` | Pede a senha provisória por prompt protegido, cria a conta com `mustChangePassword` e não inicia sessão. Idioma, fuso e nome ficam para o primeiro acesso, no app. |
| `account:list` | Lista e-mail, estado e criação, sem conteúdo de produto. |
| `account:reset-password --email` | Define senha provisória por prompt, marca `mustChangePassword` e revoga todas as sessões e chaves de acesso na mesma transação. |
| `account:revoke-sessions --email` | Revoga todas as sessões e chaves de acesso. |
| `account:grant-admin --email` e `account:revoke-admin --email` | Dá ou retira a administração da instalação. A primeira conta que administra só pode ser definida aqui. |
| `account:disable --email` e `account:enable --email` | Bloqueia ou libera o login e revoga as sessões e as chaves de acesso ao desativar. |

`pnpm attachments cleanup` remove do storage os objetos sem anexo que já venceram, de todas as contas. O app faz o mesmo a cada 5 minutos.

Senhas nunca entram em argumentos, histórico de shell, logs ou arquivos.

## 5. Telas e endpoints usados

| Tela | Carga | Ações |
| --- | --- | --- |
| Entrar e troca de senha | `GET /auth/session` | `POST /auth/login`, `POST /auth/password` |
| Barra lateral e navegação do celular | `GET /navigation` | `POST /projects`, `POST /projects/{id}/move`, `POST /labels/{id}/move` |
| Hoje | `GET /views/today` | `complete`, `reopen`, `PATCH` de data, `POST /tasks` com `dueDate` de hoje |
| Em breve | `GET /views/upcoming`, `GET /views/activity` | `complete`, `PATCH` de data |
| Concluídas | `GET /views/activity`, `GET /views/completed`, `GET /views/postponed` | `PATCH` de data |
| Foco, barra lateral e “Começar foco” | `GET /focus-sessions/current`, `GET /focus-sessions?from&to`, `GET /focus-sessions/{id}`, `GET /views/today` para escolher tarefas | `POST /focus-sessions`, `pause`, `resume`, `next`, `end`, `PATCH` e `DELETE /focus-sessions/{id}` |
| Caixa de entrada | `GET /me` e `GET /projects/{inboxProjectId}` | `POST /tasks`, `move`, `complete`, `reopen`, `PATCH /projects/{id}/view` |
| Projeto em Lista ou Painel | `GET /projects/{id}`, `GET /views/activity`, `GET /views/completed` | `move`, `PATCH /projects/{id}/view`, seções, `complete`, `reopen`, `POST /tasks` |
| Menu de visualização | estado de `project.view` | `PATCH /projects/{id}/view` e nova leitura do projeto |
| Detalhe da tarefa | `GET /tasks/{id}`, `GET /labels`, `GET /tasks/{id}/comments`, `GET /tasks/{id}/history` nas recorrentes | `PATCH /tasks/{id}`, `recurrence`, `move`, `POST /tasks` com `parentId`, `DELETE`, `POST /tasks/{id}/comments`, `PATCH` e `DELETE /comments/{id}` |
| Criação rápida | `GET /navigation`, `GET /labels` | `POST /tasks` |
| Busca e filtros | `GET /navigation` para os seletores | `POST /search` |
| Administração | `GET /admin/overview`, `GET /admin/accounts/{id}`, `GET /admin/installation`, `POST /admin/events` | `POST /admin/unlock` e as demais [rotas da administração](#316-administração) |
| Convite e nova senha por link | `POST /auth/link/read` | `POST /auth/link/accept`, `POST /auth/login` |
| Ajustes e dados | `GET /me`, `GET /projects?status=archived` | `PATCH /preferences`, `unarchive`, `GET /export`, `import/preview`, `import/confirm`, `POST /auth/password`, `POST /auth/logout` |

Ajuste de design: o botão “Reagendar” do grupo Atrasadas sugere adiamento em lote, que fica fora do MVP. A interface vai oferecer o reagendamento por tarefa, com `PATCH /tasks/{id}`.

## 6. Entrega e aceite

Entregar por fase, com testes de integração em PostgreSQL real e a role de execução, conforme a [estratégia de testes](01-architecture-and-stack.md#9-estratégia-de-testes).

| Fase | Endpoints | Aceite mínimo |
| --- | --- | --- |
| 1 | `health`, `auth/*`, `me`, `preferences` | Duas contas na mesma instalação; a conta B recebe `404` em qualquer ID da conta A; senha provisória bloqueia as demais rotas; logout revoga a sessão. |
| 2 | `navigation`, `projects/*`, `sections/*`, `tasks` (criar, ler, editar, concluir, reabrir, excluir), `move`, `labels/*` | Seis projetos ativos; arquivar e reativar preservando estados; `move` cobre reordenação, troca de coluna, subtarefa por soltura, promoção e cada erro da seção 3.6; `SORT_NOT_MANUAL` com ordenação automática; voltar a `manual` recupera a ordem. |
| 3 | `recurrence`, `views/today`, `views/upcoming`, `search` | Exemplos de recorrência da seção 3.5; conclusão repetida e simultânea avança uma única vez; virada do dia no fuso do perfil move tarefas para Atrasadas; busca com e sem acento combinando critérios. |
| 4 | `export`, `import/*` | Exportar a conta A, importar na B vazia com outra DEK e exportar B gera documentos equivalentes, exceto IDs e instante; arquivo inválido não altera nada; juntar preserva o que já existe e substituir deixa só o backup; confirmação repetida devolve o mesmo resumo. |

## 7. Fora do MVP

Não criar rotas para: prazo final, filtros salvos, lixeira ou restauração de excluídas, desfazer conclusão recorrente, adiamento em lote, arraste entre dias de Em breve, calendário, tabela, agrupamento por etiqueta ou prioridade, reordenação de projetos, cor e favoritos, lembretes, colaboração e fusão de importações. Quando entrarem, acrescentar ao contrato `v1` sem quebrar campos existentes ou abrir `/api/v2`.
