import type { ArmorEntry } from "./index";

// Sorted by key. English names marked "unconfirmed" are not in the English Quickstart and come from game knowledge.
export const ARMOR: readonly ArmorEntry[] = [
  {
    key: "chainmail",
    slot: "armor",
    name: { en: "Chainmail", de: "Kettenpanzer" },
    text: {
      en: "Thousands of iron rings over thick cloth, the pride of every mercenary who has survived a few jobs. Serious protection if you mean to stand in the front row.",
      de: "Tausende Eisenringe über dickem Stoff, der Stolz aller Söldner, die schon ein paar Aufträge überlebt haben. Ernsthafter Schutz, wenn du in der ersten Reihe stehen willst.",
    },
    page: 73,
    price: { gold: 50 },
  },
  {
    // unconfirmed English name
    key: "great-helm",
    slot: "helmet",
    name: { en: "Great Helm", de: "Topfhelm" },
    text: {
      en: "An iron pot with a slit for the eyes, and the best head protection money can buy. For knights and anyone else who plans to stand where the blows rain down.",
      de: "Ein eiserner Topf mit Sehschlitz und der beste Kopfschutz, den es zu kaufen gibt. Für Ritter und alle anderen, die dort stehen wollen, wo es Hiebe hagelt.",
    },
    page: 73,
    price: { gold: 100 },
  },
  {
    key: "leather",
    slot: "armor",
    name: { en: "Leather", de: "Lederrüstung" },
    text: {
      en: "Tough hide that follows every movement and costs little. A sound choice for a first journey and for anyone who wants to stay nimble.",
      de: "Zähes Leder, das jede Bewegung mitmacht und wenig kostet. Eine vernünftige Wahl für die erste Reise und für alle, die beweglich bleiben wollen.",
    },
    page: 73,
    price: { gold: 2 },
  },
  {
    // unconfirmed English name
    key: "open-helmet",
    slot: "helmet",
    name: { en: "Open Helmet", de: "Offener Helm" },
    text: {
      en: "Covers the skull but leaves the face free, so your friends still recognize you. A sensible purchase once the first treasure is sold.",
      de: "Schützt den Schädel, lässt aber das Gesicht frei, sodass deine Freunde dich noch erkennen. Eine sinnvolle Anschaffung, sobald der erste Schatz verkauft ist.",
    },
    page: 73,
    price: { gold: 12 },
  },
  {
    key: "plate-armor",
    slot: "armor",
    name: { en: "Plate Armor", de: "Plattenharnisch" },
    text: {
      en: "Steel from the neck to the toes, forged to measure and worth as much as a small farm. Whoever wears it wants to be seen and can take what comes next.",
      de: "Stahl vom Hals bis zu den Zehen, nach Maß geschmiedet und so viel wert wie ein kleiner Hof. Wer so etwas trägt, will gesehen werden und hält aus, was dann kommt.",
    },
    page: 73,
    price: { gold: 500 },
  },
  {
    key: "studded-leather",
    slot: "armor",
    name: { en: "Studded Leather", de: "Beschlagenes Leder" },
    text: {
      en: "Metal rivets stop what would go straight through plain hide. The middle way when simple leather is too thin for you and chainmail too expensive.",
      de: "Metallnieten halten auf, was sonst glatt durchginge. Der Mittelweg, wenn dir einfaches Leder zu dünn und ein Kettenpanzer zu teuer ist.",
    },
    page: 73,
    price: { gold: 10 },
  },
];
