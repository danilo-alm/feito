// Fonte do catálogo de ícones de projeto: categorias, nomes e termos de busca. Carregado só pelo seletor.
// Cada linha: id[=nome no Tabler] | pt-BR | en | es | fr | it | de | sinônimos (pt, en, es).
// O id é o valor gravado nos projetos. Depois de editar, rode scripts/generate-project-icons.mjs.
import type { Locale } from "@feito/core/types";
import type { ProjectIcon } from "@feito/core/validation/project-style";

const SOURCE: { label: string; rows: string }[] = [
  { label: "Geral", rows: `
hash|Hashtag|Hashtag|Almohadilla|Hashtag|Hashtag|Hashtag|cerquilha jogo da velha number numeral
folder|Pasta|Folder|Carpeta|Dossier|Cartella|Ordner|arquivos files directory archivos
star|Estrela|Star|Estrella|Étoile|Stella|Stern|favorito favorite
heart|Coração|Heart|Corazón|Cœur|Cuore|Herz|amor love
flag|Bandeira|Flag|Bandera|Drapeau|Bandiera|Flagge|meta marco milestone hito
bookmark|Marcador|Bookmark|Marcador|Signet|Segnalibro|Lesezeichen|salvo saved guardado
target|Alvo|Target|Objetivo|Cible|Bersaglio|Ziel|meta foco goal focus diana
bulb|Ideia|Idea|Idea|Idée|Idea|Idee|lâmpada light bulb bombilla inspiração
rocket|Foguete|Rocket|Cohete|Fusée|Razzo|Rakete|lançamento launch startup lanzamiento
trophy|Troféu|Trophy|Trofeo|Trophée|Trofeo|Pokal|prêmio vitória award win premio
bolt|Raio|Lightning|Rayo|Éclair|Fulmine|Blitz|energia energy rápido fast electricidad
fire=flame|Fogo|Fire|Fuego|Feu|Fuoco|Feuer|chama flame hot urgente llama
calendar|Calendário|Calendar|Calendario|Calendrier|Calendario|Kalender|agenda data date fecha
clock|Relógio|Clock|Reloj|Horloge|Orologio|Uhr|hora tempo time tiempo
hourglass|Ampulheta|Hourglass|Reloj de arena|Sablier|Clessidra|Sanduhr|espera prazo wait deadline
alarm|Despertador|Alarm clock|Despertador|Réveil|Sveglia|Wecker|alarme lembrete reminder alarma
bell|Sino|Bell|Campana|Cloche|Campana|Glocke|aviso notificação notification
checklist|Lista|Checklist|Lista|Liste|Lista|Checkliste|tarefas tasks todo tareas
list-check|Afazeres|To-dos|Pendientes|À faire|Da fare|Aufgaben|tarefas tasks rotina routine
inbox|Bandeja|Tray|Bandeja|Bac|Vassoio|Ablage|entrada inbox
archive|Arquivo|Archive|Archivo|Archives|Archivio|Archiv|guardar store histórico
box|Caixa|Box|Caja|Boîte|Scatola|Kiste|cubo pacote package
package|Pacote|Package|Paquete|Colis|Pacco|Paket|entrega encomenda delivery envío
tag|Etiqueta|Tag|Etiqueta|Étiquette|Etichetta|Etikett|preço label price
pinned|Tachinha|Pushpin|Chincheta|Punaise|Puntina|Reißzwecke|fixado pin fijado
paperclip|Clipe|Paperclip|Clip|Trombone|Graffetta|Büroklammer|anexo attachment adjunto
lock|Cadeado|Lock|Candado|Cadenas|Lucchetto|Schloss|privado senha private password
key|Chave|Key|Llave|Clé|Chiave|Schlüssel|acesso access acceso
shield|Escudo|Shield|Escudo|Bouclier|Scudo|Schild|segurança proteção security seguridad
eye|Olho|Eye|Ojo|Œil|Occhio|Auge|ver observar watch mirar
infinity|Infinito|Infinity|Infinito|Infini|Infinito|Unendlich|sempre forever siempre
recycle|Reciclagem|Recycling|Reciclaje|Recyclage|Riciclo|Recycling|sustentabilidade sustainability hábito
trash|Lixeira|Trash|Papelera|Corbeille|Cestino|Papierkorb|lixo bin basura` },
  { label: "Trabalho", rows: `
briefcase|Maleta|Briefcase|Maletín|Mallette|Valigetta|Aktentasche|trabalho emprego work job business trabajo
chart=chart-bar|Gráfico|Chart|Gráfico|Graphique|Grafico|Diagramm|dados métricas data metrics datos
chart-line|Tendência|Trend|Tendencia|Tendance|Andamento|Trend|crescimento growth crecimiento gráfico
chart-pie|Gráfico de pizza|Pie chart|Gráfico circular|Camembert|Grafico a torta|Kreisdiagramm|relatório report informe
presentation|Apresentação|Presentation|Presentación|Présentation|Presentazione|Präsentation|slides palestra talk charla
clipboard|Prancheta|Clipboard|Portapapeles|Presse-papiers|Portablocco|Klemmbrett|formulário form
file-text|Documento|Document|Documento|Document|Documento|Dokument|texto contrato contract
report|Relatório|Report|Informe|Rapport|Rapporto|Bericht|análise analysis
signature|Assinatura|Signature|Firma|Signature|Firma|Unterschrift|contrato contract
id-badge|Crachá|Badge|Credencial|Badge|Badge|Ausweis|identidade funcionário employee empleado
building|Prédio|Building|Edificio|Immeuble|Edificio|Gebäude|empresa escritório office company oficina
building-store|Loja|Store|Tienda|Magasin|Negozio|Laden|comércio shop negócio
building-factory|Fábrica|Factory|Fábrica|Usine|Fabbrica|Fabrik|indústria industry
building-warehouse|Depósito|Warehouse|Almacén|Entrepôt|Magazzino|Lager|estoque stock inventory galpão
speakerphone|Megafone|Megaphone|Megáfono|Mégaphone|Megafono|Megafon|marketing anúncio campaign campaña
ad|Anúncio|Ad|Publicidad|Publicité|Pubblicità|Werbung|marketing propaganda advertising
affiliate|Rede|Network|Red|Réseau|Rete|Netzwerk|conexões connections afiliados
sitemap|Organograma|Org chart|Organigrama|Organigramme|Organigramma|Organigramm|estrutura hierarquia structure
timeline|Linha do tempo|Timeline|Cronología|Chronologie|Cronologia|Zeitachse|cronograma roadmap
layout-kanban|Kanban|Kanban|Kanban|Kanban|Kanban|Kanban|quadro board tablero painel
stack-2|Camadas|Layers|Capas|Couches|Livelli|Ebenen|pilha stack
puzzle|Quebra-cabeça|Puzzle|Rompecabezas|Puzzle|Puzzle|Puzzle|peça solução solution
scale|Balança|Scales|Balanza|Balance|Bilancia|Waage|justiça direito advogado law legal justicia
gavel|Martelo de juiz|Gavel|Mazo|Marteau de juge|Martelletto|Richterhammer|justiça processo tribunal court
certificate|Certificado|Certificate|Certificado|Certificat|Certificato|Zertifikat|diploma curso
printer|Impressora|Printer|Impresora|Imprimante|Stampante|Drucker|imprimir print
helmet|Capacete|Helmet|Casco|Casque|Casco|Helm|obra construção construction` },
  { label: "Estudos e ciência", rows: `
graduation=school|Estudos|Study|Estudios|Études|Studio|Studium|faculdade escola formatura school university college universidad
book|Livro|Book|Libro|Livre|Libro|Buch|leitura reading lectura
books|Livros|Books|Libros|Livres|Libri|Bücher|biblioteca library
notebook|Caderno|Notebook|Cuaderno|Cahier|Quaderno|Heft|diário journal notas
note|Nota|Note|Nota|Note|Nota|Notiz|anotação lembrete memo
pencil|Lápis|Pencil|Lápiz|Crayon|Matita|Bleistift|escrever editar write escribir
writing|Escrita|Writing|Escritura|Écriture|Scrittura|Schreiben|caneta pen redação escribir
ruler-2|Régua|Ruler|Regla|Règle|Righello|Lineal|medida measure medir
backpack|Mochila|Backpack|Mochila|Sac à dos|Zaino|Rucksack|escola viagem school
chalkboard|Lousa|Chalkboard|Pizarra|Tableau|Lavagna|Tafel|aula quadro class lesson clase
abacus|Ábaco|Abacus|Ábaco|Boulier|Abaco|Abakus|contar matemática math
calculator|Calculadora|Calculator|Calculadora|Calculatrice|Calcolatrice|Taschenrechner|matemática contas math
math|Matemática|Math|Matemáticas|Maths|Matematica|Mathe|números cálculo numbers
language|Idiomas|Languages|Idiomas|Langues|Lingue|Sprachen|tradução inglês translation traducción
abc|Alfabeto|Alphabet|Alfabeto|Alphabet|Alfabeto|Alphabet|letras letters
news|Jornal|Newspaper|Periódico|Journal|Giornale|Zeitung|notícias artigo noticias
quote|Citação|Quote|Cita|Citation|Citazione|Zitat|frase aspas
atom|Átomo|Atom|Átomo|Atome|Atomo|Atom|física physics ciência science
flask|Frasco|Flask|Matraz|Fiole|Beuta|Kolben|química laboratório chemistry lab experimento
microscope|Microscópio|Microscope|Microscopio|Microscope|Microscopio|Mikroskop|biologia biology pesquisa research
telescope|Telescópio|Telescope|Telescopio|Télescope|Telescopio|Teleskop|astronomia astronomy
dna|DNA|DNA|ADN|ADN|DNA|DNA|genética biologia genetics
magnet|Ímã|Magnet|Imán|Aimant|Magnete|Magnet|atração
planet|Planeta|Planet|Planeta|Planète|Pianeta|Planet|espaço space saturno
satellite|Satélite|Satellite|Satélite|Satellite|Satellite|Satellit|espaço space` },
  { label: "Finanças e compras", rows: `
wallet|Carteira|Wallet|Cartera|Portefeuille|Portafoglio|Geldbörse|dinheiro finanças money finance
coin|Dinheiro|Money|Dinero|Argent|Denaro|Geld|moeda coin moneda
coins|Moedas|Coins|Monedas|Pièces|Monete|Münzen|dinheiro money
cash|Notas|Cash|Efectivo|Espèces|Contanti|Bargeld|dinheiro money billetes
moneybag|Saco de dinheiro|Money bag|Bolsa de dinero|Sac d’argent|Sacco di soldi|Geldsack|investimento salário salary sueldo
pig-money|Cofrinho|Piggy bank|Hucha|Tirelire|Salvadanaio|Sparschwein|poupança economia savings ahorro
credit-card|Cartão|Credit card|Tarjeta|Carte bancaire|Carta di credito|Kreditkarte|crédito pagamento payment pago
building-bank|Banco|Bank|Banco|Banque|Banca|Bank|finanças finance governo
receipt|Recibo|Receipt|Recibo|Reçu|Ricevuta|Beleg|conta nota fiscal bill factura
tax|Imposto|Tax|Impuestos|Impôts|Tasse|Steuern|IR taxes declaração
percentage|Porcentagem|Percentage|Porcentaje|Pourcentage|Percentuale|Prozent|juros desconto discount
currency-bitcoin|Bitcoin|Bitcoin|Bitcoin|Bitcoin|Bitcoin|Bitcoin|cripto crypto
businessplan|Orçamento|Budget|Presupuesto|Budget|Bilancio|Budget|plano contas plan
vault|Cofre|Safe|Caja fuerte|Coffre-fort|Cassaforte|Tresor|segurança reserva
cart=shopping-cart|Compras|Shopping|Compras|Achats|Spesa|Einkaufen|carrinho mercado supermarket groceries
basket|Cesta|Basket|Cesta|Panier|Cestino della spesa|Korb|mercado feira market
shopping-bag|Sacola|Shopping bag|Bolsa|Sac|Borsa|Tasche|compras loja shop
barcode|Código de barras|Barcode|Código de barras|Code-barres|Codice a barre|Barcode|produto product
discount|Desconto|Discount|Descuento|Remise|Sconto|Rabatt|promoção oferta sale
gift|Presente|Gift|Regalo|Cadeau|Regalo|Geschenk|aniversário birthday
diamond|Diamante|Diamond|Diamante|Diamant|Diamante|Diamant|joia jewel joya` },
  { label: "Casa", rows: `
home|Casa|Home|Casa|Maison|Casa|Zuhause|lar moradia house hogar
door|Porta|Door|Puerta|Porte|Porta|Tür|entrada mudança
sofa|Sofá|Sofa|Sofá|Canapé|Divano|Sofa|sala móveis living room furniture
armchair|Poltrona|Armchair|Sillón|Fauteuil|Poltrona|Sessel|móveis descanso furniture
bed|Cama|Bed|Cama|Lit|Letto|Bett|quarto dormir sono sleep dormitorio
lamp|Luminária|Lamp|Lámpara|Lampe|Lampada|Lampe|luz abajur light
desk|Escrivaninha|Desk|Escritorio|Bureau|Scrivania|Schreibtisch|mesa home office
bath|Banheira|Bathtub|Bañera|Baignoire|Vasca|Badewanne|banho banheiro bathroom baño
toilet-paper|Papel higiênico|Toilet paper|Papel higiénico|Papier toilette|Carta igienica|Toilettenpapier|banheiro bathroom baño
fridge|Geladeira|Fridge|Nevera|Réfrigérateur|Frigorifero|Kühlschrank|cozinha kitchen cocina
cooker|Fogão|Stove|Cocina|Cuisinière|Fornelli|Herd|cozinha forno oven kitchen
wash-machine|Máquina de lavar|Washing machine|Lavadora|Lave-linge|Lavatrice|Waschmaschine|lavanderia roupa laundry ropa
vacuum-cleaner|Aspirador|Vacuum cleaner|Aspiradora|Aspirateur|Aspirapolvere|Staubsauger|limpeza faxina cleaning limpieza
bucket|Balde|Bucket|Cubo|Seau|Secchio|Eimer|limpeza faxina cleaning limpieza
spray|Spray|Spray|Espray|Spray|Spray|Spray|limpeza cleaning limpieza
hanger|Cabide|Hanger|Percha|Cintre|Gruccia|Kleiderbügel|roupa armário clothes wardrobe ropa
ironing|Ferro de passar|Iron|Plancha|Fer à repasser|Ferro da stiro|Bügeleisen|roupa laundry
wrench=tool|Ferramentas|Tools|Herramientas|Outils|Attrezzi|Werkzeug|conserto chave inglesa repair wrench reparación
tools|Oficina|Workshop|Taller|Atelier|Officina|Werkstatt|ferramentas manutenção maintenance
hammer|Martelo|Hammer|Martillo|Marteau|Martello|Hammer|reforma obra renovation
paint|Rolo de pintura|Paint roller|Rodillo|Rouleau à peinture|Rullo|Farbroller|pintar parede reforma wall
ladder|Escada|Ladder|Escalera|Échelle|Scala|Leiter|reforma obra
wall|Parede|Wall|Pared|Mur|Muro|Wand|tijolo obra brick construção
shovel|Pá|Shovel|Pala|Pelle|Pala|Schaufel|jardim garden jardín
garden-cart|Carrinho de mão|Wheelbarrow|Carretilla|Brouette|Carriola|Schubkarre|jardim garden jardín
fence|Cerca|Fence|Valla|Clôture|Recinto|Zaun|quintal yard
plug|Tomada|Plug|Enchufe|Prise|Spina|Stecker|energia elétrica power electricity
droplet|Gota|Droplet|Gota|Goutte|Goccia|Tropfen|água water agua
smart-home|Casa inteligente|Smart home|Casa inteligente|Maison connectée|Casa smart|Smart Home|automação automation` },
  { label: "Saúde e bem-estar", rows: `
pulse=activity|Saúde|Health|Salud|Santé|Salute|Gesundheit|atividade sinais vitais activity
medical=medical-cross|Médico|Medical|Médico|Médical|Medico|Medizin|cruz hospital doctor
heartbeat|Batimentos|Heartbeat|Latidos|Pouls|Battito|Herzschlag|cardio cardiologia
stethoscope|Estetoscópio|Stethoscope|Estetoscopio|Stéthoscope|Stetoscopio|Stethoskop|consulta médico doctor
pill|Remédio|Pill|Pastilla|Comprimé|Pillola|Tablette|medicamento medicine farmácia medicina
vaccine|Vacina|Vaccine|Vacuna|Vaccin|Vaccino|Impfung|injeção seringa syringe
first-aid-kit|Primeiros socorros|First aid kit|Botiquín|Trousse de secours|Pronto soccorso|Erste Hilfe|emergência emergency
ambulance|Ambulância|Ambulance|Ambulancia|Ambulance|Ambulanza|Krankenwagen|emergência emergency
building-hospital|Hospital|Hospital|Hospital|Hôpital|Ospedale|Krankenhaus|clínica clinic
dental|Dente|Tooth|Diente|Dent|Dente|Zahn|dentista odontologia dentist
eyeglass|Óculos|Glasses|Gafas|Lunettes|Occhiali|Brille|visão oftalmologista vision
ear|Orelha|Ear|Oreja|Oreille|Orecchio|Ohr|ouvido audição hearing oído
brain|Cérebro|Brain|Cerebro|Cerveau|Cervello|Gehirn|mente psicologia terapia mind therapy
lungs|Pulmões|Lungs|Pulmones|Poumons|Polmoni|Lunge|respiração breathing
bone|Osso|Bone|Hueso|Os|Osso|Knochen|ortopedia cachorro dog
wheelchair|Cadeira de rodas|Wheelchair|Silla de ruedas|Fauteuil roulant|Sedia a rotelle|Rollstuhl|acessibilidade accessibility
baby-carriage|Carrinho de bebê|Stroller|Cochecito|Poussette|Passeggino|Kinderwagen|filho gravidez baby bebé
baby-bottle|Mamadeira|Baby bottle|Biberón|Biberon|Biberon|Babyflasche|bebê filho baby bebé
yoga|Ioga|Yoga|Yoga|Yoga|Yoga|Yoga|meditação meditation meditación
massage|Massagem|Massage|Masaje|Massage|Massaggio|Massage|spa relaxar relax
zzz|Sono|Sleep|Sueño|Sommeil|Sonno|Schlaf|dormir descanso rest
perfume|Perfume|Perfume|Perfume|Parfum|Profumo|Parfüm|beleza beauty belleza
razor|Barbeador|Razor|Afeitadora|Rasoir|Rasoio|Rasierer|barba beard
smoking-no|Parar de fumar|Quit smoking|Dejar de fumar|Arrêter de fumer|Smettere di fumare|Rauchfrei|cigarro cigarette` },
  { label: "Esportes", rows: `
dumbbell=barbell|Academia|Gym|Gimnasio|Musculation|Palestra|Fitnessstudio|musculação treino peso workout weights
run|Corrida|Running|Correr|Course|Corsa|Laufen|correr maratona marathon
walk|Caminhada|Walking|Caminar|Marche|Camminata|Gehen|andar passos steps
stretching|Alongamento|Stretching|Estiramiento|Étirement|Stretching|Dehnen|mobilidade pilates
swimming|Natação|Swimming|Natación|Natation|Nuoto|Schwimmen|piscina pool nadar
bike|Bicicleta|Bicycle|Bicicleta|Vélo|Bicicletta|Fahrrad|ciclismo pedal cycling
trekking|Trilha|Hiking|Senderismo|Randonnée|Trekking|Wandern|caminhada trail
ball-football|Futebol|Soccer|Fútbol|Football|Calcio|Fußball|bola ball football
ball-american-football|Futebol americano|American football|Fútbol americano|Football américain|Football americano|American Football|nfl rugby
ball-basketball|Basquete|Basketball|Baloncesto|Basket|Basket|Basketball|bola ball
ball-volleyball|Vôlei|Volleyball|Voleibol|Volley|Pallavolo|Volleyball|bola ball
ball-tennis|Tênis|Tennis|Tenis|Tennis|Tennis|Tennis|raquete racket beach tennis
ball-baseball|Beisebol|Baseball|Béisbol|Baseball|Baseball|Baseball|bola ball
ping-pong|Pingue-pongue|Ping-pong|Ping-pong|Ping-pong|Ping-pong|Tischtennis|tênis de mesa table tennis
golf|Golfe|Golf|Golf|Golf|Golf|Golf|clube
bowling|Boliche|Bowling|Bolos|Bowling|Bowling|Bowling|pinos
karate|Artes marciais|Martial arts|Artes marciales|Arts martiaux|Arti marziali|Kampfsport|karatê judô luta jiu-jitsu
gymnastics|Ginástica|Gymnastics|Gimnasia|Gymnastique|Ginnastica|Turnen|acrobacia
skateboard|Skate|Skateboard|Monopatín|Skateboard|Skateboard|Skateboard|skating
roller-skating|Patins|Roller skates|Patines|Rollers|Pattini|Rollschuhe|patinação
snowboarding|Snowboard|Snowboarding|Snowboard|Snowboard|Snowboard|Snowboard|neve esqui ski snow
kayak|Caiaque|Kayak|Kayak|Kayak|Kayak|Kajak|remo rowing canoagem
scuba-mask|Mergulho|Diving|Buceo|Plongée|Immersione|Tauchen|snorkel mar sea
stopwatch|Cronômetro|Stopwatch|Cronómetro|Chronomètre|Cronometro|Stoppuhr|tempo treino timer
medal|Medalha|Medal|Medalla|Médaille|Medaglia|Medaille|prêmio conquista award
award|Conquista|Award|Logro|Récompense|Riconoscimento|Auszeichnung|prêmio medalha achievement` },
  { label: "Comida e bebida", rows: `
utensils=tools-kitchen-2|Comida|Food|Comida|Repas|Cibo|Essen|restaurante refeição restaurant meal garfo faca
chef-hat|Chef|Chef|Chef|Chef|Chef|Koch|cozinhar receita cook recipe cocinar
coffee|Café|Coffee|Café|Café|Caffè|Kaffee|xícara cup taza
teapot|Chá|Tea|Té|Thé|Tè|Tee|bule chaleira
bread|Pão|Bread|Pan|Pain|Pane|Brot|padaria bakery panadería
pizza|Pizza|Pizza|Pizza|Pizza|Pizza|Pizza|lanche fatia
burger|Hambúrguer|Burger|Hamburguesa|Burger|Hamburger|Burger|lanche fast food
bowl-chopsticks|Comida asiática|Asian food|Comida asiática|Cuisine asiatique|Cibo asiatico|Asiatisches Essen|hashi sushi lámen ramen
soup|Sopa|Soup|Sopa|Soupe|Zuppa|Suppe|caldo
salad|Salada|Salad|Ensalada|Salade|Insalata|Salat|dieta diet saudável healthy
meat|Carne|Meat|Carne|Viande|Carne|Fleisch|churrasco barbecue
grill|Churrasqueira|Grill|Parrilla|Barbecue|Griglia|Grill|churrasco barbecue bbq asado
egg|Ovo|Egg|Huevo|Œuf|Uovo|Ei|café da manhã breakfast
cheese|Queijo|Cheese|Queso|Fromage|Formaggio|Käse|laticínio dairy
milk|Leite|Milk|Leche|Lait|Latte|Milch|laticínio dairy
apple|Maçã|Apple|Manzana|Pomme|Mela|Apfel|fruta nutrição fruit
banana|Banana|Banana|Plátano|Banane|Banana|Banane|fruta fruit
cherry|Cereja|Cherry|Cereza|Cerise|Ciliegia|Kirsche|fruta fruit
lemon|Limão|Lemon|Limón|Citron|Limone|Zitrone|fruta fruit
grape|Uva|Grape|Uva|Raisin|Uva|Traube|fruta vinho fruit wine
avocado|Abacate|Avocado|Aguacate|Avocat|Avocado|Avocado|fruta fruit
carrot|Cenoura|Carrot|Zanahoria|Carotte|Carota|Karotte|legume horta vegetable verdura
pepper|Pimenta|Pepper|Chile|Piment|Peperoncino|Chili|picante spicy
cake|Bolo|Cake|Tarta|Gâteau|Torta|Kuchen|aniversário festa birthday party cumpleaños
cookie|Biscoito|Cookie|Galleta|Biscuit|Biscotto|Keks|bolacha doce
ice-cream|Sorvete|Ice cream|Helado|Glace|Gelato|Eis|sobremesa dessert
candy|Doce|Candy|Caramelo|Bonbon|Caramella|Bonbon|bala sweet
beer|Cerveja|Beer|Cerveza|Bière|Birra|Bier|bar chope happy hour
glass-full|Vinho|Wine|Vino|Vin|Vino|Wein|taça glass copa
glass-cocktail|Coquetel|Cocktail|Cóctel|Cocktail|Cocktail|Cocktail|drinque bar drink` },
  { label: "Viagem e transporte", rows: `
plane|Viagem|Travel|Viaje|Voyage|Viaggio|Reise|avião voo flight airplane avión
luggage|Bagagem|Luggage|Equipaje|Bagages|Bagagli|Gepäck|mala viagem suitcase maleta
e-passport|Passaporte|Passport|Pasaporte|Passeport|Passaporto|Reisepass|visto visa
map|Mapa|Map|Mapa|Carte|Mappa|Karte|roteiro itinerary
pin=map-pin|Lugar|Place|Lugar|Lieu|Luogo|Ort|local endereço location address
compass|Bússola|Compass|Brújula|Boussole|Bussola|Kompass|direção explorar explore
route|Rota|Route|Ruta|Itinéraire|Percorso|Route|caminho trajeto path
road|Estrada|Road|Carretera|Route nationale|Strada|Straße|rodovia highway
car|Carro|Car|Coche|Voiture|Auto|Auto|automóvel vehicle auto
steering-wheel|Volante|Steering wheel|Volante|Volant|Volante|Lenkrad|dirigir CNH driving
gas-station|Posto|Gas station|Gasolinera|Station-service|Benzinaio|Tankstelle|combustível gasolina fuel
charging-pile|Recarga|Charging station|Estación de carga|Borne de recharge|Colonnina|Ladesäule|carro elétrico electric car
motorbike|Moto|Motorcycle|Moto|Moto|Moto|Motorrad|motocicleta
scooter|Patinete|Scooter|Patinete|Trottinette|Monopattino|Roller|mobilidade
bus|Ônibus|Bus|Autobús|Bus|Autobus|Bus|transporte transit
train|Trem|Train|Tren|Train|Treno|Zug|metrô ferrovia subway
truck|Caminhão|Truck|Camión|Camion|Camion|Lastwagen|frete mudança moving
truck-delivery|Entrega|Delivery|Entrega|Livraison|Consegna|Lieferung|frete transporte shipping
camper|Motorhome|Camper|Autocaravana|Camping-car|Camper|Wohnmobil|trailer van acampar
ship|Navio|Ship|Barco|Navire|Nave|Schiff|cruzeiro cruise crucero
sailboat|Veleiro|Sailboat|Velero|Voilier|Barca a vela|Segelboot|barco vela boat
anchor|Âncora|Anchor|Ancla|Ancre|Ancora|Anker|porto mar port
helicopter|Helicóptero|Helicopter|Helicóptero|Hélicoptère|Elicottero|Hubschrauber|voo flight
drone|Drone|Drone|Dron|Drone|Drone|Drohne|filmagem
air-balloon|Balão|Hot-air balloon|Globo aerostático|Montgolfière|Mongolfiera|Heißluftballon|passeio aventura
parking|Estacionamento|Parking|Aparcamiento|Parking|Parcheggio|Parkplatz|vaga garagem
traffic-lights|Semáforo|Traffic lights|Semáforo|Feu tricolore|Semaforo|Ampel|trânsito traffic
ticket|Ingresso|Ticket|Entrada|Billet|Biglietto|Ticket|bilhete show evento event
tent|Barraca|Tent|Tienda de campaña|Tente|Tenda|Zelt|acampamento camping
campfire|Fogueira|Campfire|Hoguera|Feu de camp|Falò|Lagerfeuer|acampamento camping` },
  { label: "Lugares", rows: `
globe=world|Mundo|World|Mundo|Monde|Mondo|Welt|globo terra internet earth website
beach|Praia|Beach|Playa|Plage|Spiaggia|Strand|férias mar vacation vacaciones
pool|Piscina|Pool|Piscina|Piscine|Piscina|Schwimmbad|nadar swim
building-skyscraper|Cidade|City|Ciudad|Ville|Città|Stadt|arranha-céu skyscraper metrópole
building-community|Condomínio|Apartments|Comunidad|Résidence|Condominio|Wohnanlage|bairro prédio neighborhood
building-cottage|Chalé|Cottage|Cabaña|Chalet|Chalet|Hütte|cabana sítio cabin
building-castle|Castelo|Castle|Castillo|Château|Castello|Burg|medieval fantasia
building-church|Igreja|Church|Iglesia|Église|Chiesa|Kirche|religião casamento religion
building-mosque|Mesquita|Mosque|Mezquita|Mosquée|Moschea|Moschee|religião religion
building-lighthouse|Farol|Lighthouse|Faro|Phare|Faro|Leuchtturm|costa coast
building-bridge|Ponte|Bridge|Puente|Pont|Ponte|Brücke|engenharia
building-carousel|Parque de diversões|Amusement park|Parque de atracciones|Fête foraine|Luna park|Freizeitpark|roda-gigante passeio
building-stadium|Estádio|Stadium|Estadio|Stade|Stadio|Stadion|arena jogo
building-monument|Monumento|Monument|Monumento|Monument|Monumento|Denkmal|turismo tourism` },
  { label: "Natureza e clima", rows: `
leaf|Folha|Leaf|Hoja|Feuille|Foglia|Blatt|natureza ecologia nature
plant|Planta|Plant|Planta|Plante|Pianta|Pflanze|vaso jardim garden
seedling|Muda|Seedling|Brote|Jeune pousse|Germoglio|Keimling|horta crescer grow
flower|Flor|Flower|Flor|Fleur|Fiore|Blume|jardim garden
tree|Árvore|Tree|Árbol|Arbre|Albero|Baum|floresta forest
trees|Floresta|Forest|Bosque|Forêt|Foresta|Wald|árvores parque park
cactus|Cacto|Cactus|Cactus|Cactus|Cactus|Kaktus|deserto suculenta
clover|Trevo|Clover|Trébol|Trèfle|Trifoglio|Klee|sorte luck suerte
mushroom|Cogumelo|Mushroom|Seta|Champignon|Fungo|Pilz|fungo
wheat|Trigo|Wheat|Trigo|Blé|Grano|Weizen|agricultura fazenda farm
mountain|Montanha|Mountain|Montaña|Montagne|Montagna|Berg|escalada climbing
volcano|Vulcão|Volcano|Volcán|Volcan|Vulcano|Vulkan|lava
ripple|Ondas|Waves|Olas|Vagues|Onde|Wellen|mar água sea water
sun|Sol|Sun|Sol|Soleil|Sole|Sonne|verão dia summer
sunrise|Amanhecer|Sunrise|Amanecer|Lever du soleil|Alba|Sonnenaufgang|manhã morning
moon|Lua|Moon|Luna|Lune|Luna|Mond|noite night
stars|Estrelas|Stars|Estrellas|Étoiles|Stelle|Sterne|noite céu sky
cloud|Nuvem|Cloud|Nube|Nuage|Nuvola|Wolke|tempo weather
cloud-rain|Chuva|Rain|Lluvia|Pluie|Pioggia|Regen|tempo weather
cloud-storm|Tempestade|Storm|Tormenta|Orage|Temporale|Gewitter|raio weather
umbrella|Guarda-chuva|Umbrella|Paraguas|Parapluie|Ombrello|Regenschirm|chuva seguro insurance
snowflake|Floco de neve|Snowflake|Copo de nieve|Flocon|Fiocco di neve|Schneeflocke|inverno frio winter
rainbow|Arco-íris|Rainbow|Arcoíris|Arc-en-ciel|Arcobaleno|Regenbogen|orgulho pride
wind|Vento|Wind|Viento|Vent|Vento|Wind|ar air
temperature|Temperatura|Temperature|Temperatura|Température|Temperatura|Temperatur|termômetro thermometer` },
  { label: "Animais", rows: `
paw|Pet|Pet|Mascota|Animal de compagnie|Animale domestico|Haustier|pata animal veterinário vet
dog|Cachorro|Dog|Perro|Chien|Cane|Hund|cão pet puppy
cat|Gato|Cat|Gato|Chat|Gatto|Katze|felino pet kitten
fish|Peixe|Fish|Pez|Poisson|Pesce|Fisch|aquário pesca fishing
horse|Cavalo|Horse|Caballo|Cheval|Cavallo|Pferd|equitação riding
pig|Porco|Pig|Cerdo|Cochon|Maiale|Schwein|fazenda farm
deer|Cervo|Deer|Ciervo|Cerf|Cervo|Hirsch|veado rena reindeer
butterfly|Borboleta|Butterfly|Mariposa|Papillon|Farfalla|Schmetterling|inseto insect
bug|Inseto|Bug|Insecto|Insecte|Insetto|Käfer|erro bicho error
spider|Aranha|Spider|Araña|Araignée|Ragno|Spinne|teia web
feather|Pena|Feather|Pluma|Plume|Piuma|Feder|pássaro ave bird escrita
bat|Morcego|Bat|Murciélago|Chauve-souris|Pipistrello|Fledermaus|noite halloween
dog-bowl|Ração|Pet food|Comida para mascotas|Gamelle|Ciotola|Futternapf|tigela pet bowl` },
  { label: "Arte, música e jogos", rows: `
palette|Arte|Art|Arte|Art|Arte|Kunst|pintura cores painting design
brush|Pincel|Brush|Pincel|Pinceau|Pennello|Pinsel|pintura arte painting
color-swatch|Amostras de cor|Color swatches|Muestras de color|Nuancier|Campioni colore|Farbmuster|design paleta
camera|Câmera|Camera|Cámara|Appareil photo|Fotocamera|Kamera|fotografia photography foto
photo|Imagem|Image|Imagen|Image|Immagine|Bild|foto galeria picture gallery
film=video|Vídeo|Video|Vídeo|Vidéo|Video|Video|filmagem gravação recording youtube
movie|Filme|Movie|Película|Film|Film|Film|cinema série film series
device-tv|TV|TV|Tele|Télé|TV|Fernseher|televisão série television
masks-theater|Teatro|Theater|Teatro|Théâtre|Teatro|Theater|máscaras drama peça
music|Música|Music|Música|Musique|Musica|Musik|nota canção song
headphones|Fones|Headphones|Auriculares|Casque audio|Cuffie|Kopfhörer|ouvir podcast listen
microphone|Microfone|Microphone|Micrófono|Micro|Microfono|Mikrofon|podcast cantar sing voz
guitar-pick|Palheta|Guitar pick|Púa|Médiator|Plettro|Plektrum|guitarra violão guitar
piano|Piano|Piano|Piano|Piano|Pianoforte|Klavier|teclado keyboard
vinyl|Vinil|Vinyl|Vinilo|Vinyle|Vinile|Schallplatte|disco record dj
metronome|Metrônomo|Metronome|Metrónomo|Métronome|Metronomo|Metronom|ritmo rhythm
radio|Rádio|Radio|Radio|Radio|Radio|Radio|som música
gamepad=device-gamepad-2|Jogos|Games|Juegos|Jeux|Giochi|Spiele|videogame controle controller
dice=dice-5|Dado|Dice|Dado|Dé|Dado|Würfel|jogo de tabuleiro board game rpg
chess|Xadrez|Chess|Ajedrez|Échecs|Scacchi|Schach|estratégia strategy
cards|Cartas|Cards|Cartas|Cartes|Carte|Karten|baralho jogo
meeple|Jogo de tabuleiro|Board game|Juego de mesa|Jeu de société|Gioco da tavolo|Brettspiel|peão
lego|Blocos de montar|Building bricks|Bloques|Briques|Mattoncini|Bausteine|brinquedo toy juguete
horse-toy|Brinquedo|Toy|Juguete|Jouet|Giocattolo|Spielzeug|criança infância child
windmill|Cata-vento|Pinwheel|Molinillo|Moulin à vent|Girandola|Windrad|brinquedo criança toy
scissors|Tesoura|Scissors|Tijeras|Ciseaux|Forbici|Schere|corte artesanato craft cabelo
needle-thread|Costura|Sewing|Costura|Couture|Cucito|Nähen|agulha linha needle
yarn|Tricô|Knitting|Tejido|Tricot|Maglia|Stricken|lã crochê crochet wool
shirt|Camiseta|T-shirt|Camiseta|T-shirt|Maglietta|T-Shirt|roupa moda clothes fashion
shoe|Sapato|Shoe|Zapato|Chaussure|Scarpa|Schuh|tênis calçado sneaker
wand|Varinha|Magic wand|Varita|Baguette magique|Bacchetta magica|Zauberstab|mágica magic
sword|Espada|Sword|Espada|Épée|Spada|Schwert|rpg aventura
ghost|Fantasma|Ghost|Fantasma|Fantôme|Fantasma|Geist|halloween
alien|Alienígena|Alien|Alienígena|Extraterrestre|Alieno|Alien|et espaço space
ufo|Disco voador|UFO|Ovni|Ovni|UFO|Ufo|alienígena espaço space` },
  { label: "Tecnologia", rows: `
code|Código|Code|Código|Code|Codice|Code|programação desenvolvimento programming development
terminal=terminal-2|Terminal|Terminal|Terminal|Terminal|Terminale|Terminal|console linha de comando shell
device-laptop|Notebook|Laptop|Portátil|Ordinateur portable|Portatile|Laptop|computador computer ordenador
device-desktop|Computador|Computer|Ordenador|Ordinateur|Computer|Computer|monitor tela screen
device-mobile|Celular|Phone|Móvil|Mobile|Cellulare|Handy|telefone app smartphone
device-watch|Relógio de pulso|Watch|Reloj de pulsera|Montre|Orologio da polso|Armbanduhr|smartwatch
keyboard|Teclado|Keyboard|Teclado|Clavier|Tastiera|Tastatur|digitar typing
mouse|Mouse|Mouse|Ratón|Souris|Mouse|Maus|computador
cpu|Processador|Processor|Procesador|Processeur|Processore|Prozessor|chip hardware
server|Servidor|Server|Servidor|Serveur|Server|Server|infraestrutura hospedagem hosting
database|Banco de dados|Database|Base de datos|Base de données|Database|Datenbank|sql dados data
network|Internet|Internet|Internet|Internet|Internet|Internet|rede network
wifi|Wi-Fi|Wi-Fi|Wifi|Wi-Fi|Wi-Fi|WLAN|internet rede
browser|Navegador|Browser|Navegador|Navigateur|Browser|Browser|site web página
api|API|API|API|API|API|API|integração integration
git-branch|Ramificação|Branch|Rama|Branche|Ramo|Branch|git repositório versão repository
components|Componentes|Components|Componentes|Composants|Componenti|Komponenten|design system módulos
robot|Robô|Robot|Robot|Robot|Robot|Roboter|automação bot ia automation
sparkles|Brilhos|Sparkles|Destellos|Étincelles|Scintille|Funkeln|ia ai inteligência artificial novo
settings|Engrenagem|Gear|Engranaje|Engrenage|Ingranaggio|Zahnrad|configurações ajustes
battery=battery-3|Bateria|Battery|Batería|Batterie|Batteria|Akku|energia carga power
solar-panel|Painel solar|Solar panel|Panel solar|Panneau solaire|Pannello solare|Solarmodul|energia energy
link|Link|Link|Enlace|Lien|Link|Link|url corrente
qrcode|QR Code|QR code|Código QR|QR code|Codice QR|QR-Code|escanear scan
fingerprint|Impressão digital|Fingerprint|Huella|Empreinte|Impronta|Fingerabdruck|identidade segurança security` },
  { label: "Pessoas e comunicação", rows: `
user|Pessoa|Person|Persona|Personne|Persona|Person|perfil pessoal profile
users|Equipe|Team|Equipo|Équipe|Squadra|Team|grupo família group family
friends|Casal|Couple|Pareja|Couple|Coppia|Paar|amigos friends amigos relacionamento
man|Homem|Man|Hombre|Homme|Uomo|Mann|masculino pai
woman|Mulher|Woman|Mujer|Femme|Donna|Frau|feminino mãe
mood-kid|Criança|Child|Niño|Enfant|Bambino|Kind|filho filha kid
smile=mood-smile|Sorriso|Smile|Sonrisa|Sourire|Sorriso|Lächeln|feliz emoji happy
mood-wink|Piscadela|Wink|Guiño|Clin d’œil|Occhiolino|Zwinkern|emoji divertido
mood-nerd|Nerd|Nerd|Nerd|Nerd|Nerd|Nerd|emoji geek
heart-handshake|Cuidado|Care|Cuidado|Entraide|Cura|Fürsorge|voluntariado doação charity apoio
hand-stop|Mão|Hand|Mano|Main|Mano|Hand|pare stop
thumb-up|Joinha|Thumbs up|Pulgar arriba|Pouce levé|Pollice in su|Daumen hoch|curtir like
chat=message|Conversa|Chat|Conversación|Conversation|Conversazione|Gespräch|mensagem message mensaje
messages|Mensagens|Messages|Mensajes|Messages|Messaggi|Nachrichten|conversa chat
mail|E-mail|Email|Correo|E-mail|E-mail|E-Mail|carta envelope letter
send|Enviar|Send|Enviar|Envoyer|Invia|Senden|avião de papel paper plane
phone|Telefone|Telephone|Teléfono|Téléphone|Telefono|Telefon|ligação call llamada
address-book|Contatos|Contacts|Contactos|Contacts|Contatti|Kontakte|agenda clientes customers
mailbox|Caixa de correio|Mailbox|Buzón|Boîte aux lettres|Cassetta postale|Briefkasten|correspondência post
headset|Atendimento|Support|Atención|Assistance|Assistenza|Support|suporte cliente customer service
rss|Feed|Feed|Feed|Flux|Feed|Feed|blog notícias news
social|Redes sociais|Social media|Redes sociales|Réseaux sociaux|Social|Soziale Medien|instagram comunidade community` },
  { label: "Festas e símbolos", rows: `
confetti|Festa|Party|Fiesta|Fête|Festa|Party|comemoração celebration
balloon|Balão de festa|Balloon|Globo|Ballon|Palloncino|Luftballon|aniversário birthday
christmas-tree|Natal|Christmas|Navidad|Noël|Natale|Weihnachten|árvore dezembro
pumpkin-scary|Halloween|Halloween|Halloween|Halloween|Halloween|Halloween|abóbora pumpkin
glass-champagne|Brinde|Toast|Brindis|Champagne|Brindisi|Anstoßen|ano-novo new year champanhe
hearts|Casamento|Wedding|Boda|Mariage|Matrimonio|Hochzeit|noivado amor marriage
crown|Coroa|Crown|Corona|Couronne|Corona|Krone|rei rainha king queen
rosette|Roseta|Rosette|Roseta|Rosette|Rosetta|Rosette|selo distintivo
sunglasses|Óculos de sol|Sunglasses|Gafas de sol|Lunettes de soleil|Occhiali da sole|Sonnenbrille|verão férias summer
candle|Vela|Candle|Vela|Bougie|Candela|Kerze|oração luz prayer
pray|Oração|Prayer|Oración|Prière|Preghiera|Gebet|fé religião faith
cross|Cruz|Cross|Cruz|Croix|Croce|Kreuz|cristianismo christianity
bible|Bíblia|Bible|Biblia|Bible|Bibbia|Bibel|religião religion
yin-yang|Yin-yang|Yin-yang|Yin yang|Yin-yang|Yin e yang|Yin und Yang|equilíbrio balance
om|Om|Om|Om|Om|Om|Om|hinduísmo meditação
peace|Paz|Peace|Paz|Paix|Pace|Frieden|símbolo hippie
skull|Caveira|Skull|Calavera|Crâne|Teschio|Totenkopf|perigo pirata danger
circle|Círculo|Circle|Círculo|Cercle|Cerchio|Kreis|forma shape
square|Quadrado|Square|Cuadrado|Carré|Quadrato|Quadrat|forma shape
triangle|Triângulo|Triangle|Triángulo|Triangle|Triangolo|Dreieck|forma shape
hexagon|Hexágono|Hexagon|Hexágono|Hexagone|Esagono|Sechseck|forma shape
asterisk|Asterisco|Asterisk|Asterisco|Astérisque|Asterisco|Sternchen|símbolo
spiral|Espiral|Spiral|Espiral|Spirale|Spirale|Spirale|forma shape` },
];

