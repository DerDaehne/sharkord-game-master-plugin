import type { WeaponEntry } from "./index";

// Sorted by key. English names marked "unconfirmed" are not in the English Quickstart and come from game knowledge.
// The skill follows the German chapter's descriptions of the weapon skills; "unconfirmed skill" marks a weapon they do not name.
export const WEAPONS: readonly WeaponEntry[] = [
  {
    // unconfirmed English name
    key: "battleaxe",
    name: { en: "Battleaxe", de: "Streitaxt" },
    text: {
      en: "An axe for war, not for firewood. Right for you if you have the muscle and still want a shield in your other hand.",
      de: "Eine Axt für den Krieg, nicht fürs Brennholz. Richtig für dich, wenn du Kraft hast und in der anderen Hand trotzdem einen Schild tragen willst.",
    },
    page: 74,
    skill: "axes",
    str: 13,
    price: { gold: 10 },
  },
  {
    key: "broadsword",
    name: { en: "Broadsword", de: "Breitschwert" },
    text: {
      en: "The soldier's sword: sturdy, dependable and at home in any fight. If you cannot decide, you will not go wrong with this one.",
      de: "Das Schwert der Soldaten: robust, verlässlich und in jedem Kampf zu Hause. Wer sich nicht entscheiden kann, macht hiermit nichts falsch.",
    },
    page: 74,
    skill: "swords",
    str: 10,
    price: { gold: 12 },
  },
  {
    // unconfirmed English name
    key: "dagger",
    name: { en: "Dagger", de: "Dolch" },
    text: {
      en: "Two edges and a point, small enough to vanish under a cloak. A classic among thieves and a good backup for everyone else.",
      de: "Zwei Schneiden und eine Spitze, klein genug für unter den Umhang. Der Klassiker unter Dieben und für alle anderen eine gute Zweitwaffe.",
    },
    page: 74,
    skill: "knives",
    str: null,
    price: { gold: 1 },
  },
  {
    // unconfirmed English name, unconfirmed skill
    key: "flail",
    name: { en: "Flail", de: "Kriegsflegel" },
    text: {
      en: "An iron head on a chain, wild and hard to tame. You cannot parry with it, so bring a shield or make sure you hit first.",
      de: "Ein Eisenkopf an der Kette, wild und schwer zu bändigen. Parieren kannst du damit nicht, also nimm einen Schild dazu oder triff zuerst.",
    },
    page: 74,
    skill: "hammers",
    str: 13,
    price: { gold: 16 },
  },
  {
    // unconfirmed English name
    key: "greatsword",
    name: { en: "Greatsword", de: "Großschwert" },
    text: {
      en: "A blade as long as some foes are tall. For the very strong, who give up the shield and want every swing to leave an impression.",
      de: "Eine Klinge, so lang wie mancher Gegner groß. Für sehr Starke, die auf den Schild verzichten und mit jedem Hieb Eindruck machen wollen.",
    },
    page: 74,
    skill: "swords",
    str: 16,
    price: { gold: 50 },
  },
  {
    // unconfirmed English name, unconfirmed skill
    key: "halberd",
    name: { en: "Halberd", de: "Hellebarde" },
    text: {
      en: "Axe blade, spike and hook on one long pole. It keeps trouble at a distance and has an answer to almost everything, provided you can spare both hands.",
      de: "Axtblatt, Spitze und Haken an einer langen Stange. Sie hält Ärger auf Abstand und hat auf fast alles eine Antwort, solange du beide Hände für sie hast.",
    },
    page: 74,
    skill: "spears",
    str: 13,
    price: { gold: 20 },
  },
  {
    // unconfirmed English name
    key: "hand-crossbow",
    name: { en: "Hand Crossbow", de: "Handarmbrust" },
    text: {
      en: "A pocket-sized crossbow, expensive and a little disreputable. Handy when your other hand is already busy.",
      de: "Eine Armbrust im Taschenformat, teuer und ein wenig anrüchig. Praktisch, wenn deine andere Hand schon beschäftigt ist.",
    },
    page: 75,
    skill: "crossbows",
    str: 7,
    price: { gold: 90 },
    noDamageBonus: true,
  },
  {
    // unconfirmed English name
    key: "handaxe",
    name: { en: "Handaxe", de: "Beil" },
    text: {
      en: "Splits firewood in the morning and shields in the evening. A cheap first weapon for travelers, and one you can hurl after a fleeing foe.",
      de: "Morgens spaltet es Feuerholz, abends Schilde. Eine günstige erste Waffe für Reisende, die du einem Flüchtenden auch hinterherwerfen kannst.",
    },
    page: 74,
    skill: "axes",
    str: 7,
    price: { gold: 2 },
  },
  {
    // unconfirmed English name, unconfirmed skill
    key: "heavy-blunt-object",
    name: { en: "Heavy Blunt Object", de: "Stumpfer Gegenstand, schwer" },
    text: {
      en: "A bench, a beam, a gravestone: anything you can only just lift. Nobody plans to fight with it, but now and then it is all that is lying around.",
      de: "Eine Sitzbank, ein Balken, ein Grabstein: alles, was du gerade noch hochbekommst. Damit kämpft niemand aus Überzeugung, aber manchmal liegt eben nichts anderes herum.",
    },
    page: 74,
    skill: "hammers",
    str: 16,
    price: null,
  },
  {
    // unconfirmed English name
    key: "heavy-crossbow",
    name: { en: "Heavy Crossbow", de: "Schwere Armbrust" },
    text: {
      en: "A massive device for patient shooters, more at home on a castle wall than on a long march. If you are strong enough to lug it along, make the very first shot count.",
      de: "Ein wuchtiges Gerät für geduldige Schützen, auf der Burgmauer besser aufgehoben als auf langen Märschen. Wenn du stark genug bist, es mitzuschleppen, lass gleich den ersten Schuss zählen.",
    },
    page: 75,
    skill: "crossbows",
    str: 13,
    price: { gold: 200 },
    noDamageBonus: true,
  },
  {
    // unconfirmed English name
    key: "heavy-warhammer",
    name: { en: "Heavy Warhammer", de: "Streithammer, schwer" },
    text: {
      en: "Whatever this hammer hits ends up flat, be it a knight or a cellar door. You need great strength and no fear of standing there without a shield.",
      de: "Was dieser Hammer trifft, ist hinterher platt, ob Ritter oder Kellertür. Du brauchst viel Kraft und darfst dich nicht scheuen, ohne Schild dazustehen.",
    },
    page: 74,
    skill: "hammers",
    str: 16,
    price: { gold: 20 },
  },
  {
    // unconfirmed English name
    key: "knife",
    name: { en: "Knife", de: "Messer" },
    text: {
      en: "Cuts bread, rope and, if need be, throats. Everyone should carry one, if only for the day their real weapon is gone.",
      de: "Schneidet Brot, Seile und zur Not auch Kehlen. Jeder sollte eins dabeihaben, und sei es für den Tag, an dem die eigentliche Waffe weg ist.",
    },
    page: 74,
    skill: "knives",
    str: null,
    price: { silver: 5 },
  },
  {
    key: "lance",
    name: { en: "Lance", de: "Lanze" },
    text: {
      en: "The knight's weapon for a charge at full gallop. Only worth it if you fight from the saddle, on an animal that does not bolt at the noise.",
      de: "Die Ritterwaffe für den Sturmangriff in vollem Galopp. Lohnt sich nur, wenn du vom Sattel aus kämpfst, auf einem Tier, das bei Lärm nicht durchgeht.",
    },
    page: 74,
    skill: "spears",
    str: 13,
    price: { gold: 12 },
  },
  {
    // unconfirmed English name
    key: "large-shield",
    name: { en: "Large Shield", de: "Großschild" },
    text: {
      en: "A wall you carry with you. Strong fighters use it to hold a doorway or to sit out a hail of arrows while the others get into position.",
      de: "Eine Wand zum Mitnehmen. Starke Kämpfer halten damit einen Durchgang oder warten einen Pfeilhagel ab, während die anderen in Stellung gehen.",
    },
    page: 74,
    skill: null,
    str: 13,
    price: { gold: 12 },
  },
  {
    // unconfirmed English name
    key: "large-wooden-club",
    name: { en: "Large Wooden Club", de: "Holzknüppel, groß" },
    text: {
      en: "More tree than weapon, and next to free. If your purse is empty but your arms are strong, nothing else gives you more punch for the money.",
      de: "Mehr Baum als Waffe und fast geschenkt. Wenn dein Beutel leer ist, deine Arme aber stark sind, bekommst du nirgends mehr Wucht fürs Geld.",
    },
    page: 74,
    skill: "hammers",
    str: 16,
    price: { silver: 2 },
  },
  {
    // unconfirmed English name, unconfirmed skill
    key: "light-blunt-object",
    name: { en: "Light Blunt Object", de: "Stumpfer Gegenstand, leicht" },
    text: {
      en: "A jug, a chair leg, a candlestick: whatever is in reach when an evening at the tavern gets out of hand. It will not last long, but it costs nothing either.",
      de: "Krug, Stuhlbein, Kerzenständer: was eben greifbar ist, wenn ein Wirtshausabend aus dem Ruder läuft. Hält nicht lange, kostet aber auch nichts.",
    },
    page: 74,
    skill: "hammers",
    str: null,
    price: null,
  },
  {
    // unconfirmed English name
    key: "light-crossbow",
    name: { en: "Light Crossbow", de: "Leichte Armbrust" },
    text: {
      en: "A solid weapon for hunting and guard duty that lets its mechanism do the work. A good fit if you want to shoot but are no strongman.",
      de: "Eine solide Waffe für Jagd und Wache, bei der die Mechanik die Arbeit macht. Passt gut, wenn du schießen willst, aber kein Kraftprotz bist.",
    },
    page: 75,
    skill: "crossbows",
    str: 7,
    price: { gold: 75 },
    noDamageBonus: true,
  },
  {
    // unconfirmed English name
    key: "light-warhammer",
    name: { en: "Light Warhammer", de: "Streithammer, leicht" },
    text: {
      en: "Compact, top-heavy and unimpressed by metal. A handy answer to foes in chainmail when you do not want to put down your shield.",
      de: "Kompakt, kopflastig und von Metall unbeeindruckt. Die handliche Antwort auf Gegner im Kettenpanzer, wenn du den Schild nicht ablegen willst.",
    },
    page: 74,
    skill: "hammers",
    str: 10,
    price: { gold: 10 },
  },
  {
    key: "long-spear",
    name: { en: "Long Spear", de: "Langspeer" },
    text: {
      en: "Lets you fight from the second row, past a friend's shoulder. Good for anyone who would rather not let the enemy get close at all.",
      de: "Damit kämpfst du aus der zweiten Reihe, an der Schulter deiner Freunde vorbei. Gut für alle, die den Gegner lieber gar nicht erst herankommen lassen.",
    },
    page: 74,
    skill: "spears",
    str: 10,
    price: { gold: 1 },
  },
  {
    key: "longbow",
    name: { en: "Longbow", de: "Langbogen" },
    text: {
      en: "Your fight begins while the enemy is still a dot at the edge of the field. It asks for strong arms and pays off most in open country.",
      de: "Dein Kampf beginnt, wenn der Feind noch ein Punkt am Feldrand ist. Verlangt kräftige Arme und zahlt sich vor allem in offenem Gelände aus.",
    },
    page: 75,
    skill: "bows",
    str: 13,
    price: { gold: 50 },
  },
  {
    // unconfirmed English name
    key: "longsword",
    name: { en: "Longsword", de: "Langschwert" },
    text: {
      en: "A noble blade with real weight to it, often handed down in a family. The next step once a broadsword has become too light for you.",
      de: "Eine edle Klinge mit ordentlich Gewicht, oft in der Familie vererbt. Der nächste Schritt, wenn dir das Breitschwert zu leicht geworden ist.",
    },
    page: 74,
    skill: "swords",
    str: 13,
    price: { gold: 25 },
  },
  {
    // unconfirmed English name
    key: "mace",
    name: { en: "Mace", de: "Streitkolben" },
    text: {
      en: "A metal head on a short haft, plain and honest. It suits fighters of modest strength who want something blunt to go with their shield.",
      de: "Ein Metallkopf auf kurzem Stiel, schlicht und ehrlich. Passt zu Kämpfern mit mäßiger Kraft, die neben dem Schild etwas Stumpfes suchen.",
    },
    page: 74,
    skill: "hammers",
    str: 7,
    price: { gold: 8 },
  },
  {
    // unconfirmed English name, unconfirmed skill
    key: "morningstar",
    name: { en: "Morningstar", de: "Morgenstern" },
    text: {
      en: "A club with a crown of spikes that nobody mistakes for a tool. It takes a strong arm and leaves the other one free for a shield.",
      de: "Eine Keule mit Stachelkranz, die niemand für ein Werkzeug hält. Sie verlangt einen kräftigen Arm und lässt den anderen für den Schild frei.",
    },
    page: 74,
    skill: "hammers",
    str: 13,
    price: { gold: 14 },
  },
  {
    // unconfirmed English name, unconfirmed skill
    key: "parrying-dagger",
    name: { en: "Parrying Dagger", de: "Parierdolch" },
    text: {
      en: "Sits in the weaker hand and is there to catch blades, not to kill. Duelists love it because it guards them without being as bulky as a shield.",
      de: "Liegt in der schwächeren Hand und soll Klingen abfangen, nicht töten. Duellanten lieben ihn, weil er schützt und dabei weniger sperrig ist als ein Schild.",
    },
    page: 74,
    skill: "knives",
    str: null,
    price: { gold: 2 },
  },
  {
    // unconfirmed English name, unconfirmed skill
    key: "scimitar",
    name: { en: "Scimitar", de: "Krummsäbel" },
    text: {
      en: "Curved, quick and fond of the legs. A blade for riders, sailors and all who first send an opponent to the ground and then see what comes next.",
      de: "Geschwungen, schnell und gern auf Beinhöhe. Eine Klinge für Reiter, Seeleute und alle, die ihr Gegenüber erst zu Boden schicken und dann weitersehen.",
    },
    page: 74,
    skill: "swords",
    str: 10,
    price: { gold: 10 },
  },
  {
    key: "shield",
    name: { en: "Shield", de: "Schild" },
    text: {
      en: "Wood and iron between you and harm, and good against arrows too. Whichever melee skill you have on STR will do for a parry.",
      de: "Holz und Eisen zwischen dir und dem Treffer, auch gegen Pfeile gut. Zum Parieren taugt jede deiner Nahkampffertigkeiten, die auf STÄ beruht.",
    },
    page: 74,
    skill: null,
    str: 7,
    price: { gold: 4 },
  },
  {
    // unconfirmed English name
    key: "short-bow",
    name: { en: "Short Bow", de: "Kurzbogen" },
    text: {
      en: "The hunter's bow, short enough for undergrowth and saddle. A good start if you want to keep out of the scrum.",
      de: "Der Bogen der Jäger, kurz genug für Unterholz und Sattel. Ein guter Einstieg, wenn du dich aus dem Getümmel heraushalten willst.",
    },
    page: 75,
    skill: "bows",
    str: 7,
    price: { gold: 25 },
  },
  {
    // unconfirmed English name
    key: "short-spear",
    name: { en: "Short Spear", de: "Kurzspeer" },
    text: {
      en: "Stab while the foe is near, throw when they run. Hardly any other weapon does both so well for so little money.",
      de: "Zustechen, solange der Feind nah ist, werfen, wenn er wegläuft. Kaum eine andere Waffe kann beides so gut für so wenig Geld.",
    },
    page: 74,
    skill: "spears",
    str: 7,
    price: { silver: 5 },
  },
  {
    // unconfirmed English name
    key: "short-sword",
    name: { en: "Short Sword", de: "Kurzschwert" },
    text: {
      en: "Light on the belt and no trouble for a slender arm. A proper sword for halflings, sneaks and other lightweights.",
      de: "Leicht am Gürtel und auch für schmale Arme kein Problem. Ein richtiges Schwert für Halblinge, Schleicher und andere Leichtgewichte.",
    },
    page: 74,
    skill: "swords",
    str: 7,
    price: { gold: 8 },
  },
  {
    // unconfirmed English name
    key: "sling",
    name: { en: "Sling", de: "Schleuder" },
    text: {
      en: "A strip of leather, a pebble and a flick of the wrist. It is light and cheap, so there is room for one even in a mage's robe.",
      de: "Ein Lederstreifen, ein Kiesel und ein Schwung aus dem Handgelenk. Leicht und billig, darum findet sie sogar in der Robe eines Magiers Platz.",
    },
    page: 75,
    skill: "slings",
    str: null,
    price: { silver: 1 },
  },
  {
    key: "small-wooden-club",
    name: { en: "Small Wooden Club", de: "Holzknüppel, klein" },
    text: {
      en: "Cut from a branch or taken off a night watchman. Enough to start with, and for anyone whose purse is as good as empty.",
      de: "Vom Ast geschnitten oder dem Nachtwächter abgenommen. Genug für den Anfang und für alle, deren Geldbeutel so gut wie leer ist.",
    },
    page: 74,
    skill: "hammers",
    str: 7,
    price: { silver: 1 },
  },
  {
    // unconfirmed English name
    key: "staff",
    name: { en: "Staff", de: "Stab" },
    text: {
      en: "A walking aid by day, a weapon by night, and no gate guard looks twice. The obvious choice if you work magic or travel far on foot.",
      de: "Am Tag Wanderstütze, in der Nacht Waffe, und keine Torwache schaut zweimal hin. Naheliegend, wenn du Magie wirkst oder weit zu Fuß unterwegs bist.",
    },
    page: 74,
    skill: "staves",
    str: 7,
    price: { silver: 2 },
  },
  {
    // unconfirmed English name
    key: "trident",
    name: { en: "Trident", de: "Dreizack" },
    text: {
      en: "Fishermen hunt pike with it, gladiators each other. An eye-catcher for anyone who likes to thrust today and throw tomorrow.",
      de: "Fischer jagen damit Hechte, Gladiatoren einander. Ein Hingucker für alle, die heute zustoßen und morgen werfen wollen.",
    },
    page: 74,
    skill: "spears",
    str: 10,
    price: { gold: 5 },
  },
  {
    // unconfirmed English name
    key: "two-handed-axe",
    name: { en: "Two-Handed Axe", de: "Zweihandaxt" },
    text: {
      en: "Leave finesse to others: this axe comes down like a falling tree. With the arms to match, you end a fight before it gets complicated.",
      de: "Feinheiten überlässt du anderen, diese Axt kommt herunter wie ein fallender Baum. Mit den passenden Armen beendest du einen Kampf, bevor er kompliziert wird.",
    },
    page: 74,
    skill: "axes",
    str: 16,
    price: { gold: 25 },
  },
  {
    key: "unarmed",
    name: { en: "Unarmed", de: "Waffenlos" },
    text: {
      en: "Whatever your body has to offer, from fist to knee. It matters when you have been disarmed, lie in chains or had to leave your weapons at the door.",
      de: "Alles, was dein Körper hergibt, von der Faust bis zum Knie. Zählt, wenn man dich entwaffnet hat, du in Ketten liegst oder die Waffen am Eingang bleiben mussten.",
    },
    page: 74,
    skill: "brawling",
    str: null,
    price: null,
  },
];
