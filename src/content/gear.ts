import type { GearEntry } from "./index";

// Sorted by key. English names marked "unconfirmed" are not in the English Quickstart and are this project's own translations.
export const GEAR: readonly GearEntry[] = [
  {
    // unconfirmed English name
    key: "abacus",
    name: { en: "Abacus", de: "Rechenbrett" },
    text: {
      en: "Beads on rods for anyone who would rather count than guess. Useful when treasure is split or a merchant's bill looks wrong.",
      de: "Perlen auf Stäben für alle, die lieber zählen als schätzen. Nützlich, wenn der Schatz geteilt wird oder die Rechnung eines Händlers seltsam aussieht.",
    },
    page: 76,
    price: { gold: 2 },
  },
  {
    // unconfirmed English name
    key: "advanced-lockpicks",
    name: { en: "Advanced Lockpicks", de: "Dietrich, verbessert" },
    text: {
      en: "A burglar's pride. Your odds against a locked door are clearly better than with the simple set.",
      de: "Der Stolz jeder Einbrecherin. Deine Chancen an einer verschlossenen Tür stehen damit deutlich besser als mit der einfachen Ausführung.",
    },
    page: 76,
    price: { gold: 20 },
  },
  {
    key: "amulet",
    name: { en: "Amulet", de: "Amulett" },
    text: {
      en: "Hangs on its chain until a spell calls for a focus, then you take it in your hand. To everyone else it is just a pendant.",
      de: "Hängt an der Kette, bis ein Zauber einen Fokus verlangt, dann nimmst du es in die Hand. Für alle anderen ist es nur ein Anhänger.",
    },
    page: 77,
    price: { gold: 3 },
  },
  {
    // unconfirmed English name
    key: "backpack",
    name: { en: "Backpack", de: "Rucksack" },
    text: {
      en: "More room on your back, so the last find does not have to stay in the dungeon.",
      de: "Mehr Platz auf dem Rücken, damit der letzte Fund nicht im Verlies liegen bleibt.",
    },
    page: 79,
    price: { gold: 3 },
  },
  {
    // unconfirmed English name
    key: "bagpipes",
    name: { en: "Bagpipes", de: "Dudelsack" },
    text: {
      en: "With the Musician ability your playing carries much farther than a voice and costs you fewer WP. The wrong instrument for a quiet night.",
      de: "Mit dem Talent Musizieren trägt dein Spiel viel weiter als eine Stimme und kostet dich weniger WP. Für stille Nächte das falsche Instrument.",
    },
    page: 75,
    price: { gold: 30 },
  },
  {
    key: "bandages",
    name: { en: "Bandages", de: "Verbände" },
    text: {
      en: "For the moment when a friend lies dying on the floor. Buy the next pack before this one is empty.",
      de: "Für den Moment, in dem jemand sterbend am Boden liegt. Kauf den nächsten Packen, bevor dieser leer ist.",
    },
    page: 79,
    price: { silver: 5 },
  },
  {
    // unconfirmed English name
    key: "barrel",
    name: { en: "Barrel", de: "Fass" },
    text: {
      en: "Stores supplies in bulk and can be rolled when it is too heavy to lift. Not for a march on foot.",
      de: "Lagert Vorräte in großen Mengen und lässt sich rollen, wenn es zum Heben zu schwer ist. Für den Fußmarsch ist es nichts.",
    },
    page: 79,
    price: { gold: 2 },
  },
  {
    // unconfirmed English name
    key: "basket",
    name: { en: "Basket", de: "Korb" },
    text: {
      en: "Holds the harvest, the shopping or a morning's mushrooms. A lot of room for little money, though nothing in it stays secret.",
      de: "Nimmt die Ernte, den Einkauf oder die Pilze auf. Viel Platz für wenig Geld, nur bleibt darin nichts geheim.",
    },
    page: 79,
    price: { silver: 4 },
  },
  {
    // unconfirmed English name
    key: "bear-trap",
    name: { en: "Bear Trap", de: "Bärenfalle" },
    text: {
      en: "Iron jaws for the hunt. Remember where you set it, and warn your friends.",
      de: "Eiserne Kiefer für die Jagd. Merk dir, wo du sie aufgestellt hast, und warne deine Freunde.",
    },
    page: 81,
    price: { gold: 3 },
  },
  {
    key: "blanket",
    name: { en: "Blanket", de: "Decke" },
    text: {
      en: "Wool between you and an icy night. Whoever leaves it at home regrets it at the first frost.",
      de: "Wolle zwischen dir und einer eisigen Nacht. Wer sie zu Hause lässt, bereut es beim ersten Frost.",
    },
    page: 76,
    price: { silver: 5 },
  },
  {
    // unconfirmed English name
    key: "book",
    name: { en: "Book", de: "Buch" },
    text: {
      en: "Choose the subject with care: a volume on poisons is no help with dragons. If it fits the question at hand, looking things up pays off.",
      de: "Wähl das Thema mit Bedacht: Ein Band über Gifte nützt dir bei Drachen nichts. Passt er zur Frage, zahlt sich das Nachschlagen aus.",
    },
    page: 77,
    price: { gold: 25, orMore: true },
  },
  {
    // unconfirmed English name
    key: "boots",
    name: { en: "Boots", de: "Stiefel" },
    text: {
      en: "Thick soles for anyone who walks from one adventure to the next. The road is hard enough without blisters.",
      de: "Dicke Sohlen für alle, die von Abenteuer zu Abenteuer laufen. Die Straße ist auch ohne Blasen hart genug.",
    },
    page: 75,
    price: { gold: 2 },
  },
  {
    // unconfirmed English name
    key: "bottle",
    name: { en: "Bottle", de: "Flasche" },
    text: {
      en: "Glass and a tight cork for anything that must not leak into your luggage.",
      de: "Glas und ein dichter Korken für alles, was im Gepäck nicht auslaufen darf.",
    },
    page: 79,
    price: { gold: 1 },
  },
  {
    // unconfirmed English name
    key: "brooch",
    name: { en: "Brooch", de: "Brosche" },
    text: {
      en: "Hidden in plain sight: hardly anyone takes a piece of jewelry for a mage's focus.",
      de: "Versteckt vor aller Augen: Kaum jemand hält ein Schmuckstück für den Fokus einer Magierin.",
    },
    page: 77,
    price: { gold: 5 },
  },
  {
    // unconfirmed English name
    key: "bucket",
    name: { en: "Bucket", de: "Eimer" },
    text: {
      en: "For water, paint or a small fire that ought to go out.",
      de: "Für Wasser, Farbe oder ein kleines Feuer, das ausgehen soll.",
    },
    page: 79,
    price: { copper: 5 },
  },
  {
    // unconfirmed English name
    key: "caged-carrier-pigeon",
    name: { en: "Caged Carrier Pigeon", de: "Brieftaube im Käfig" },
    text: {
      en: "Takes a message to one place only: home. Decide before you leave who should be waiting there.",
      de: "Bringt eine Nachricht nur an einen Ort: nach Hause. Überleg dir vor der Abreise, wer dort warten soll.",
    },
    page: 81,
    price: { gold: 2 },
  },
  {
    // unconfirmed English name
    key: "canoe",
    name: { en: "Canoe", de: "Kanu" },
    text: {
      en: "Made for narrow rivers and light luggage. One of you paddles at the front, the other at the back.",
      de: "Gemacht für schmale Flüsse und leichtes Gepäck. Einer paddelt vorn, der andere hinten.",
    },
    page: 81,
    price: { gold: 6 },
  },
  {
    // unconfirmed English name
    key: "carpentry-tools",
    name: { en: "Carpentry Tools", de: "Schreinerwerkzeug" },
    text: {
      en: "Bow cracked, spear shaft broken? With these and some Crafting you can put things right again.",
      de: "Bogen gesprungen, Speerschaft gebrochen? Damit und mit etwas Handwerk bekommst du das wieder hin.",
    },
    page: 78,
    price: { gold: 8 },
  },
  {
    // unconfirmed English name
    key: "cart",
    name: { en: "Cart", de: "Karren" },
    text: {
      en: "For loot that is too heavy for any back. The animal in front costs extra.",
      de: "Für Beute, die für jeden Rücken zu schwer ist. Das Zugtier kostet extra.",
    },
    page: 81,
    price: { gold: 15 },
  },
  {
    // unconfirmed English name
    key: "chalk",
    name: { en: "Chalk", de: "Kreide" },
    text: {
      en: "The cheapest focus a mage can buy. It also marks the way back out of a maze.",
      de: "Der billigste Fokus, den ein Magier kaufen kann. Nebenbei markiert sie den Rückweg aus einem Labyrinth.",
    },
    page: 77,
    price: { copper: 1 },
  },
  {
    // unconfirmed English name
    key: "chess-set",
    name: { en: "Chess Set", de: "Schachspiel" },
    text: {
      en: "A battle of wits for two, without bloodshed. Also a good way to strike up a conversation at court.",
      de: "Ein Duell der klugen Köpfe, ganz ohne Blut. Auch ein guter Weg, um bei Hofe ins Gespräch zu kommen.",
    },
    page: 76,
    price: { gold: 1 },
  },
  {
    // unconfirmed English name
    key: "chest",
    name: { en: "Chest", de: "Truhe" },
    text: {
      en: "For treasure that stays where it is. Even better with a padlock on it.",
      de: "Für Schätze, die an Ort und Stelle bleiben. Mit einem Vorhängeschloss daran noch besser.",
    },
    page: 79,
    price: { gold: 5 },
  },
  {
    // unconfirmed English name
    key: "chicken",
    name: { en: "Chicken", de: "Huhn" },
    text: {
      en: "A few coins for a meal that walks to the campfire by itself.",
      de: "Für ein paar Münzen eine Mahlzeit, die selbst bis ans Lagerfeuer läuft.",
    },
    page: 81,
    price: { silver: 4 },
  },
  {
    // unconfirmed English name
    key: "clay-jug",
    name: { en: "Clay Jug", de: "Tonkrug" },
    text: {
      en: "Cheaper than glass and good enough for water, milk or sour wine.",
      de: "Billiger als Glas und gut genug für Wasser, Milch oder sauren Wein.",
    },
    page: 79,
    price: { silver: 5 },
  },
  {
    // unconfirmed English name
    key: "cloak",
    name: { en: "Cloak", de: "Umhang" },
    text: {
      en: "Wind and rain stay outside. On a long journey that counts for more than good looks.",
      de: "Wind und Regen bleiben draußen. Auf langen Wegen zählt das mehr als gutes Aussehen.",
    },
    page: 75,
    price: { silver: 8 },
  },
  {
    // unconfirmed English name
    key: "cow",
    name: { en: "Cow", de: "Kuh" },
    text: {
      en: "Think twice before you slaughter her: alive, she keeps you in milk. Somebody has to lead her along, though.",
      de: "Überleg dir das Schlachten gut: Lebend versorgt sie dich mit Milch. Führen muss sie unterwegs allerdings jemand.",
    },
    page: 81,
    price: { gold: 10 },
  },
  {
    // unconfirmed English name
    key: "crowbar",
    name: { en: "Crowbar", de: "Brechstange" },
    text: {
      en: "For doors that stay shut when you are out of lockpicks or out of patience.",
      de: "Für verschlossene Türen, wenn dir der Dietrich fehlt oder die Geduld.",
    },
    page: 78,
    price: { gold: 2 },
  },
  {
    key: "crystal-ball",
    name: { en: "Crystal Ball", de: "Kristallkugel" },
    text: {
      en: "A focus for those who do not mind looking like a mage. A glimpse of the future is not included in the price.",
      de: "Ein Fokus für alle, denen man die Zauberei ruhig ansehen darf. Der Blick in die Zukunft ist im Preis nicht inbegriffen.",
    },
    page: 77,
    price: { gold: 18 },
  },
  {
    // unconfirmed English name
    key: "dice",
    name: { en: "Dice", de: "Würfel" },
    text: {
      en: "Small enough for any pocket and reason enough for any brawl. Look at them closely before you play with strangers.",
      de: "Klein genug für jede Tasche und Grund genug für jede Schlägerei. Sieh sie dir genau an, bevor du mit Fremden spielst.",
    },
    page: 76,
    price: { silver: 1 },
  },
  {
    // unconfirmed English name
    key: "donkey",
    name: { en: "Donkey", de: "Esel" },
    text: {
      en: "If you want to ride, save up for a horse. This one is patient help on long marches with too much baggage.",
      de: "Wenn du reiten willst, spar auf ein Pferd. Er ist eine geduldige Hilfe auf langen Märschen mit zu viel Gepäck.",
    },
    page: 81,
    price: { gold: 12 },
  },
  {
    // unconfirmed English name
    key: "drum",
    name: { en: "Drum", de: "Trommel" },
    text: {
      en: "With the Musician ability your beat reaches twice as far as your voice.",
      de: "Mit dem Talent Musizieren reicht dein Takt doppelt so weit wie deine Stimme.",
    },
    page: 75,
    price: { gold: 4 },
  },
  {
    // unconfirmed English name
    key: "field-kitchen",
    name: { en: "Field Kitchen", de: "Feldküche" },
    text: {
      en: "Pot, pan and tripod, so that food on the road tastes like food. A good buy if you do the cooking for the group.",
      de: "Topf, Pfanne und Dreibein, damit Essen unterwegs auch nach Essen schmeckt. Lohnt sich, wenn du für die Gruppe kochst.",
    },
    page: 76,
    price: { gold: 4 },
  },
  {
    // unconfirmed English name
    key: "field-ration",
    name: { en: "Field Ration", de: "Feldration" },
    text: {
      en: "Dry, salty and better than an empty stomach. Count heads and days before you set out.",
      de: "Trocken, salzig und besser als ein leerer Magen. Zähl Köpfe und Tage, bevor ihr aufbrecht.",
    },
    page: 76,
    price: { silver: 1 },
  },
  {
    // unconfirmed English name
    key: "fine-clothes",
    name: { en: "Fine Clothes", de: "Gute Kleidung" },
    text: {
      en: "For receptions, negotiations and any place where people look at your collar before they look at you. Wasted on a swamp.",
      de: "Für Empfänge, Verhandlungen und alle Orte, an denen man erst deinen Kragen ansieht und dann dich. Im Sumpf vergeudet.",
    },
    page: 75,
    price: { gold: 10 },
  },
  {
    // unconfirmed English name
    key: "fishing-net",
    name: { en: "Fishing Net", de: "Fischnetz" },
    text: {
      en: "Usually catches more than a rod, but you also have more to haul around.",
      de: "Fängt meist mehr als eine Angel, dafür schleppst du auch mehr mit dir herum.",
    },
    page: 81,
    price: { gold: 2 },
  },
  {
    // unconfirmed English name
    key: "fishing-rod",
    name: { en: "Fishing Rod", de: "Angelrute" },
    text: {
      en: "Line, hook and a little patience by the water: that is how supper comes ashore.",
      de: "Schnur, Haken und etwas Geduld am Wasser: So kommt das Abendessen an Land.",
    },
    page: 81,
    price: { silver: 8 },
  },
  {
    key: "flint-and-tinder",
    name: { en: "Flint & Tinder", de: "Feuerstein & Zunder" },
    text: {
      en: "Without a spark, a torch is just a stick. Keep both dry.",
      de: "Ohne Funken ist eine Fackel nur ein Stock. Halt beides trocken.",
    },
    page: 78,
    price: { silver: 5 },
  },
  {
    // unconfirmed English name
    key: "flute",
    name: { en: "Flute", de: "Flöte" },
    text: {
      en: "The least expensive of the instruments. It takes one WP off the cost of the Musician ability.",
      de: "Das günstigste unter den Instrumenten. Das Talent Musizieren kostet dich damit einen WP weniger.",
    },
    page: 75,
    price: { gold: 2 },
  },
  {
    key: "fur",
    name: { en: "Fur", de: "Pelz" },
    text: {
      en: "On a night that could kill you, it does more for you than a blanket. The right choice for snow and mountain passes.",
      de: "In einer Nacht, die dich umbringen könnte, hilft er mehr als eine Decke. Die richtige Wahl für Schnee und Gebirgspässe.",
    },
    page: 75,
    price: { gold: 1 },
  },
  {
    // unconfirmed English name
    key: "grappling-hook",
    name: { en: "Grappling Hook", de: "Wurfhaken" },
    text: {
      en: "The stronger you are, the farther you can throw it. Once it has caught, your rope holds even where nobody stood at the top to tie a knot.",
      de: "Je stärker du bist, desto weiter fliegt er. Hat er sich verhakt, hält dein Seil auch dort, wo oben niemand einen Knoten machen konnte.",
    },
    page: 77,
    price: { gold: 3 },
  },
  {
    // unconfirmed English name
    key: "guard-dog",
    name: { en: "Guard Dog", de: "Wachhund" },
    text: {
      en: "Loyal company with teeth. Treat him well, and strangers will think twice.",
      de: "Treue Gesellschaft mit Zähnen. Behandle ihn gut, dann überlegen Fremde es sich zweimal.",
    },
    page: 81,
    price: { gold: 15 },
  },
  {
    // unconfirmed English name
    key: "hammer",
    name: { en: "Hammer", de: "Hammer" },
    text: {
      en: "For nails and tent pegs, and for thin boards if need be.",
      de: "Für Nägel und Heringe, zur Not auch für dünne Bretter.",
    },
    page: 78,
    price: { gold: 1 },
  },
  {
    // unconfirmed English name
    key: "harp",
    name: { en: "Harp", de: "Harfe" },
    text: {
      en: "With the Musician ability it saves you more WP than a flute. In return, you have a bulky thing to carry.",
      de: "Mit dem Talent Musizieren sparst du mehr WP als mit einer Flöte. Dafür hast du etwas Sperriges zu tragen.",
    },
    page: 75,
    price: { gold: 8 },
  },
  {
    // unconfirmed English name
    key: "healing-potion",
    name: { en: "Healing Potion", de: "Heiltrank" },
    text: {
      en: "Save it for the worst moment. You get HP back at once, even if nobody around you knows Healing.",
      de: "Heb ihn für den schlimmsten Moment auf. Du bekommst gleich TP zurück, auch wenn niemand bei dir Heilkunde beherrscht.",
    },
    page: 79,
    price: { gold: 50 },
  },
  {
    // unconfirmed English name
    key: "hemp-rope",
    name: { en: "Hemp Rope", de: "Seil, Hanf" },
    text: {
      en: "Cheap, scratchy and dependable, for cliffs and wells alike. Do not climb until you know what it is tied to.",
      de: "Billig, kratzig und zuverlässig, ob an der Klippe oder im Brunnen. Klettere erst, wenn du weißt, woran es hängt.",
    },
    page: 76,
    price: { gold: 1 },
  },
  {
    // unconfirmed English name
    key: "herbal-brew",
    name: { en: "Herbal Brew", de: "Kräutersud" },
    text: {
      en: "Bitter medicine for the sickbed. It supports whoever treats a disease with Healing; for wounds you need something else.",
      de: "Bittere Medizin fürs Krankenbett. Er hilft allen, die mit Heilkunde eine Krankheit behandeln; für Wunden brauchst du etwas anderes.",
    },
    page: 79,
    price: { gold: 1 },
  },
  {
    // unconfirmed English name
    key: "horn",
    name: { en: "Horn", de: "Horn" },
    text: {
      en: "Ten times the reach of your voice when you use the Musician ability. It does not save you any WP.",
      de: "Wenn du das Talent Musizieren einsetzt, reicht es zehnmal so weit wie deine Stimme. WP sparst du damit nicht.",
    },
    page: 75,
    price: { gold: 6 },
  },
  {
    // unconfirmed English name
    key: "hourglass",
    name: { en: "Hourglass", de: "Stundenglas" },
    text: {
      en: "The sand shows when the next watch begins. In the hand of a mage it is also a focus.",
      de: "Der Sand zeigt, wann die nächste Wache dran ist. In der Hand einer Magierin ist es außerdem ein Fokus.",
    },
    page: 77,
    price: { gold: 25 },
  },
  {
    // unconfirmed English name
    key: "iron-tipped-arrows",
    name: { en: "Quiver of Iron-Tipped Arrows", de: "Köcher für Pfeile mit Eisenspitze" },
    text: {
      en: "The right supply when your targets wear armor. For hunting, the cheaper wooden ones will do.",
      de: "Der richtige Vorrat, wenn deine Ziele Rüstung tragen. Für die Jagd genügen die günstigeren aus Holz.",
    },
    page: 76,
    price: { gold: 2 },
  },
  {
    key: "lamp-oil",
    name: { en: "Lamp Oil", de: "Lampenöl" },
    text: {
      en: "Fresh fuel for lamps and lanterns. One purchase lasts you a good while.",
      de: "Nachschub für Lampen und Laternen. Ein Einkauf reicht dir eine ganze Weile.",
    },
    page: 78,
    price: { silver: 3 },
  },
  {
    key: "lantern",
    name: { en: "Lantern", de: "Laterne" },
    text: {
      en: "If you are tired of torches dying on you, carry this instead. No other light on sale goes out less often.",
      de: "Wenn dir ständig die Fackel ausgeht, nimm lieber diese hier. Kein anderes Licht im Handel erlischt seltener.",
    },
    page: 78,
    price: { gold: 10 },
  },
  {
    // unconfirmed English name
    key: "large-tent",
    name: { en: "Large Tent", de: "Zelt, groß" },
    text: {
      en: "Heavy, so leave it to the donkey. In return, a whole group sleeps under one roof at night.",
      de: "Schwer, also überlass es dem Esel. Dafür schläft nachts eine ganze Gruppe unter einem Dach.",
    },
    page: 77,
    price: { gold: 4 },
  },
  {
    key: "lethal-poison",
    name: { en: "Lethal Poison", de: "Gift, tödlich" },
    text: {
      en: "Murder in a small bottle. The higher the potency, the more you pay and the harder it is to survive.",
      de: "Mord im Fläschchen. Je höher die Wirkstärke, desto mehr zahlst du und desto schwerer ist es zu überleben.",
    },
    page: 79,
    price: { gold: 2, perPotency: true },
  },
  {
    // unconfirmed English name
    key: "lyre",
    name: { en: "Lyre", de: "Leier" },
    text: {
      en: "Goes as easy on your WP as a harp when you use the Musician ability, and is handier on the road. You pay for that comfort.",
      de: "Schont beim Talent Musizieren deine WP so gut wie eine Harfe und ist unterwegs handlicher. Diese Bequemlichkeit hat ihren Preis.",
    },
    page: 75,
    price: { gold: 20 },
  },
  {
    // unconfirmed English name
    key: "magnifying-glass",
    name: { en: "Magnifying Glass", de: "Vergrößerungsglas" },
    text: {
      en: "For scratches around a keyhole and ink that has almost faded. Searching is easier with it.",
      de: "Für Kratzer am Schlüsselloch und Tinte, die fast verblasst ist. Wer damit sucht, hat es leichter.",
    },
    page: 76,
    price: { gold: 30 },
  },
  {
    // unconfirmed English name
    key: "map",
    name: { en: "Map", de: "Landkarte" },
    text: {
      en: "Rivers, roads and that one gap in the mountains, all on a single sheet. Without it, finding the route turns into guesswork.",
      de: "Flüsse, Straßen und der eine Pass im Gebirge, alles auf einem Blatt. Ohne sie wird die Wegsuche zum Ratespiel.",
    },
    page: 76,
    price: { gold: 5 },
  },
  {
    // unconfirmed English name
    key: "marbles",
    name: { en: "Marbles", de: "Murmeln" },
    text: {
      en: "A cheap way to hold up a pursuer, unless he is good at Evade. Children like them too.",
      de: "Ein billiges Mittel, um Verfolger aufzuhalten, solange die nicht gut im Ausweichen sind. Auch Kinder mögen sie.",
    },
    page: 76,
    price: { gold: 1 },
  },
  {
    // unconfirmed English name
    key: "medical-instruments",
    name: { en: "Medical Instruments", de: "Medizinische Instrumente" },
    text: {
      en: "Scalpel, clamps and tweezers for anyone who fights over the dying. They improve the odds.",
      de: "Skalpell, Klemmen und Pinzette für alle, die um Sterbende kämpfen. Die Chancen stehen damit besser.",
    },
    page: 79,
    price: { gold: 15 },
  },
  {
    // unconfirmed English name
    key: "needle-and-thread",
    name: { en: "Needle & Thread", de: "Nadel & Garn" },
    text: {
      en: "Thorns and claws ruin every shirt sooner or later. If you know some Crafting, you do not need a new one.",
      de: "Dornen und Krallen ruinieren früher oder später jedes Hemd. Mit etwas Handwerk brauchst du kein neues.",
    },
    page: 78,
    price: { silver: 3 },
  },
  {
    // unconfirmed English name
    key: "notebook",
    name: { en: "Notebook", de: "Notizbuch" },
    text: {
      en: "Many a spellbook began like this. It is just as good for sketches, secrets and debts.",
      de: "So hat schon manches Zauberbuch angefangen. Für Skizzen, Geheimnisse und Schulden taugt es genauso.",
    },
    page: 77,
    price: { gold: 5 },
  },
  {
    // unconfirmed English name
    key: "oil-lamp",
    name: { en: "Oil Lamp", de: "Öllampe" },
    text: {
      en: "As bright as a torch, but you refill it instead of buying a new one. Put lamp oil on the shopping list as well.",
      de: "So hell wie eine Fackel, nur füllst du sie nach, statt eine neue zu kaufen. Lampenöl gehört also mit auf die Einkaufsliste.",
    },
    page: 78,
    price: { gold: 1 },
  },
  {
    // unconfirmed English name
    key: "padlock",
    name: { en: "Padlock", de: "Vorhängeschloss" },
    text: {
      en: "Keeps honest people away from your belongings. The others need time, tools or the key.",
      de: "Hält ehrliche Leute von deinem Besitz fern. Die anderen brauchen Zeit, Werkzeug oder den Schlüssel.",
    },
    page: 76,
    price: { gold: 10 },
  },
  {
    // unconfirmed English name
    key: "paper",
    name: { en: "Paper", de: "Papier" },
    text: {
      en: "The tidy choice for a contract or a spell. Parchment does the same for half the price.",
      de: "Die saubere Wahl für einen Vertrag oder einen Zauber. Pergament kann dasselbe zum halben Preis.",
    },
    page: 77,
    price: { silver: 2 },
  },
  {
    key: "paralyzing-poison",
    name: { en: "Paralyzing Poison", de: "Gift, Lähmung" },
    text: {
      en: "Stiffens the limbs for a while instead of killing. Useless against monsters.",
      de: "Macht die Glieder eine Weile steif, statt zu töten. Gegen Monster ist es nutzlos.",
    },
    page: 79,
    price: { silver: 12, perPotency: true },
  },
  {
    // unconfirmed English name
    key: "parchment",
    name: { en: "Parchment", de: "Pergament" },
    text: {
      en: "Scraped animal skin that ink sticks to well. A spell fits on it as easily as a treasure map.",
      de: "Geschabte Tierhaut, auf der Tinte gut haftet. Ein Zauber passt ebenso darauf wie eine Schatzkarte.",
    },
    page: 77,
    price: { silver: 1 },
  },
  {
    // unconfirmed English name
    key: "perfume",
    name: { en: "Perfume", de: "Duftwasser" },
    text: {
      en: "Handy before an audience or a date, above all after a week on the road. A few drops are enough, so the flask lasts.",
      de: "Praktisch vor Audienzen und Verabredungen, vor allem nach einer Woche auf der Straße. Ein paar Tropfen genügen, der Flakon hält also vor.",
    },
    page: 76,
    price: { gold: 5 },
  },
  {
    // unconfirmed English name
    key: "pickaxe",
    name: { en: "Pickaxe", de: "Spitzhacke" },
    text: {
      en: "Made for ore, but masonry gives way too. The loud way into a room without a door.",
      de: "Gemacht für Erz, doch auch Mauerwerk gibt nach. Der laute Weg in einen Raum ohne Tür.",
    },
    page: 78,
    price: { gold: 3 },
  },
  {
    // unconfirmed English name
    key: "pig",
    name: { en: "Pig", de: "Schwein" },
    text: {
      en: "Eats the leftovers and ends up feeding a whole group.",
      de: "Frisst die Reste und macht am Ende eine ganze Gruppe satt.",
    },
    page: 81,
    price: { gold: 2 },
  },
  {
    // unconfirmed English name
    key: "playing-cards",
    name: { en: "Playing Cards", de: "Spielkarten" },
    text: {
      en: "A straight face is worth more here than a good hand. They make long evenings at the inn shorter.",
      de: "Ein unbewegtes Gesicht ist hier mehr wert als ein gutes Blatt. Sie verkürzen lange Abende im Gasthaus.",
    },
    page: 76,
    price: { silver: 5 },
  },
  {
    // unconfirmed English name
    key: "quill-and-ink",
    name: { en: "Quill & Ink", de: "Feder & Tinte" },
    text: {
      en: "Contracts, love letters and the notes of a mage all begin here. You still need something to write on.",
      de: "Damit beginnen Verträge, Liebesbriefe und die Aufzeichnungen eines Magiers. Etwas zum Beschreiben brauchst du noch dazu.",
    },
    page: 77,
    price: { gold: 10 },
  },
  {
    // unconfirmed English name
    key: "rags",
    name: { en: "Rags", de: "Lumpen" },
    text: {
      en: "Worn by those who own nothing else or want to pass for a beggar. Do not count on a friendly welcome.",
      de: "Für alle, die nichts anderes besitzen oder als Bettler durchgehen wollen. Rechne nicht mit einem freundlichen Empfang.",
    },
    page: 75,
    price: { copper: 5 },
  },
  {
    // unconfirmed English name
    key: "reliquary",
    name: { en: "Reliquary", de: "Reliquiar" },
    text: {
      en: "A bone or a splinter in a precious setting. Genuine or not, it will do as a focus.",
      de: "Ein Knochen oder Splitter in kostbarer Fassung. Ob echt oder nicht, als Fokus taugt es.",
    },
    page: 77,
    price: { gold: 5 },
  },
  {
    // unconfirmed English name
    key: "riding-horse",
    name: { en: "Riding Horse", de: "Reitpferd" },
    text: {
      en: "Spares your feet on long journeys and costs far less than a warhorse.",
      de: "Schont deine Füße auf langen Strecken und kostet weit weniger als ein Schlachtross.",
    },
    page: 81,
    price: { gold: 60 },
  },
  {
    // unconfirmed English name
    key: "rowboat",
    name: { en: "Rowboat", de: "Ruderboot" },
    text: {
      en: "One size up from a canoe, for lakes and calm coasts. Somebody has to take the oars.",
      de: "Eine Nummer größer als das Kanu, für Seen und ruhige Küsten. Irgendwer muss an die Riemen.",
    },
    page: 81,
    price: { gold: 15 },
  },
  {
    // unconfirmed English name
    key: "saddle",
    name: { en: "Saddle", de: "Sattel" },
    text: {
      en: "A firm seat for anyone who means to swing a weapon from horseback.",
      de: "Fester Halt für alle, die vom Pferderücken aus eine Waffe schwingen wollen.",
    },
    page: 76,
    price: { gold: 10 },
  },
  {
    // unconfirmed English name
    key: "saddlebag",
    name: { en: "Saddlebag", de: "Satteltasche" },
    text: {
      en: "One on each side keeps the load even. Whatever is in there, you do not have to carry yourself.",
      de: "Je eine auf jeder Seite, dann bleibt die Last im Gleichgewicht. Was darin steckt, musst du nicht selbst tragen.",
    },
    page: 79,
    price: { gold: 6 },
  },
  {
    // unconfirmed English name
    key: "sailboat",
    name: { en: "Sailboat", de: "Segelboot" },
    text: {
      en: "Built for open water and long voyages. Take someone along who knows Seamanship.",
      de: "Gebaut fürs offene Wasser und für lange Fahrten. Nehmt jemanden mit, der sich auf Seefahrt versteht.",
    },
    page: 81,
    price: { gold: 40 },
  },
  {
    // unconfirmed English name
    key: "saw",
    name: { en: "Saw", de: "Säge" },
    text: {
      en: "Have your friends keep watch for a stretch, and a barred window is no longer in your way.",
      de: "Lass deine Freunde ein Viertel lang Wache stehen, dann ist ein vergittertes Fenster kein Hindernis mehr.",
    },
    page: 78,
    price: { gold: 5 },
  },
  {
    // unconfirmed English name
    key: "sheep",
    name: { en: "Sheep", de: "Schaf" },
    text: {
      en: "Meat for several days. Until then you have company that bleats at the worst moment.",
      de: "Fleisch für mehrere Tage. Bis dahin hast du Gesellschaft, die im falschen Moment blökt.",
    },
    page: 81,
    price: { gold: 3 },
  },
  {
    // unconfirmed English name
    key: "shovel",
    name: { en: "Shovel", de: "Schaufel" },
    text: {
      en: "Whoever buries a treasure, or digs up somebody else's, is done much sooner with it.",
      de: "Wer einen Schatz vergräbt oder einen fremden ausgräbt, ist damit viel früher fertig.",
    },
    page: 78,
    price: { gold: 2 },
  },
  {
    // unconfirmed English name
    key: "signal-whistle",
    name: { en: "Signal Whistle", de: "Signalpfeife" },
    text: {
      en: "Agree on the signals before the group splits up. Beyond 100 meters nobody will hear you.",
      de: "Verabredet die Zeichen, bevor die Gruppe sich trennt. Jenseits von 100 Metern hört dich niemand mehr.",
    },
    page: 76,
    price: { silver: 5 },
  },
  {
    // unconfirmed English name
    key: "silk-rope",
    name: { en: "Silk Rope", de: "Seil, Seide" },
    text: {
      en: "So light that you hardly notice it in your pack. Otherwise it does the same job as hemp, only with more style.",
      de: "So leicht, dass du es im Gepäck kaum merkst. Sonst leistet es dasselbe wie Hanf, nur eleganter.",
    },
    page: 76,
    price: { gold: 10 },
  },
  {
    // unconfirmed English name
    key: "simple-clothes",
    name: { en: "Simple Clothes", de: "Schlichte Kleidung" },
    text: {
      en: "What ordinary people wear. You will not impress anyone, but nobody will hold it against you either.",
      de: "Was gewöhnliche Leute tragen. Du beeindruckst damit niemanden, aber es nimmt dir auch niemand übel.",
    },
    page: 75,
    price: { silver: 5 },
  },
  {
    // unconfirmed English name
    key: "simple-lockpicks",
    name: { en: "Simple Lockpicks", de: "Dietrich, einfach" },
    text: {
      en: "For locks whose key nobody gave you. With just a hairpin it gets harder.",
      de: "Für Schlösser, deren Schlüssel dir niemand gegeben hat. Nur mit einer Haarnadel wird es schwerer.",
    },
    page: 76,
    price: { gold: 1 },
  },
  {
    // unconfirmed English name
    key: "sledgehammer",
    name: { en: "Sledgehammer", de: "Vorschlaghammer" },
    text: {
      en: "No other tool brings a wall down faster. It will not go unnoticed, though.",
      de: "Kein anderes Werkzeug bringt eine Mauer schneller zu Fall. Unbemerkt bleibt das allerdings nicht.",
    },
    page: 78,
    price: { gold: 3 },
  },
  {
    // unconfirmed English name
    key: "sleeping-fur",
    name: { en: "Sleeping Fur", de: "Schlafpelz" },
    text: {
      en: "Roots and stones make poor bedfellows. This turns a spot in the woods into a proper camp.",
      de: "Wurzeln und Steine sind schlechte Bettgenossen. Damit wird aus einem Fleck im Wald ein richtiges Nachtlager.",
    },
    page: 76,
    price: { gold: 1 },
  },
  {
    key: "sleeping-poison",
    name: { en: "Sleeping Poison", de: "Gift, Schlaf" },
    text: {
      en: "For guards who should nod off over their wine. Any injury wakes them again, so tread carefully.",
      de: "Für Wachen, die über ihrem Wein einnicken sollen. Jede Verletzung weckt sie wieder, also geh behutsam vor.",
    },
    page: 79,
    price: { silver: 6, perPotency: true },
  },
  {
    // unconfirmed English name
    key: "small-tent",
    name: { en: "Small Tent", de: "Zelt, klein" },
    text: {
      en: "For two who want to sleep dry in the wild. Lighter than the large one and sooner cramped.",
      de: "Für zwei, die in der Wildnis trocken schlafen wollen. Leichter als das große und schneller zu eng.",
    },
    page: 77,
    price: { gold: 2 },
  },
  {
    // unconfirmed English name
    key: "smithing-tools",
    name: { en: "Smithing Tools", de: "Schmiedewerkzeug" },
    text: {
      en: "A little Crafting, and a notched sword is fit for use again. The forge itself does not fit in the bag.",
      de: "Mit etwas Handwerk wird ein schartiges Schwert wieder brauchbar. Die Esse selbst passt nicht in die Tasche.",
    },
    page: 78,
    price: { gold: 20 },
  },
  {
    // unconfirmed English name
    key: "snare",
    name: { en: "Snare", de: "Fallstrick" },
    text: {
      en: "At this price it does not matter that each one works only a single time. Lay it on a game trail and hope for rabbit stew.",
      de: "Bei dem Preis macht es nichts, dass jeder nur ein einziges Mal taugt. Leg ihn an einen Wildwechsel und hoff auf Hasenbraten.",
    },
    page: 81,
    price: { copper: 5 },
  },
  {
    key: "spellbook",
    name: { en: "Spellbook", de: "Zauberbuch" },
    text: {
      en: "Holds the spells a mage has not memorized. Guard it well, and not only because of the price.",
      de: "Hier stehen die Zauber, die eine Magierin gerade nicht im Kopf hat. Pass gut darauf auf, nicht nur wegen des Preises.",
    },
    page: 77,
    price: { gold: 50, orMore: true },
  },
  {
    // unconfirmed English name
    key: "spyglass",
    name: { en: "Spyglass", de: "Fernglas" },
    text: {
      en: "Whoever scouts the route sees the ford long before the others get wet feet.",
      de: "Wer die Route erkundet, sieht die Furt, lange bevor die anderen nasse Füße bekommen.",
    },
    page: 76,
    price: { gold: 50 },
  },
  {
    // unconfirmed English name
    key: "tallow-candle",
    name: { en: "Tallow Candle", de: "Talgkerze" },
    text: {
      en: "A small light for reading and writing. In a dungeon it does not reach far and goes out easily.",
      de: "Ein kleines Licht zum Lesen und Schreiben. Im Verlies reicht es nicht weit und geht leicht aus.",
    },
    page: 78,
    price: { copper: 1 },
  },
  {
    // unconfirmed English name
    key: "tanning-tools",
    name: { en: "Tanning Tools", de: "Gerberwerkzeug" },
    text: {
      en: "Repairs torn straps, worn-out boots and damaged leather armor. The Crafting is up to you.",
      de: "Repariert gerissene Riemen, ausgetretene Stiefel und beschädigte Lederrüstungen. Das Handwerk musst du selbst beherrschen.",
    },
    page: 78,
    price: { gold: 5 },
  },
  {
    key: "torch",
    name: { en: "Torch", de: "Fackel" },
    text: {
      en: "Cheap enough to pack several, and you should: one can go out at the worst moment. Keep a hand free for it.",
      de: "Billig genug, um mehrere einzupacken, und das solltest du auch: Sie kann im dümmsten Moment ausgehen. Halt eine Hand dafür frei.",
    },
    page: 78,
    price: { copper: 5 },
  },
  {
    // unconfirmed English name
    key: "trained-warhorse",
    name: { en: "Trained Warhorse", de: "Abgerichtetes Schlachtross" },
    text: {
      en: "Schooled for the thick of battle. If you want to fight with a lance, you need a horse like this one.",
      de: "Fürs Schlachtgetümmel geschult. Wer mit der Lanze kämpfen will, braucht so ein Pferd.",
    },
    page: 81,
    price: { gold: 400 },
  },
  {
    // unconfirmed English name
    key: "wagon",
    name: { en: "Wagon", de: "Fuhrwerk" },
    text: {
      en: "On narrow forest paths you will curse it, on a good road you will love it: you sit instead of walking and hauling.",
      de: "Auf schmalen Waldwegen werdet ihr es verfluchen, auf einer guten Straße lieben: Ihr sitzt, statt zu laufen und zu schleppen.",
    },
    page: 81,
    price: { gold: 30 },
  },
  {
    key: "wand",
    name: { en: "Wand", de: "Zauberstab" },
    text: {
      en: "The classic focus. Point it at someone, and everybody knows what comes next.",
      de: "Der klassische Fokus. Richte ihn auf jemanden, und alle wissen, was jetzt kommt.",
    },
    page: 77,
    price: { gold: 10 },
  },
  {
    // unconfirmed English name
    key: "wooden-tipped-arrows",
    name: { en: "Quiver of Wooden-Tipped Arrows", de: "Köcher für Pfeile mit Holzspitze" },
    text: {
      en: "Cheap arrows for hunting game. As soon as someone in armor stands in front of you, you will wish you had iron ones.",
      de: "Günstige Pfeile für die Jagd auf Wild. Sobald jemand in Rüstung vor dir steht, wirst du dir welche aus Eisen wünschen.",
    },
    page: 76,
    price: { silver: 5 },
  },
];