// Só os nomes que mudam em Portugal.
const PORTUGAL: Record<string, string> = {
  briefcase: "Pasta de documentos", users: "Equipa", "credit-card": "Cartão bancário", "toilet-paper": "Papel higiénico", fridge: "Frigorífico",
  "wash-machine": "Máquina de lavar roupa", "baby-carriage": "Carrinho de bebé", "baby-bottle": "Biberão", dumbbell: "Ginásio", "ball-tennis": "Ténis",
  "ball-basketball": "Basquetebol", "ball-volleyball": "Voleibol", "ball-baseball": "Basebol", stopwatch: "Cronómetro", bowling: "Bowling",
  "ice-cream": "Gelado", "id-badge": "Cartão de identificação", hanger: "Cruzeta", bus: "Autocarro", train: "Comboio",
  truck: "Camião", scooter: "Trotineta", camper: "Autocaravana", tent: "Tenda", ticket: "Bilhete",
  "gas-station": "Bomba de gasolina", metronome: "Metrónomo", "device-mobile": "Telemóvel", "device-laptop": "Portátil", mouse: "Rato",
  database: "Base de dados", "address-book": "Contactos", shirt: "T-shirt", headphones: "Auscultadores", magnet: "Íman",
  lamp: "Candeeiro", "glass-cocktail": "Cocktail", "thumb-up": "Gosto", mailbox: "Caixa do correio", "pig-money": "Mealheiro",
};

