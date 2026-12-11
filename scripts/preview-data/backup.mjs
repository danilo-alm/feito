// Dados de exemplo do Feito em pt-BR e en, no formato atual de backup. Servem às capturas de tela,
// às prévias e à demo da landing page, que gera as tarefas a partir do dia de quem visita.
// As datas são relativas a `today`. Sem `now`, o relógio fica às 10:40 e a sessão de foco em andamento começou às 10:31.

const DAY = 86_400_000;

const PROJECTS = [
  ["casa", "home", "terracota", "board", "Casa nova", "New home"],
  ["lisboa", "plane", "azul", "list", "Viagem a Lisboa", "Lisbon trip"],
  ["trabalho", "briefcase", "indigo", "list", "Trabalho", "Work"],
  ["rotina", "leaf", "verde", "list", "Rotina", "Routine"],
];
const SECTIONS = [
  ["s-plan", "casa", "Planejar", "Plan"], ["s-comprar", "casa", "Comprar", "Buy"],
  ["s-pintura", "casa", "Pintura", "Painting"], ["s-montagem", "casa", "Montagem", "Assembly"],
  ["s-esperando", "casa", "Esperando", "Waiting on"], ["s-mudanca", "casa", "Mudança", "Moving day"],
  ["s-reservas", "lisboa", "Reservas", "Bookings"], ["s-antes", "lisboa", "Antes de ir", "Before leaving"],
  ["s-roteiro", "lisboa", "Roteiro", "Itinerary"],
];
const LABELS = [
  ["compras", "compras", "shopping"], ["documentos", "documentos", "documents"], ["ligacoes", "ligações", "calls"],
  ["fds", "fim de semana", "weekend"], ["rapida", "rápida", "quick"],
];

const WARDROBE = [`Manual em PDF no e-mail da loja. **Separe as ferragens antes de começar** e confira a lista da página 3.

- [x] Conferir as peças
- [ ] Furar a parede para a fixação
- [ ] Pedir ajuda para erguer as portas

Medidas no [desenho do quarto](https://example.com/quarto): 2,40 m de largura, 2,60 m de altura.`,
`PDF manual in the store’s email. **Sort the hardware before you start** and check the list on page 3.

- [x] Check all the parts
- [ ] Drill the wall for the anchors
- [ ] Ask for help lifting the doors

Measurements in the [bedroom sketch](https://example.com/bedroom): 2.40 m wide, 2.60 m high.`];


const DONE = [
  ["trabalho", "Enviar o relatório semanal", "Send the weekly report"], ["trabalho", "Revisar o contrato do fornecedor", "Review the supplier contract"],
  ["trabalho", "Preparar a pauta da reunião", "Prepare the meeting agenda"], ["trabalho", "Responder o cliente", "Reply to the client"],
  ["trabalho", "Organizar a pasta do projeto", "Tidy up the project folder"], ["trabalho", "Ajustar o cronograma", "Adjust the schedule"],
  ["casa", "Visitar o apartamento", "Visit the apartment"], ["casa", "Assinar o contrato de aluguel", "Sign the lease"],
  ["casa", "Pedir orçamento de pintura", "Ask for a painting quote"], ["casa", "Escolher o sofá", "Choose the sofa"],
  ["casa", "Medir o quarto", "Measure the bedroom"], ["casa", "Comprar a furadeira", "Buy the drill"],
  ["lisboa", "Comprar as passagens", "Buy the plane tickets"], ["lisboa", "Escolher as datas", "Pick the dates"],
  ["inbox", "Marcar o dentista", "Book the dentist"], ["inbox", "Cancelar a assinatura antiga", "Cancel the old subscription"],
  ["inbox", "Levar o casaco à costureira", "Take the coat to the tailor"], ["inbox", "Ligar para a avó", "Call grandma"],
  ["rotina", "Lavar a roupa de cama", "Wash the bed sheets"], ["rotina", "Fazer a lista do mercado", "Write the grocery list"],
];

/**
 * Backup de exemplo para `today` (AAAA-MM-DD) no fuso `timeZone`, cuja diferença para UTC é `offsetMinutes`.
 * Com `now` (milissegundos), nada de hoje fica no futuro e a sessão de foco em andamento começou há 9 minutos.
 * @param {string} locale "pt-BR" ou "en"
 * @param {{ today: string, timeZone?: string, offsetMinutes?: number, now?: number }} options
 */
