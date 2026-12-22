import { expect, test } from "bun:test";
import { findGear, GEAR } from "./index";

/** Key, printed page, price and names, by kind of item and then by key. */
const ITEMS = {
  "clothing": [
    "boots 75, 2 gold: Stiefel / Boots",
    "cloak 75, 8 silver: Umhang / Cloak",
    "fine-clothes 75, 10 gold: Gute Kleidung / Fine Clothes",
    "fur 75, 1 gold: Pelz / Fur",
    "rags 75, 5 copper: Lumpen / Rags",
    "simple-clothes 75, 5 silver: Schlichte Kleidung / Simple Clothes",
  ],
  "musical instruments": [
    "bagpipes 75, 30 gold: Dudelsack / Bagpipes",
    "drum 75, 4 gold: Trommel / Drum",
    "flute 75, 2 gold: Flöte / Flute",
    "harp 75, 8 gold: Harfe / Harp",
    "horn 75, 6 gold: Horn / Horn",
    "lyre 75, 20 gold: Leier / Lyre",
  ],
  "trade goods": [
    "abacus 76, 2 gold: Rechenbrett / Abacus",
    "advanced-lockpicks 76, 20 gold: Dietrich, verbessert / Advanced Lockpicks",
    "blanket 76, 5 silver: Decke / Blanket",
    "chess-set 76, 1 gold: Schachspiel / Chess Set",
    "dice 76, 1 silver: Würfel / Dice",
    "field-kitchen 76, 4 gold: Feldküche / Field Kitchen",
    "field-ration 76, 1 silver: Feldration / Field Ration",
    "grappling-hook 77, 3 gold: Wurfhaken / Grappling Hook",
    "hemp-rope 76, 1 gold: Seil, Hanf / Hemp Rope",
    "iron-tipped-arrows 76, 2 gold: Köcher für Pfeile mit Eisenspitze / Quiver of Iron-Tipped Arrows",
    "large-tent 77, 4 gold: Zelt, groß / Large Tent",
    "magnifying-glass 76, 30 gold: Vergrößerungsglas / Magnifying Glass",
    "map 76, 5 gold: Landkarte / Map",
    "marbles 76, 1 gold: Murmeln / Marbles",
    "padlock 76, 10 gold: Vorhängeschloss / Padlock",
    "perfume 76, 5 gold: Duftwasser / Perfume",
    "playing-cards 76, 5 silver: Spielkarten / Playing Cards",
    "saddle 76, 10 gold: Sattel / Saddle",
    "signal-whistle 76, 5 silver: Signalpfeife / Signal Whistle",
    "silk-rope 76, 10 gold: Seil, Seide / Silk Rope",
    "simple-lockpicks 76, 1 gold: Dietrich, einfach / Simple Lockpicks",
    "sleeping-fur 76, 1 gold: Schlafpelz / Sleeping Fur",
    "small-tent 77, 2 gold: Zelt, klein / Small Tent",
    "spyglass 76, 50 gold: Fernglas / Spyglass",
    "wooden-tipped-arrows 76, 5 silver: Köcher für Pfeile mit Holzspitze / Quiver of Wooden-Tipped Arrows",
  ],
  "learning and magic": [
    "amulet 77, 3 gold: Amulett / Amulet",
    "book 77, 25 gold orMore: Buch / Book",
    "brooch 77, 5 gold: Brosche / Brooch",
    "chalk 77, 1 copper: Kreide / Chalk",
    "crystal-ball 77, 18 gold: Kristallkugel / Crystal Ball",
    "hourglass 77, 25 gold: Stundenglas / Hourglass",
    "notebook 77, 5 gold: Notizbuch / Notebook",
    "paper 77, 2 silver: Papier / Paper",
    "parchment 77, 1 silver: Pergament / Parchment",
    "quill-and-ink 77, 10 gold: Feder & Tinte / Quill & Ink",
    "reliquary 77, 5 gold: Reliquiar / Reliquary",
    "spellbook 77, 50 gold orMore: Zauberbuch / Spellbook",
    "wand 77, 10 gold: Zauberstab / Wand",
  ],
  "light": [
    "flint-and-tinder 78, 5 silver: Feuerstein & Zunder / Flint & Tinder",
    "lamp-oil 78, 3 silver: Lampenöl / Lamp Oil",
    "lantern 78, 10 gold: Laterne / Lantern",
    "oil-lamp 78, 1 gold: Öllampe / Oil Lamp",
    "tallow-candle 78, 1 copper: Talgkerze / Tallow Candle",
    "torch 78, 5 copper: Fackel / Torch",
  ],
  "tools": [
    "carpentry-tools 78, 8 gold: Schreinerwerkzeug / Carpentry Tools",
    "crowbar 78, 2 gold: Brechstange / Crowbar",
    "hammer 78, 1 gold: Hammer / Hammer",
    "needle-and-thread 78, 3 silver: Nadel & Garn / Needle & Thread",
    "pickaxe 78, 3 gold: Spitzhacke / Pickaxe",
    "saw 78, 5 gold: Säge / Saw",
    "shovel 78, 2 gold: Schaufel / Shovel",
    "sledgehammer 78, 3 gold: Vorschlaghammer / Sledgehammer",
    "smithing-tools 78, 20 gold: Schmiedewerkzeug / Smithing Tools",
    "tanning-tools 78, 5 gold: Gerberwerkzeug / Tanning Tools",
  ],
  "containers": [
    "backpack 79, 3 gold: Rucksack / Backpack",
    "barrel 79, 2 gold: Fass / Barrel",
    "basket 79, 4 silver: Korb / Basket",
    "bottle 79, 1 gold: Flasche / Bottle",
    "bucket 79, 5 copper: Eimer / Bucket",
    "chest 79, 5 gold: Truhe / Chest",
    "clay-jug 79, 5 silver: Tonkrug / Clay Jug",
    "saddlebag 79, 6 gold: Satteltasche / Saddlebag",
  ],
  "medicine": [
    "bandages 79, 5 silver: Verbände / Bandages",
    "healing-potion 79, 50 gold: Heiltrank / Healing Potion",
    "herbal-brew 79, 1 gold: Kräutersud / Herbal Brew",
    "lethal-poison 79, 2 gold perPotency: Gift, tödlich / Lethal Poison",
    "medical-instruments 79, 15 gold: Medizinische Instrumente / Medical Instruments",
    "paralyzing-poison 79, 12 silver perPotency: Gift, Lähmung / Paralyzing Poison",
    "sleeping-poison 79, 6 silver perPotency: Gift, Schlaf / Sleeping Poison",
  ],
  "hunting and fishing": [
    "bear-trap 81, 3 gold: Bärenfalle / Bear Trap",
    "fishing-net 81, 2 gold: Fischnetz / Fishing Net",
    "fishing-rod 81, 8 silver: Angelrute / Fishing Rod",
    "snare 81, 5 copper: Fallstrick / Snare",
  ],
  "vehicles": [
    "canoe 81, 6 gold: Kanu / Canoe",
    "cart 81, 15 gold: Karren / Cart",
    "rowboat 81, 15 gold: Ruderboot / Rowboat",
    "sailboat 81, 40 gold: Segelboot / Sailboat",
    "wagon 81, 30 gold: Fuhrwerk / Wagon",
  ],
  "animals": [
    "caged-carrier-pigeon 81, 2 gold: Brieftaube im Käfig / Caged Carrier Pigeon",
    "chicken 81, 4 silver: Huhn / Chicken",
    "cow 81, 10 gold: Kuh / Cow",
    "donkey 81, 12 gold: Esel / Donkey",
    "guard-dog 81, 15 gold: Wachhund / Guard Dog",
    "pig 81, 2 gold: Schwein / Pig",
    "riding-horse 81, 60 gold: Reitpferd / Riding Horse",
    "sheep 81, 3 gold: Schaf / Sheep",
    "trained-warhorse 81, 400 gold: Abgerichtetes Schlachtross / Trained Warhorse",
  ],
};

