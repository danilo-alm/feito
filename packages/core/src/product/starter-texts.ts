import type { Locale } from "../types";

type TaskText = { title: string; description: string };
export type StarterTexts = {
  welcome: TaskText;
  capture: TaskText;
  tour: TaskText;
  project: { name: string; description: string };
  tryIt: string;
  details: TaskText;
  steps: TaskText;
  subtask: string;
  ownStep: string;
  repeat: TaskText;
  move: TaskText;
  makeItYours: string;
  board: TaskText;
  settings: TaskText;
  archive: TaskText;
};

// Each task talks to the person and can be done in the app itself.
// Names in bold are the labels of the interface in that language (`packages/ui/src/i18n`).
export const starterTexts: Record<Locale, StarterTexts> = {
  en: {
    welcome: { title: "Welcome to Feito! Click the circle to complete me", description: "That's all it takes to finish a task. Clicked by accident? Choose **Undo** in the message that appears." },
    capture: { title: "Write down the first thing on your mind", description: "Press `Q` on a keyboard, or tap the **+** button on your phone.\n\nIf you don't pick a project, the task lands here in the Inbox, and you can organize it later." },
    tour: { title: "Take a look at the project I prepared for you", description: "It's called **Getting to know Feito** and it's in your project list. Each task there shows you one thing you can do." },
    project: { name: "Getting to know Feito", description: "A small project to try things out. Change anything you like: nothing here can break." },
    tryIt: "Try it out",
    details: { title: "Open me to see what fits in a task", description: "This is my description. You can write **bold text**, lists and links here.\n\nYou can also give me a date, a priority and labels, or leave a comment for yourself." },
    steps: { title: "Break me into smaller steps", description: "Big tasks are easier to start when you split them up." },
    subtask: "Complete me: I'm a subtask",
    ownStep: "Open the main task and add a step of your own",
    repeat: { title: "Complete me today and I'll be back tomorrow", description: "I repeat every day. Use **Repeat** for habits and bills, daily, weekly or monthly." },
    move: { title: "Move me to the next section", description: "Drag me there, or choose **Move to…** in my menu." },
    makeItYours: "Make it yours",
    board: { title: "See this project as a board", description: "Open the view menu at the top of the project and choose **Board**. Each section becomes a column. You can go back to **List** whenever you want." },
    settings: { title: "Choose your theme and time zone", description: "They're in **Settings**, along with the language. The time zone tells me when your day begins, so check that it's right." },
    archive: { title: "Archive this project when you no longer need me", description: "Open the project menu and choose **Archive project**. If you miss me, I'll be in **Settings**, under **Archived projects**." },
  },
  "pt-BR": {
    welcome: { title: "Boas-vindas ao Feito! Clique no círculo para me concluir", description: "É só isso para terminar uma tarefa. Clicou sem querer? Escolha **Desfazer** na mensagem que aparece." },
    capture: { title: "Anote a primeira coisa que vier à cabeça", description: "Aperte `Q` no teclado ou toque no botão **+** no celular.\n\nSe você não escolher um projeto, a tarefa fica aqui na Entrada, e dá para organizar depois." },
    tour: { title: "Dê uma olhada no projeto que preparei para você", description: "Ele se chama **Conhecendo o Feito** e está na sua lista de projetos. Cada tarefa de lá mostra uma coisa que você pode fazer." },
    project: { name: "Conhecendo o Feito", description: "Um projeto pequeno para experimentar. Mude o que quiser: nada aqui quebra." },
    tryIt: "Experimente",
    details: { title: "Abra-me para ver o que cabe em uma tarefa", description: "Esta é a minha descrição. Aqui você pode escrever **texto em negrito**, listas e links.\n\nVocê também pode me dar uma data, uma prioridade e etiquetas, ou deixar um comentário para você." },
    steps: { title: "Divida-me em passos menores", description: "É mais fácil começar uma tarefa grande quando ela está dividida." },
    subtask: "Conclua-me: sou uma subtarefa",
    ownStep: "Abra a tarefa principal e adicione um passo seu",
    repeat: { title: "Conclua-me hoje e eu volto amanhã", description: "Eu me repito todo dia. Use **Repetir** para hábitos e contas, por dia, semana ou mês." },
    move: { title: "Leve-me para a próxima seção", description: "Arraste-me até lá ou escolha **Mover para…** no meu menu." },
    makeItYours: "Deixe do seu jeito",
    board: { title: "Veja este projeto como um painel", description: "Abra o menu de visualização no topo do projeto e escolha **Painel**. Cada seção vira uma coluna. Você pode voltar para **Lista** quando quiser." },
    settings: { title: "Escolha seu tema e seu fuso horário", description: "Eles ficam em **Ajustes**, junto com o idioma. É o fuso que me diz quando o seu dia começa, então confira se está certo." },
    archive: { title: "Arquive este projeto quando não precisar mais de mim", description: "Abra o menu do projeto e escolha **Arquivar projeto**. Se sentir saudade, estarei em **Ajustes**, em **Projetos arquivados**." },
  },
  "pt-PT": {
    welcome: { title: "Boas-vindas ao Feito! Clique no círculo para me concluir", description: "É só isto para terminar uma tarefa. Clicou sem querer? Escolha **Anular** na mensagem que aparece." },
    capture: { title: "Anote a primeira coisa que lhe vier à cabeça", description: "Prima `Q` no teclado ou toque no botão **+** no telemóvel.\n\nSe não escolher um projeto, a tarefa fica aqui na Entrada, e pode organizá-la depois." },
    tour: { title: "Dê uma vista de olhos ao projeto que preparei para si", description: "Chama-se **Conhecer o Feito** e está na sua lista de projetos. Cada tarefa mostra uma coisa que pode fazer." },
    project: { name: "Conhecer o Feito", description: "Um pequeno projeto para experimentar. Altere o que quiser: aqui nada se estraga." },
    tryIt: "Experimente",
    details: { title: "Abra-me para ver o que cabe numa tarefa", description: "Esta é a minha descrição. Aqui pode escrever **texto a negrito**, listas e ligações.\n\nTambém me pode dar uma data, uma prioridade e etiquetas, ou deixar um comentário para si." },
    steps: { title: "Divida-me em passos mais pequenos", description: "É mais fácil começar uma tarefa grande quando está dividida." },
    subtask: "Conclua-me: sou uma subtarefa",
    ownStep: "Abra a tarefa principal e adicione um passo seu",
    repeat: { title: "Conclua-me hoje e eu volto amanhã", description: "Repito-me todos os dias. Use **Repetir** para hábitos e contas, por dia, semana ou mês." },
    move: { title: "Leve-me para a próxima secção", description: "Arraste-me até lá ou escolha **Mover para…** no meu menu." },
    makeItYours: "Ao seu gosto",
    board: { title: "Veja este projeto como um quadro", description: "Abra o menu de visualização no topo do projeto e escolha **Quadro**. Cada secção passa a ser uma coluna. Pode voltar à **Lista** quando quiser." },
    settings: { title: "Escolha o seu tema e fuso horário", description: "Estão em **Definições**, tal como o idioma. É o fuso que me diz quando começa o seu dia, por isso confirme se está certo." },
    archive: { title: "Arquive este projeto quando já não precisar de mim", description: "Abra o menu do projeto e escolha **Arquivar projeto**. Se tiver saudades, estarei em **Definições**, em **Projetos arquivados**." },
  },
  es: {
    welcome: { title: "¡Te damos la bienvenida a Feito! Haz clic en el círculo para completarme", description: "Así de fácil se termina una tarea. ¿Fue sin querer? Elige **Deshacer** en el mensaje que aparece." },
    capture: { title: "Anota lo primero que se te ocurra", description: "Pulsa `Q` en el teclado o toca el botón **+** en el móvil.\n\nSi no eliges un proyecto, la tarea se queda aquí, en Entrada, y puedes organizarla después." },
    tour: { title: "Echa un vistazo al proyecto que te he preparado", description: "Se llama **Conoce Feito** y está en tu lista de proyectos. Cada tarea te muestra una cosa que puedes hacer." },
    project: { name: "Conoce Feito", description: "Un proyecto pequeño para probar. Cambia lo que quieras: aquí no se rompe nada." },
    tryIt: "Pruébalo",
    details: { title: "Ábreme para ver todo lo que cabe en una tarea", description: "Esta es mi descripción. Aquí puedes escribir **texto en negrita**, listas y enlaces.\n\nTambién puedes ponerme una fecha, una prioridad y etiquetas, o dejarte un comentario." },
    steps: { title: "Divídeme en pasos más pequeños", description: "Es más fácil empezar una tarea grande cuando está dividida." },
    subtask: "Complétame: soy una subtarea",
    ownStep: "Abre la tarea principal y añade un paso tuyo",
    repeat: { title: "Complétame hoy y volveré mañana", description: "Me repito todos los días. Usa **Repetir** para hábitos y facturas, cada día, semana o mes." },
    move: { title: "Llévame a la siguiente sección", description: "Arrástrame hasta allí o elige **Mover a…** en mi menú." },
    makeItYours: "Hazlo tuyo",
    board: { title: "Mira este proyecto como un tablero", description: "Abre el menú de vista en la parte superior del proyecto y elige **Tablero**. Cada sección se convierte en una columna. Puedes volver a **Lista** cuando quieras." },
    settings: { title: "Elige tu tema y tu zona horaria", description: "Están en **Ajustes**, junto con el idioma. La zona horaria me dice cuándo empieza tu día, así que comprueba que sea correcta." },
    archive: { title: "Archiva este proyecto cuando ya no me necesites", description: "Abre el menú del proyecto y elige **Archivar proyecto**. Si me echas de menos, estaré en **Ajustes**, en **Proyectos archivados**." },
  },
  fr: {
    welcome: { title: "Bienvenue dans Feito ! Cliquez sur le cercle pour me terminer", description: "C'est tout ce qu'il faut pour terminer une tâche. Un clic par erreur ? Choisissez **Annuler** dans le message qui s'affiche." },
    capture: { title: "Notez la première chose qui vous vient à l'esprit", description: "Appuyez sur `Q` au clavier ou touchez le bouton **+** sur votre téléphone.\n\nSi vous ne choisissez pas de projet, la tâche arrive ici, dans Réception, et vous pourrez la ranger plus tard." },
    tour: { title: "Jetez un œil au projet que je vous ai préparé", description: "Il s'appelle **Découvrir Feito** et se trouve dans votre liste de projets. Chaque tâche vous montre une chose que vous pouvez faire." },
    project: { name: "Découvrir Feito", description: "Un petit projet pour essayer. Changez ce que vous voulez : rien ne peut casser ici." },
    tryIt: "À essayer",
    details: { title: "Ouvrez-moi pour voir ce que peut contenir une tâche", description: "Voici ma description. Vous pouvez y écrire du **texte en gras**, des listes et des liens.\n\nVous pouvez aussi me donner une date, une priorité et des étiquettes, ou vous laisser un commentaire." },
    steps: { title: "Découpez-moi en petites étapes", description: "Une grande tâche est plus facile à commencer une fois découpée." },
    subtask: "Terminez-moi : je suis une sous-tâche",
    ownStep: "Ouvrez la tâche principale et ajoutez votre propre étape",
    repeat: { title: "Terminez-moi aujourd'hui et je reviendrai demain", description: "Je me répète tous les jours. Utilisez **Répéter** pour vos habitudes et vos factures, chaque jour, semaine ou mois." },
    move: { title: "Déplacez-moi vers la section suivante", description: "Faites-moi glisser jusque-là ou choisissez **Déplacer vers…** dans mon menu." },
    makeItYours: "À votre façon",
    board: { title: "Affichez ce projet sous forme de tableau", description: "Ouvrez le menu d'affichage en haut du projet et choisissez **Tableau**. Chaque section devient une colonne. Vous pouvez revenir à **Liste** quand vous voulez." },
    settings: { title: "Choisissez votre thème et votre fuseau horaire", description: "Ils sont dans **Réglages**, avec la langue. Le fuseau me dit quand votre journée commence : vérifiez qu'il est correct." },
    archive: { title: "Archivez ce projet quand vous n'aurez plus besoin de moi", description: "Ouvrez le menu du projet et choisissez **Archiver le projet**. Si je vous manque, je serai dans **Réglages**, sous **Projets archivés**." },
  },
  it: {
    welcome: { title: "Ti diamo il benvenuto in Feito! Fai clic sul cerchio per completarmi", description: "Basta questo per finire un'attività. Hai fatto clic per sbaglio? Scegli **Annulla** nel messaggio che appare." },
    capture: { title: "Annota la prima cosa che ti viene in mente", description: "Premi `Q` sulla tastiera o tocca il pulsante **+** sul telefono.\n\nSe non scegli un progetto, l'attività finisce qui, in In arrivo, e puoi organizzarla più tardi." },
    tour: { title: "Dai un'occhiata al progetto che ti ho preparato", description: "Si chiama **Alla scoperta di Feito** ed è nel tuo elenco di progetti. Ogni attività ti mostra una cosa che puoi fare." },
    project: { name: "Alla scoperta di Feito", description: "Un piccolo progetto per fare delle prove. Cambia quello che vuoi: qui non si rompe nulla." },
    tryIt: "Prova",
    details: { title: "Aprimi per vedere cosa può contenere un'attività", description: "Questa è la mia descrizione. Qui puoi scrivere **testo in grassetto**, elenchi e link.\n\nPuoi anche darmi una data, una priorità e delle etichette, o lasciarti un commento." },
    steps: { title: "Dividimi in passi più piccoli", description: "È più facile iniziare un'attività grande quando è divisa." },
    subtask: "Completami: sono una sottoattività",
    ownStep: "Apri l'attività principale e aggiungi un passo tuo",
    repeat: { title: "Completami oggi e tornerò domani", description: "Mi ripeto ogni giorno. Usa **Ripeti** per abitudini e bollette, ogni giorno, settimana o mese." },
    move: { title: "Spostami nella sezione successiva", description: "Trascinami fin lì o scegli **Sposta in…** nel mio menu." },
    makeItYours: "A modo tuo",
    board: { title: "Guarda questo progetto come una bacheca", description: "Apri il menu di visualizzazione in cima al progetto e scegli **Bacheca**. Ogni sezione diventa una colonna. Puoi tornare a **Elenco** quando vuoi." },
    settings: { title: "Scegli il tema e il fuso orario", description: "Sono in **Impostazioni**, insieme alla lingua. Il fuso mi dice quando inizia la tua giornata, quindi controlla che sia giusto." },
    archive: { title: "Archivia questo progetto quando non ti servo più", description: "Apri il menu del progetto e scegli **Archivia progetto**. Se ti manco, sarò in **Impostazioni**, in **Progetti archiviati**." },
  },
  de: {
    welcome: { title: "Willkommen bei Feito! Klick auf den Kreis, um mich zu erledigen", description: "Mehr braucht es nicht, um eine Aufgabe abzuschließen. Aus Versehen geklickt? Wähle **Rückgängig** in der Meldung, die erscheint." },
    capture: { title: "Schreib das Erste auf, was dir einfällt", description: "Drücke `Q` auf der Tastatur oder tippe auf dem Handy auf **+**.\n\nWenn du kein Projekt wählst, landet die Aufgabe hier im Eingang, und du kannst sie später einordnen." },
    tour: { title: "Sieh dir das Projekt an, das ich für dich vorbereitet habe", description: "Es heißt **Feito kennenlernen** und steht in deiner Projektliste. Jede Aufgabe dort zeigt dir etwas, das du tun kannst." },
    project: { name: "Feito kennenlernen", description: "Ein kleines Projekt zum Ausprobieren. Ändere, was du willst: Hier kann nichts kaputtgehen." },
    tryIt: "Ausprobieren",
    details: { title: "Öffne mich und sieh, was in eine Aufgabe passt", description: "Das ist meine Beschreibung. Hier kannst du **fetten Text**, Listen und Links schreiben.\n\nDu kannst mir auch ein Datum, eine Priorität und Labels geben oder dir einen Kommentar hinterlassen." },
    steps: { title: "Teile mich in kleinere Schritte auf", description: "Große Aufgaben fangen sich leichter an, wenn sie aufgeteilt sind." },
    subtask: "Erledige mich: Ich bin eine Unteraufgabe",
    ownStep: "Öffne die Hauptaufgabe und füge einen eigenen Schritt hinzu",
    repeat: { title: "Erledige mich heute, und morgen bin ich wieder da", description: "Ich wiederhole mich jeden Tag. Nutze **Wiederholen** für Gewohnheiten und Rechnungen, täglich, wöchentlich oder monatlich." },
    move: { title: "Verschiebe mich in den nächsten Abschnitt", description: "Zieh mich dorthin oder wähle **Verschieben nach…** in meinem Menü." },
    makeItYours: "Nach deinem Geschmack",
    board: { title: "Sieh dir dieses Projekt als Board an", description: "Öffne oben im Projekt das Ansichtsmenü und wähle **Board**. Jeder Abschnitt wird zu einer Spalte. Du kannst jederzeit zur **Liste** zurückkehren." },
    settings: { title: "Wähle dein Design und deine Zeitzone", description: "Beides findest du in den **Einstellungen**, zusammen mit der Sprache. Die Zeitzone sagt mir, wann dein Tag beginnt. Prüfe also, ob sie stimmt." },
    archive: { title: "Archiviere dieses Projekt, wenn du mich nicht mehr brauchst", description: "Öffne das Projektmenü und wähle **Projekt archivieren**. Falls du mich vermisst: Ich bin in den **Einstellungen** unter **Archivierte Projekte**." },
  },
  zh: {
    welcome: { title: "欢迎使用 Feito！点击圆圈即可完成我", description: "完成一个任务就是这么简单。不小心点错了？在出现的消息里选择**撤销**。" },
    capture: { title: "记下脑海里的第一件事", description: "在键盘上按 `Q`，或在手机上点 **+** 按钮。\n\n如果没有选择项目，任务会留在这里的**收件箱**，之后可以再整理。" },
    tour: { title: "看看我为你准备的项目", description: "它叫**认识 Feito**，就在你的项目列表里。里面的每个任务都会教你一件能做的事。" },
    project: { name: "认识 Feito", description: "一个用来上手体验的小项目。随便改动，这里的东西都不会出错。" },
    tryIt: "试试看",
    details: { title: "打开我，看看任务里都能放些什么", description: "这是我的描述。你可以在这里写**加粗文字**、列表和链接。\n\n也可以给我设置日期、优先级和标签，或者给自己留条评论。" },
    steps: { title: "把我拆成更小的步骤", description: "大任务拆解之后更容易开始。" },
    subtask: "完成我：我是一个子任务",
    ownStep: "打开主任务，添加你自己的步骤",
    repeat: { title: "今天完成我，我明天还会回来", description: "我每天重复。用**重复**来设置习惯和账单，可以按天、按周或按月。" },
    move: { title: "把我移到下一个分区", description: "把我拖过去，或在我的菜单里选**移至…**。" },
    makeItYours: "打造你自己的风格",
    board: { title: "把这个项目看成看板", description: "打开项目顶部的视图菜单，选**看板**。每个分区会变成一列。想换回**列表**随时都可以。" },
    settings: { title: "选择你的主题和时区", description: "它们在**设置**里，和语言在一起。时区决定我何时开始新的一天，所以请确认它是对的。" },
    archive: { title: "不再需要我时，归档这个项目", description: "打开项目菜单，选**归档项目**。如果想我了，我在**设置**的**已归档项目**里。" },
  },
};