export function previewBackup(locale, { today: todayText, timeZone = "America/Sao_Paulo", offsetMinutes = -180, now }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayText ?? "")) throw new Error("Use uma data AAAA-MM-DD.");
  const today = Date.UTC(...todayText.split("-").map((part, index) => Number(part) - (index === 1 ? 1 : 0)));
  const iso = (time) => new Date(time).toISOString().replace(/\.\d{3}Z$/, "Z");
  /** Data civil a `offset` dias de hoje. */
  const day = (offset) => new Date(today + offset * DAY).toISOString().slice(0, 10);
  const instant = (offset, hours, minutes) => today + offset * DAY + (hours * 60 + minutes - offsetMinutes) * 60_000;
  const beforeNow = (offset, hours, minutes = 0) => now === undefined || instant(offset, hours, minutes) <= now;
  /** Instante na hora local do dia `offset`; com `now`, um horário de hoje que ainda não chegou vira um pouco antes de agora. */
  const at = (offset, hours, minutes = 0) => iso(beforeNow(offset, hours, minutes)
    ? instant(offset, hours, minutes) : now - ((hours * 60 + minutes) % 90 + 5) * 60_000);
  const weekday = (offset) => new Date(today + offset * DAY).getUTCDay();
  const workdayAt = (offset) => ![0, 6].includes(weekday(offset));

  // Pseudoaleatório fixo: o mesmo dia gera sempre os mesmos dados.
  let seed = 7;
  const random = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648);
  const pick = (items) => items[Math.floor(random() * items.length)];
  const between = (min, max) => min + Math.floor(random() * (max - min));

  const TASKS = [];
  const task = (id, project, section, title, options = {}) => TASKS.push({ id, project, section, title, priority: 4, ...options });
  const weekly = (offset, time) => ({ frequency: "weekly", anchorDate: day(offset), time, nominalDate: day(offset) });
  const monthly = (offset) => ({ frequency: "monthly", anchorDate: day(offset), time: null, nominalDate: day(offset) });

  task("in1", "inbox", null, ["Responder o e-mail da escola", "Reply to the school’s email"], { priority: 3 });
  task("in2", "inbox", null, ["Agendar a revisão do carro", "Book the car service"], { labels: ["ligacoes"] });
  task("in3", "inbox", null, ["Ideia: horta na varanda", "Idea: balcony vegetable garden"], {
    description: ["Tomate-cereja, manjericão e alecrim. Ver vasos com **reserva de água**.", "Cherry tomatoes, basil and rosemary. Look for **self-watering** pots."] });
  task("in4", "inbox", null, ["Devolver o livro da biblioteca", "Return the library book"], { priority: 3, due: -2 });

  task("c1", "casa", "s-plan", ["Medir as paredes da sala", "Measure the living room walls"], { priority: 3, due: 1, time: "08:00", durationMinutes: 30, labels: ["rapida"] });
  task("c2", "casa", "s-plan", ["Escolher as cores da pintura", "Pick the paint colors"], { priority: 2, due: 2,
    description: ["Sala em **areia clara**, quarto em verde-sálvia. Testar as amostras com luz da tarde.", "Living room in **light sand**, bedroom in sage green. Test the samples in afternoon light."] });
  task("c2a", "casa", "s-plan", ["Pedir as amostras", "Order the samples"], { parent: "c2" });
  task("c2b", "casa", "s-plan", ["Testar na parede do quarto", "Try them on the bedroom wall"], { parent: "c2" });
  task("c3", "casa", "s-plan", ["Fechar o orçamento da reforma", "Settle the renovation budget"], { priority: 1, due: 3, deadline: 4, labels: ["documentos"] });
  task("c4", "casa", "s-plan", ["Desenhar a planta dos móveis", "Sketch the furniture layout"]);
  task("c5", "casa", "s-comprar", ["Cortinas da sala", "Living room curtains"], { priority: 3, due: 3, time: "11:00", durationMinutes: 60, labels: ["compras"] });
  task("c6", "casa", "s-comprar", ["Lâmpadas de luz quente", "Warm light bulbs"], { labels: ["compras", "rapida"] });
  task("c7", "casa", "s-comprar", ["Tapete para o corredor", "Hallway rug"], { labels: ["compras", "fds"] });
  task("c8", "casa", "s-comprar", ["Fogão novo", "New stove"], { priority: 2, deadline: 8, labels: ["compras"] });
  task("c9", "casa", "s-comprar", ["Organizadores da cozinha", "Kitchen organizers"], { labels: ["compras"] });
  task("c10", "casa", "s-pintura", ["Comprar tinta e rolos", "Buy paint and rollers"], { priority: 2, due: 4, time: "13:00", durationMinutes: 60, labels: ["compras"] });
  task("c11", "casa", "s-pintura", ["Pintar o quarto", "Paint the bedroom"], { priority: 2, due: 5, time: "09:00", durationMinutes: 240, labels: ["fds"] });
  task("c11a", "casa", "s-pintura", ["Primeira demão", "First coat"], { parent: "c11" });
  task("c11b", "casa", "s-pintura", ["Segunda demão", "Second coat"], { parent: "c11" });
  task("c11c", "casa", "s-pintura", ["Retocar os cantos", "Touch up the corners"], { parent: "c11" });
  task("c12", "casa", "s-pintura", ["Proteger o piso com lona", "Cover the floor with a tarp"], { priority: 3, due: 5, time: "08:00", durationMinutes: 45 });
  task("c13", "casa", "s-pintura", ["Pintar a sala", "Paint the living room"], { priority: 3, due: 13, time: "08:30", durationMinutes: 300, labels: ["fds"] });
  task("c14", "casa", "s-montagem", ["Montar o guarda-roupa do quarto", "Assemble the bedroom wardrobe"], { priority: 2, due: 2, time: "09:00", durationMinutes: 150, deadline: 6, description: WARDROBE });
  task("c14a", "casa", "s-montagem", ["Separar as ferragens", "Sort the hardware"], { parent: "c14" });
  task("c14b", "casa", "s-montagem", ["Montar as portas", "Fit the doors"], { parent: "c14" });
  task("c14c", "casa", "s-montagem", ["Fixar na parede", "Anchor it to the wall"], { priority: 3, parent: "c14" });
  task("c15", "casa", "s-montagem", ["Trocar o chuveiro", "Replace the shower head"], { priority: 1, due: 1, time: "13:00", durationMinutes: 45 });
  task("c16", "casa", "s-montagem", ["Instalar as prateleiras do escritório", "Put up the office shelves"], { priority: 3, due: 7, time: "10:00", durationMinutes: 90 });
  task("c17", "casa", "s-montagem", ["Pendurar os quadros", "Hang the pictures"], { labels: ["fds"] });
  task("c18", "casa", "s-esperando", ["Ligar para a companhia de luz", "Call the power company"], { priority: 2, due: 0, time: "09:30", durationMinutes: 20, labels: ["ligacoes"] });
  task("c19", "casa", "s-esperando", ["Entrega da geladeira", "Fridge delivery"], { priority: 3, due: 4, time: "08:00", durationMinutes: 240,
    description: ["Janela das 8h às 12h. Protocolo **48213**.", "Delivery window 8 am to noon. Order **48213**."] });
  task("c20", "casa", "s-esperando", ["Orçamento do eletricista", "Electrician’s quote"], { priority: 2, due: 1, time: "10:00", durationMinutes: 45, labels: ["ligacoes"] });
  task("c21", "casa", "s-esperando", ["Resposta do síndico sobre a mudança", "Building manager’s reply about the move"], { labels: ["documentos"] });
  task("c22", "casa", "s-mudanca", ["Reservar o caminhão de mudança", "Book the moving truck"], { priority: 1, deadline: 25, labels: ["ligacoes"] });
  task("c23", "casa", "s-mudanca", ["Transferir a internet", "Transfer the internet service"], { priority: 2, due: 14, time: "14:00", durationMinutes: 30, labels: ["ligacoes"] });
  task("c24", "casa", "s-mudanca", ["Encaixotar os livros", "Pack the books"], { priority: 3, due: 20, labels: ["fds"] });
  task("c25", "casa", "s-mudanca", ["Atualizar o endereço no banco", "Update the address at the bank"], { labels: ["documentos"] });
  task("c26", "casa", "s-mudanca", ["Avisar os vizinhos", "Let the neighbors know"]);

  task("l1", "lisboa", "s-reservas", ["Reservar o hotel em Alfama", "Book the hotel in Alfama"], { priority: 1, due: 0, time: "12:00", durationMinutes: 45, deadline: 4 });
  task("l2", "lisboa", "s-reservas", ["Seguro viagem", "Travel insurance"], { priority: 2, due: 6, labels: ["documentos"] });
  task("l3", "lisboa", "s-reservas", ["Mesa no restaurante de fado", "Table at the fado restaurant"], { priority: 3, due: 9, time: "12:00", durationMinutes: 15 });
  task("l4", "lisboa", "s-antes", ["Renovar o passaporte", "Renew the passport"], { priority: 1, due: 2, deadline: 27, labels: ["documentos"] });
  task("l5", "lisboa", "s-antes", ["Trocar euros", "Exchange euros"], { priority: 3, due: 22 });
  task("l6", "lisboa", "s-antes", ["Pedir para regarem as plantas", "Ask someone to water the plants"]);
  task("l7", "lisboa", "s-roteiro", ["Belém e os pastéis", "Belém and the custard tarts"]);
  task("l8", "lisboa", "s-roteiro", ["Sintra num dia", "Sintra day trip"], {
    description: ["Trem do Rossio, sair **antes das 9h**. Pena e Quinta da Regaleira.", "Train from Rossio, leave **before 9 am**. Pena and Quinta da Regaleira."] });
  task("l9", "lisboa", "s-roteiro", ["LX Factory no domingo", "LX Factory on Sunday"]);

  task("w1", "trabalho", null, ["Apresentação do trimestre", "Quarterly presentation"], { priority: 1, due: 3, time: "10:00", durationMinutes: 60, deadline: 4,
    description: ["Estrutura:\n\n1. Resultados\n2. O que mudou\n3. Próximos passos", "Outline:\n\n1. Results\n2. What changed\n3. Next steps"] });
  task("w2", "trabalho", null, ["Responder a equipe de design", "Reply to the design team"], { priority: 3, due: 0, time: "14:00", durationMinutes: 20 });
  task("w3", "trabalho", null, ["Atualizar a planilha de custos", "Update the cost spreadsheet"], { priority: 2, due: 2, time: "09:30", durationMinutes: 45 });
  task("w4", "trabalho", null, ["Conversa individual com a Ana", "One-on-one with Ana"], { priority: 3, due: 1, time: "11:00", durationMinutes: 30, recurrence: weekly(1, "11:00") });

  task("r1", "rotina", null, ["Revisar a semana", "Weekly review"], { priority: 3, due: 0, time: "16:00", durationMinutes: 45, recurrence: weekly(0, "16:00") });
  task("r2", "rotina", null, ["Pagar o aluguel", "Pay the rent"], { priority: 2, due: 0, recurrence: monthly(0) });
  task("r3", "rotina", null, ["Regar as plantas", "Water the plants"], { due: 0,
    recurrence: { frequency: "daily", anchorDate: day(-30), time: null, nominalDate: day(0) } });
  task("r4", "rotina", null, ["Academia", "Gym"], { priority: 3, due: 1, time: "07:00", durationMinutes: 75, recurrence: weekly(1, "07:00") });
  task("r5", "rotina", null, ["Backup das fotos", "Back up the photos"], { due: 14, recurrence: monthly(14) });

  const l = locale === "en" ? 1 : 0;
  const createdAt = at(-80, 9);
  const view = (layout) => ({ layout, sortMode: "manual", showCompleted: false });
  const projects = [
    { id: "inbox", isInbox: true, name: "Caixa de entrada", description: "", color: null, icon: "inbox", archived: false, view: view("list"), createdAt },
    ...PROJECTS.map(([id, icon, color, layout, ...names], position) => ({
      id, isInbox: false, name: names[l], description: "", color, icon, archived: false, view: view(layout), createdAt, position,
    })),
    // Um projeto que já terminou, para a página Projetos arquivados.
    { id: "festa", isInbox: false, name: ["Festa da Bia", "Bia’s party"][l], description: "", color: "rosa", icon: "balloon",
      archived: true, view: view("list"), createdAt: at(-140, 9), position: PROJECTS.length },
  ];
  const sections = SECTIONS.map(([id, projectId, ...names], position) => ({ id, projectId, name: names[l], description: "", position }));
  const labels = LABELS.map(([id, ...names], position) => ({ id, name: names[l], position }));
  const tasks = TASKS.map((item, position) => ({
    id: item.id, projectId: item.project, sectionId: item.section, parentId: item.parent ?? null,
    occurrenceId: item.recurrence ? `o-${item.id}` : null, title: item.title[l], description: item.description?.[l] ?? "",
    priority: item.priority, position, createdAt, status: "active", completedAt: null,
    dueDate: item.due === undefined ? null : day(item.due), dueTime: item.time ?? null, recurrenceRule: item.recurrence ?? null,
    ...(item.durationMinutes !== undefined && { durationMinutes: item.durationMinutes }),
    ...(item.deadline !== undefined && { deadline: day(item.deadline) }),
  }));
  const taskLabels = TASKS.flatMap((item) => (item.labels ?? []).map((labelId) => ({ taskId: item.id, labelId })));

  // Histórico das tarefas que se repetem.
  const occurrences = [];
  for (let offset = -28; offset < 0; offset++) {
    if (random() < 0.8) occurrences.push({ occurrenceId: `o-r3-${-offset}`, taskId: "r3", nominalDate: day(offset), dueDate: day(offset),
      dueTime: null, completedAt: at(offset, pick([7, 8, 19]), between(0, 60)) });
  }
  for (let week = 1; week <= 4; week++) {
    occurrences.push({ occurrenceId: `o-r1-${week}`, taskId: "r1", nominalDate: day(-7 * week), dueDate: day(-7 * week),
      dueTime: "16:00", completedAt: at(-7 * week, 16, between(10, 50)) });
  }

  // Concluídas nas últimas dez semanas, mais nos dias úteis; duas hoje cedo.
  let count = 0;
  for (let offset = -70; offset <= 0; offset++) {
    const workday = ![0, 6].includes(weekday(offset));
    const amount = offset === 0 ? 2 : pick(workday ? [0, 1, 2, 2, 3, 4] : [0, 0, 1, 2]);
    for (let index = 0; index < amount; index++) {
      const [projectId, ...names] = pick(DONE);
      count++;
      tasks.push({ id: `d${count}`, projectId, sectionId: null, parentId: null, occurrenceId: null, title: names[l], description: "",
        priority: pick([2, 3, 4, 4]), position: 1000 + count, createdAt: at(offset - between(1, 6), 9), status: "completed",
        completedAt: at(offset, offset === 0 ? between(8, 10) : between(8, 21), between(0, 60)), dueDate: null, dueTime: null, recurrenceRule: null });
    }
  }

  [["Encomendar o bolo", "Order the cake"], ["Mandar os convites", "Send the invitations"], ["Comprar os balões", "Buy the balloons"]]
    .forEach((names, index) => tasks.push({ id: `f${index + 1}`, projectId: "festa", sectionId: null, parentId: null, occurrenceId: null,
      title: names[l], description: "", priority: 4, position: 2000 + index, createdAt: at(-140, 9), status: "completed",
      completedAt: at(-120 + index * 3, 19, 0), dueDate: null, dueTime: null, recurrenceRule: null }));

  const comments = [
    { taskId: "c14", body: ["As portas vêm em outra caixa, entrega na terça.", "The doors come in a separate box, delivered Tuesday."][l], createdAt: at(-2, 18, 12), editedAt: null },
    { taskId: "c14", body: ["Parafusos da fixação já comprados.", "Wall anchors already bought."][l], createdAt: at(-1, 20, 4), editedAt: null },
  ];

  const settings = { focusMinutes: 25, breakMinutes: 5, longBreakMinutes: 15, longBreakEvery: 4 };
  const segment = (phase, offset, hours, minutes, length) => ({
    phase, startedAt: at(offset, hours, minutes), endedAt: length === null ? null : at(offset, hours, minutes + length), pausedAt: null, pausedMs: 0,
  });
  const focusSessions = [];
  for (let offset = -21; offset < 0; offset++) {
    if (!workdayAt(offset) || random() < 0.35) continue;
    const start = pick([8, 9, 14, 15]);
    const pomodoros = pick([1, 2, 2, 3, 4]);
    const segments = [];
    for (let index = 0; index < pomodoros; index++) {
      segments.push(segment("focus", offset, start, index * 30, 25));
      if (index < pomodoros - 1) segments.push(segment("break", offset, start, index * 30 + 25, 5));
    }
    focusSessions.push({ scope: { kind: "project", projectId: pick(["trabalho", "casa"]) }, settings,
      startedAt: segments[0].startedAt, endedAt: segments.at(-1).endedAt, segments, note: "" });
  }
  // A sessão da manhã só entra quando já terminou; a em andamento começou 9 minutos antes de agora.
  if (beforeNow(0, 9, 45)) {
    const morning = [segment("focus", 0, 8, 50, 25), segment("break", 0, 8, 75, 5), segment("focus", 0, 8, 80, 25)];
    focusSessions.push({ scope: { kind: "project", projectId: "trabalho" }, settings, startedAt: morning[0].startedAt,
      endedAt: morning.at(-1).endedAt, segments: morning, note: ["Rascunho da apresentação pronto.", "Presentation draft done."][l] });
  }
  const running = now === undefined ? at(0, 10, 31) : iso(now - 9 * 60_000);
  focusSessions.push({ scope: { kind: "tasks", taskIds: ["c14", "c16"] }, settings, startedAt: running, endedAt: null,
    segments: [{ phase: "focus", startedAt: running, endedAt: null, pausedAt: null, pausedMs: 0 }], note: "" });

  return {
    type: "feito-data", schemaVersion: 3, exportedAt: now === undefined ? at(0, 10, 40) : iso(now),
    preferences: { timezone: timeZone, theme: "system", locale, timeFormat: "24h", nickname: ["Marina", "Sam"][l] },
    projects, sections, tasks, labels, taskLabels, occurrences, comments, focusSessions,
  };
}