// Nomes em chinês para os ícones mais comuns; os demais usam o inglês como reserva.
const CHINESE: Record<string, string> = {
  hash: "井号", folder: "文件夹", star: "星标", heart: "心形", flag: "旗帜", bookmark: "书签",
  target: "目标", bulb: "灯泡", rocket: "火箭", trophy: "奖杯", bolt: "闪电", fire: "火焰",
  calendar: "日历", clock: "时钟", hourglass: "沙漏", alarm: "闹钟", bell: "铃铛", checklist: "清单",
  "list-check": "待办", inbox: "收件箱", archive: "归档", box: "盒子", circle: "圆形", square: "方形",
  triangle: "三角形", hexagon: "六边形", asterisk: "星号", spiral: "螺旋", briefcase: "公文包",
  users: "用户", "credit-card": "银行卡", "toilet-paper": "卫生纸", fridge: "冰箱", database: "数据库",
  "address-book": "通讯录", shirt: "衬衫", headphones: "耳机", magnet: "磁铁", lamp: "台灯",
  "glass-cocktail": "鸡尾酒", "thumb-up": "点赞", mailbox: "邮箱", "pig-money": "存钱罐",
  bus: "公交车", train: "火车", truck: "卡车", tent: "帐篷", ticket: "票",
  "gas-station": "加油站", mouse: "鼠标", key: "钥匙", lock: "锁", home: "家", "map-pin": "位置",
  camera: "相机", music: "音乐", book: "书", "device-mobile": "手机", "device-laptop": "笔记本",
  sun: "太阳", moon: "月亮", cloud: "云", umbrella: "雨伞", "ice-cream": "冰淇淋", coffee: "咖啡",
  "ball-tennis": "网球", "ball-basketball": "篮球", dumbbell: "哑铃", stopwatch: "秒表",
};

