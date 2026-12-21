import type { SkillEntry } from "./index";

// Sorted by key. English names marked "unconfirmed" are not in the English Quickstart and come from game knowledge.
export const SKILLS: readonly SkillEntry[] = [
  {
    key: "acrobatics",
    group: "core",
    attribute: "AGL",
    name: { en: "Acrobatics", de: "Akrobatik" },
    text: {
      en: "Daring moves of the whole body, like swinging across on a rope or vaulting a fence. A success after a fall halves the damage dice, rounded up.",
      de: "Gewagte Bewegungen mit dem ganzen Körper, etwa an einem Seil hinüberschwingen oder über einen Zaun setzen. Nach einem Sturz halbiert ein Erfolg die Schadenswürfel, aufgerundet.",
    },
    page: 33,
  },
  {
    key: "awareness",
    group: "core",
    attribute: "INT",
    name: { en: "Awareness", de: "Wahrnehmung" },
    text: {
      en: "Catch a footstep in the dark or a glint between the trees before it is too late. A sneaking enemy has to beat your Awareness.",
      de: "Einen Schritt im Dunkeln oder ein Blinken zwischen den Bäumen bemerken, bevor es zu spät ist. Ein schleichender Feind muss gegen deine Wahrnehmung bestehen.",
    },
    page: 35,
  },
  {
    // unconfirmed English name
    key: "axes",
    group: "weapon",
    melee: true,
    attribute: "STR",
    name: { en: "Axes", de: "Äxte" },
    text: {
      en: "Fight with axes, from a small hatchet to a two-handed one, and throw those made for it.",
      de: "Kampf mit Äxten, vom kleinen Beil bis zur Zweihandaxt; wer ein Beil wirft, nutzt dieselbe Fertigkeit.",
    },
    page: 35,
  },
  {
    // unconfirmed English name
    key: "bartering",
    group: "core",
    attribute: "CHA",
    name: { en: "Bartering", de: "Feilschen" },
    text: {
      en: "Never accept the first price. A demon leaves you looking for another trader, a dragon lets you pay half or earn double, and any other success is worth 20% to you, buying or selling.",
      de: "Nimm nie den ersten Preis hin. Nach einem Dämon brauchst du einen anderen Händler, mit einem Drachen zahlst du die Hälfte oder verdienst das Doppelte, und jeder andere Erfolg ist dir bei Kauf und Verkauf 20 % wert.",
    },
    page: 34,
  },
  {
    // unconfirmed English name
    key: "beast-lore",
    group: "core",
    attribute: "INT",
    name: { en: "Beast Lore", de: "Bestienkunde" },
    text: {
      en: "When tracks, a howl or a strange carcass leave you guessing, this tells you what creature you are dealing with and what to beware of.",
      de: "Wenn Spuren, ein Heulen oder ein seltsamer Kadaver Rätsel aufgeben, verrät dir diese Fertigkeit, welches Wesen dahintersteckt und wovor du dich hüten solltest.",
    },
    page: 33,
  },
  {
    // unconfirmed English name
    key: "bluffing",
    group: "core",
    attribute: "CHA",
    name: { en: "Bluffing", de: "Täuschen" },
    text: {
      en: "Talk your way past a guard or out of trouble. Think before you speak: sheer nonsense never even gets a roll, and a story in which the GM spots holes brings a bane.",
      de: "Dich an einer Wache vorbei oder aus der Klemme reden. Erst denken, dann sprechen: Blanker Unsinn kommt gar nicht zum Wurf, und eine Geschichte, in der die SL Löcher findet, bringt einen Nachteil.",
    },
    page: 34,
  },
  {
    // unconfirmed English name
    key: "bows",
    group: "weapon",
    melee: false,
    attribute: "AGL",
    name: { en: "Bows", de: "Bögen" },
    text: {
      en: "Shoot any kind of bow, from a short bow to a longbow; crossbows use a skill of their own.",
      de: "Schießen mit jeder Art von Bogen, vom Kurzbogen bis zum Langbogen; Armbrüste haben ihre eigene Fertigkeit.",
    },
    page: 35,
  },
  {
    // unconfirmed English name
    key: "brawling",
    group: "weapon",
    melee: true,
    attribute: "STR",
    name: { en: "Brawling", de: "Prügelei" },
    text: {
      en: "Your fighting skill with no weapon in hand, from a fist in a tavern scuffle to a headbutt in a crowd.",
      de: "Deine Kampffertigkeit ohne Waffe in der Hand, vom Faustschlag bei der Wirtshausrauferei bis zum Kopfstoß im Gedränge.",
    },
    page: 35,
  },
  {
    key: "bushcraft",
    group: "core",
    attribute: "INT",
    name: { en: "Bushcraft", de: "Wildnisleben" },
    text: {
      en: "The craft of getting by outdoors, from reading the land to pick a route to coaxing a fire to life in wet weather.",
      de: "Die Kunst, sich draußen durchzuschlagen, vom Lesen des Geländes für den richtigen Weg bis zum Feuer, das auch bei Nässe brennt.",
    },
    page: 35,
  },
  {
    key: "crafting",
    group: "core",
    attribute: "STR",
    name: { en: "Crafting", de: "Handwerk" },
    text: {
      en: "With the right tools and usually a shift of work, you get broken weapons, armor and other gear back in order.",
      de: "Mit dem passenden Werkzeug und meist einem Tagesabschnitt Arbeit bringst du zerbrochene Waffen, Rüstungen und andere Ausrüstung wieder in Ordnung.",
    },
    page: 34,
  },
  {
    // unconfirmed English name
    key: "crossbows",
    group: "weapon",
    melee: false,
    attribute: "AGL",
    name: { en: "Crossbows", de: "Armbrüste" },
    text: {
      en: "Attack with crossbows of every size, from a hand crossbow to a heavy one; ordinary bows fall under Bows.",
      de: "Angriffe mit Armbrüsten jeder Größe, von der Handarmbrust bis zur schweren; gewöhnliche Bögen laufen über die Fertigkeit Bögen.",
    },
    page: 35,
  },
  {
    key: "evade",
    group: "core",
    attribute: "AGL",
    name: { en: "Evade", de: "Ausweichen" },
    text: {
      en: "Duck out of the way of a blow that would hit you, or back away from a foe in melee without them landing one as you go.",
      de: "Einem Treffer im letzten Moment entgehen oder dich aus dem Nahkampf lösen, ohne dass der Gegner dich dabei erwischt.",
    },
    page: 33,
  },
  {
    // unconfirmed English name
    key: "hammers",
    group: "weapon",
    melee: true,
    attribute: "STR",
    name: { en: "Hammers", de: "Hämmer" },
    text: {
      en: "Crushing blows with anything blunt and heavy, from a plain wooden club to a heavy warhammer.",
      de: "Wuchtige Schläge mit allem, was stumpf und schwer ist, vom einfachen Holzknüppel bis zum schweren Streithammer.",
    },
    page: 35,
  },
  {
    key: "healing",
    group: "core",
    attribute: "INT",
    name: { en: "Healing", de: "Heilkunde" },
    text: {
      en: "Tend wounds and sickness, and save a dying friend at zero HP; treated successfully, they are out of danger with D6 HP.",
      de: "Wunden und Krankheiten versorgen und Sterbende retten: Wer mit 0 TP daliegt und erfolgreich behandelt wird, ist außer Gefahr und hat wieder W6 TP.",
    },
    page: 34,
  },
  {
    // unconfirmed English name
    key: "hunting-and-fishing",
    group: "core",
    attribute: "AGL",
    name: { en: "Hunting & Fishing", de: "Jagen & Fischen" },
    text: {
      en: "Feed yourself far from any town, with snares, a bow or a line in the water.",
      de: "Fern jeder Stadt selbst für Essen sorgen, mit Schlingen, Pfeil und Bogen oder einer Angelschnur.",
    },
    page: 34,
  },
  {
    key: "knives",
    group: "weapon",
    melee: true,
    attribute: "AGL",
    name: { en: "Knives", de: "Messer" },
    text: {
      en: "Short blades for quick work at close quarters, held or thrown.",
      de: "Kurze Klingen für schnelle Arbeit auf engem Raum, geführt oder geworfen.",
    },
    page: 35,
  },
  {
    // unconfirmed English name
    key: "languages",
    group: "core",
    attribute: "INT",
    name: { en: "Languages", de: "Fremdsprachen" },
    text: {
      en: "Understand a foreign tongue or puzzle out old writing; the common language needs no roll.",
      de: "Eine fremde Sprache verstehen oder eine alte Inschrift entziffern; für die Gemeinsprache ist kein Wurf nötig.",
    },
    page: 34,
  },
  {
    // unconfirmed English name
    key: "myths-and-legends",
    group: "core",
    attribute: "INT",
    name: { en: "Myths & Legends", de: "Mythen & Legenden" },
    text: {
      en: "What the old songs say about a ruin, a curse or a long-dead king; a success brings back a piece of lore that may matter.",
      de: "Was die alten Lieder über eine Ruine, einen Fluch oder einen längst toten König erzählen; bei Erfolg fällt dir ein Stück Überlieferung ein, das weiterhelfen kann.",
    },
    page: 34,
  },
  {
    // unconfirmed English name
    key: "performance",
    group: "core",
    attribute: "CHA",
    name: { en: "Performance", de: "Darbietung" },
    text: {
      en: "Win over a crowd as a performer, whether at a tavern table or in a lord's hall.",
      de: "Als Künstler eine Menge für dich gewinnen, ob am Wirtshaustisch oder im Saal eines Fürsten.",
    },
    page: 33,
  },
  {
    key: "persuasion",
    group: "core",
    attribute: "CHA",
    name: { en: "Persuasion", de: "Überzeugen" },
    text: {
      en: "Monsters stay deaf to you unless their entry says otherwise, but innkeepers and captains can be won over. If your request would hurt them, you roll against their WIL, and even a small one may cost you a favor.",
      de: "Monster bleiben taub, wenn bei ihnen nichts anderes steht, aber Wirte und Hauptleute lassen sich gewinnen. Tut ihnen deine Bitte weh, würfelst du gegen ihre WIL, und auch eine kleine kann dich einen Gefallen kosten.",
    },
    page: 34,
  },
  {
    // unconfirmed English name
    key: "riding",
    group: "core",
    attribute: "AGL",
    name: { en: "Riding", de: "Reiten" },
    text: {
      en: "Handle a mount when it counts, like a gallop through a forest or a leap over a ditch; an easy ride needs no roll.",
      de: "Ein Reittier beherrschen, wenn es darauf ankommt, etwa im Galopp durch den Wald oder beim Sprung über einen Graben; ein gemächlicher Ritt braucht keinen Wurf.",
    },
    page: 34,
  },
  {
    // unconfirmed English name
    key: "seamanship",
    group: "core",
    attribute: "INT",
    name: { en: "Seamanship", de: "Seefahrt" },
    text: {
      en: "Steer a boat or ship through rough water and find your course at sea; calm rowing needs no roll.",
      de: "Ein Boot oder Schiff durch raues Wasser lenken und auf See den Kurs finden; gemächliches Rudern braucht keinen Wurf.",
    },
    page: 34,
  },
  {
    key: "sleight-of-hand",
    group: "core",
    attribute: "AGL",
    name: { en: "Sleight of Hand", de: "Fingerfertigkeit" },
    text: {
      en: "Deft hands for delicate work, from coaxing a lock open to palming a ring off a table. Without lockpicks you face a lock with a bane.",
      de: "Geschickte Hände für feine Arbeit, vom Öffnen eines Schlosses bis zum unbemerkten Einstecken eines Rings. Ohne Dietrich hast du am Schloss einen Nachteil.",
    },
    page: 34,
  },
  {
    // unconfirmed English name
    key: "slings",
    group: "weapon",
    melee: false,
    attribute: "AGL",
    name: { en: "Slings", de: "Schleudern" },
    text: {
      en: "Hurl stones with a sling; ammunition lies on every road.",
      de: "Steine mit der Schleuder verschießen; Munition liegt auf jedem Weg.",
    },
    page: 35,
  },
  {
    key: "sneaking",
    group: "core",
    attribute: "AGL",
    name: { en: "Sneaking", de: "Heimlichkeit" },
    text: {
      en: "Get past a guard or vanish behind a barrel. In a group everyone rolls, and one wrong step betrays you all; a lookout rolls Awareness against you, and with no foe in sight or earshot there is nothing to roll.",
      de: "An Wachen vorbeikommen oder hinter einem Fass verschwinden. In der Gruppe würfeln alle, ein Fehltritt verrät euch; wer Ausschau hält, würfelt mit Wahrnehmung dagegen; ohne Feind in Sicht- oder Hörweite entfällt der Wurf.",
    },
    page: 34,
  },
  {
    key: "spears",
    group: "weapon",
    melee: true,
    attribute: "STR",
    name: { en: "Spears", de: "Speere" },
    text: {
      en: "Fight with long-hafted thrusting weapons, and throw the lighter ones.",
      de: "Kampf mit langen Stoßwaffen am Schaft; die leichteren lassen sich auch werfen.",
    },
    page: 35,
  },
  {
    // unconfirmed English name
    key: "spot-hidden",
    group: "core",
    attribute: "INT",
    name: { en: "Spot Hidden", de: "Entdecken" },
    text: {
      en: "Turn up what was meant to stay hidden, from a trapdoor to a stashed purse. Let your friends search too, because each of you gets only one try per spot, and it takes about a stretch.",
      de: "Ans Licht bringen, was verborgen bleiben sollte, von der Falltür bis zum versteckten Beutel. Lass deine Freunde mitsuchen, denn jeder von euch hat je Stelle nur einen Versuch, und der dauert etwa ein Viertel.",
    },
    page: 33,
  },
  {
    key: "staves",
    group: "weapon",
    melee: true,
    attribute: "AGL",
    name: { en: "Staves", de: "Stäbe" },
    text: {
      en: "Fight with a staff, a favorite of wanderers and mages.",
      de: "Kampf mit dem Stab, beliebt bei Wanderern und Magiern.",
    },
    page: 35,
  },
  {
    key: "swimming",
    group: "core",
    attribute: "AGL",
    name: { en: "Swimming", de: "Schwimmen" },
    text: {
      en: "Keep your head above water when the current, the cold or your own gear works against you. Chainmail or plate armor gives a bane.",
      de: "Den Kopf über Wasser halten, wenn Strömung, Kälte oder die eigene Ausrüstung gegen dich arbeiten. Im Kettenpanzer oder Plattenharnisch hast du einen Nachteil.",
    },
    page: 34,
  },
  {
    // unconfirmed English name
    key: "swords",
    group: "weapon",
    melee: true,
    attribute: "STR",
    name: { en: "Swords", de: "Schwerter" },
    text: {
      en: "Fight with swords, from a short sword to a two-handed greatsword.",
      de: "Kampf mit Schwertern, vom Kurzschwert bis zum zweihändigen Großschwert.",
    },
    page: 35,
  },
];