test("the gear catalog holds the 99 items of the German chapter's tables with their prices and printed page", () => {
  const rows = GEAR.map(({ key, name, page, price }) => {
    const parts = Object.entries(price).map(([part, value]) => (value === true ? part : `${value} ${part}`));
    return `${key} ${page}, ${parts.join(" ")}: ${name.de} / ${name.en}`;
  });

  expect(rows.toSorted()).toEqual(Object.values(ITEMS).flat().toSorted());
  expect(Object.entries(ITEMS).map(([kind, items]) => `${kind} ${items.length}`)).toEqual([
    "clothing 6",
    "musical instruments 6",
    "trade goods 25",
    "learning and magic 13",
    "light 6",
    "tools 10",
    "containers 8",
    "medicine 7",
    "hunting and fishing 4",
    "vehicles 5",
    "animals 9",
  ]);
  expect(GEAR.length).toBe(99);
});

test("only the three poisons are priced per potency, and only the book and the spellbook have an open-ended price", () => {
  expect(GEAR.filter(({ price }) => price.perPotency).map(({ key }) => key)).toEqual(["lethal-poison", "paralyzing-poison", "sleeping-poison"]);
  expect(GEAR.filter(({ price }) => price.orMore).map(({ key }) => key)).toEqual(["book", "spellbook"]);
});

test("every page lies in the chapter's tables of items, none on the page of services", () => {
  expect([...new Set(GEAR.map(({ page }) => page))].toSorted()).toEqual([75, 76, 77, 78, 79, 81]);
});

test("every item is found by its English and its German name", () => {
  for (const entry of GEAR) {
    expect([entry.key, findGear(entry.name.en)?.key, findGear(entry.name.de)?.key]).toEqual([entry.key, entry.key, entry.key]);
  }
});

test("an item is found whatever the case, the surrounding space and the spelling of the ampersand", () => {
  const names = [" torch ", "FACKEL", "Seil,  Hanf", "Flint and Tinder", "Feuerstein&Zunder", "nadel und garn"];

  expect(names.map((name) => findGear(name)?.key)).toEqual(["torch", "torch", "hemp-rope", "flint-and-tinder", "flint-and-tinder", "needle-and-thread"]);
});

test("a part of a name, a service, a weapon, an empty name and the names of object properties find no item", () => {
  const names = ["Rope", "Seil", "Haarschnitt", "Longbow", "", "  ", "__proto__", "constructor", "toString"];

  expect(names.filter((name) => findGear(name) !== undefined)).toEqual([]);
});