export type ProjectIconEntry = { value: ProjectIcon; tabler: string; names: Record<Locale, string>; search: string };
export type ProjectIconGroup = { label: string; icons: ProjectIconEntry[] };

/** Minúsculas, sem acentos nem hífens: "coracao" encontra "Coração". */
const fold = (text: string) => text.normalize("NFD").replace(/\p{Mark}/gu, "").replaceAll("-", " ").toLowerCase();

export const PROJECT_ICON_GROUPS: ProjectIconGroup[] = SOURCE.map(({ label, rows }) => ({
  label,
  icons: rows.trim().split("\n").map((row) => {
    const [key, pt, en, es, fr, it, de, terms] = row.split("|");
    const [value, tabler = value] = key.split("=");
    const names = { "pt-BR": pt, "pt-PT": PORTUGAL[value] ?? pt, en, es, fr, it, de, zh: CHINESE[value] ?? en };
    return { value: value as ProjectIcon, tabler, names, search: fold(` ${[value, ...Object.values(names), terms].join(" ")}`) };
  }),
}));

const entries = new Map(PROJECT_ICON_GROUPS.flatMap(({ icons }) => icons).map((entry) => [entry.value, entry]));

export const projectIconName = (icon: ProjectIcon, locale: Locale) => (entries.get(icon) ?? entries.get("hash")!).names[locale];

/** Cada palavra da busca precisa iniciar um termo do ícone, em qualquer idioma do catálogo. */
export function searchProjectIcons(query: string): ProjectIconGroup[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return PROJECT_ICON_GROUPS;
  return PROJECT_ICON_GROUPS.flatMap(({ label, icons }) => {
    const found = icons.filter(({ search }) => words.every((word) => search.includes(` ${word}`)));
    return found.length ? [{ label, icons: found }] : [];
  });
}
