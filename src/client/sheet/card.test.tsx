import "../test-dom";
import { afterEach, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { findArmor, findGear, findHeroic, findWeapon } from "../../content";
import type { Character, Skill, Weapon } from "../../contract";
import { sampleCharacter } from "../sample-character";
import { installSdkMock, installUiMock, resetUserData, setUserData } from "../sdk-mock";
import { TEXTS } from "../../texts";
import { englishIn, shownTexts } from "../text-sweep";
import { stageWidth } from "../width-stage";

installSdkMock();
installUiMock();
const { Card, priceText } = await import("./card");
const { SheetView } = await import("./view");
const { createRoot } = await import("react-dom/client");

let roots: Root[] = [];
let stage: ReturnType<typeof stageWidth> | undefined;

afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  stage?.restore();
  stage = undefined;
  document.body.innerHTML = "";
  resetUserData();
});

function mount(node: ReactNode, into: HTMLElement = document.createElement("div")) {
  document.body.append(into);
  const root = createRoot(into);
  roots.push(root);
  act(() => root.render(node));
  return { container: into, rerender: (next: ReactNode) => act(() => root.render(next)) };
}

const skill = (name: string, more: Partial<Skill> = {}): Skill => ({ name, attribute: "AGL", value: 14, trained: false, advancement: false, ...more });
// The heroic ability first, so a place in the group of its kind differs from the place in the list.
const nils = sampleCharacter({
  skills: [skill("Juggling", { value: 9 }), skill(" Sneaking ", { trained: true }), skill("Bows", { value: 13 })],
  abilities: [
    { name: "Steady hand", kind: "heroic", wpCost: "3" },
    { name: "Night eyes", kind: "innate", wpCost: "" },
  ],
  weapons: [...sampleCharacter().weapons, { name: "Family blade", grip: "1h", range: "2", damage: "2d8", durability: 9, features: "Humming" }],
  helmet: { name: "Open helm", rating: 2 },
  gear: [
    { name: "Rope", quantity: 1 },
    { name: "Torch", quantity: 3 },
  ],
});

const textsOf = (scope: ParentNode, selector: string) => Array.from(scope.querySelectorAll(selector), (element) => element.textContent);
/** the card's title, kind line and values as "label value" */
const readCard = (scope: ParentNode) => {
  const values = Array.from(scope.querySelectorAll("dt"), (label) => `${label.textContent} ${label.nextElementSibling!.textContent}`);
  return [scope.querySelector("h3 + p")!.previousElementSibling!.textContent, scope.querySelector("h3 + p")!.textContent, ...values];
};
const cardOf = (character: Character, kind: Parameters<typeof Card>[0]["card"]["kind"], index = 0, name = "") =>
  mount(<Card character={character} card={{ characterId: character.id, kind, index, name }} />).container;

test("a skill's card shows the stored name trimmed, its kind, the sheet's values, the catalog's text and its page", () => {
  // The catalog files Sneaking under AGL; a card that took it from there would not say WIL.
  const character = { ...nils, skills: [skill("Juggling", { value: 9 }), skill(" Sneaking ", { attribute: "WIL", trained: true })] };
  const card = cardOf(character, "skill", 1, " Sneaking ");
  expect(readCard(card)).toEqual(["Sneaking", "Skill · WIL", "Value 14", "Attribute WIL 11", "Trained ●trained"]);
  expect(textsOf(card, "p").slice(1)).toEqual([
    "Get past a guard or vanish behind a barrel. In a group everyone rolls, and one wrong step betrays you all; a lookout rolls Awareness against you, and with no foe in sight or earshot there is nothing to roll.",
    "Rulebook p. 34 (German edition)",
  ]);
});

test("an entry the catalog does not know says so and names no page", () => {
  const card = cardOf(nils, "skill", 0, "Juggling");
  expect(readCard(card)).toEqual(["Juggling", "Skill · AGL", "Value 9", "Attribute AGL 15", "Trained —"]);
  expect(textsOf(card, "p").slice(1)).toEqual(["No short text for this entry."]);
});

test.each([
  ["Heimlichkeit", "en", "Skill · AGL · Sneaking"],
  ["Sneaking", "de", "Fertigkeit · GEW · Heimlichkeit"],
  ["  sneaKING", "en", "Skill · AGL"],
  ["Heimlichkeit", "de", "Fertigkeit · GEW"],
] as const)("a skill stored as %p and read in %s has the kind line %p", (name, language, kindLine) => {
  setUserData({ language });
  const card = cardOf({ ...nils, skills: [skill(name)] }, "skill", 0, name);
  expect([card.querySelector("h3")!.textContent, card.querySelector("h3 + p")!.textContent]).toEqual([name.trim(), kindLine]);
});

test.each([
  ["ability", 0, "Steady hand", ["Steady hand", "Heroic ability", "WP 3"]],
  ["ability", 1, "Night eyes", ["Night eyes", "Innate ability · Human", "WP —"]],
  ["weapon", 1, "Family blade", ["Family blade", "Weapon", "Grip 1h", "Range 2", "Damage 2d8", "Durability 9", "Features Humming"]],
  ["armor", 0, "Leather vest", ["Leather vest", "Armor", "Rating 1"]],
  ["helmet", 0, "Open helm", ["Open helm", "Helmet", "Rating 2"]],
  ["item", 0, "Rope", ["Rope", "Item", "Quantity 1"]],
] as const)("the card of the %s at %p, %s, shows its kind and values and the neutral sentence", (kind, index, name, shown) => {
  const card = cardOf(nils, kind, index, name);
  expect(readCard(card)).toEqual([...shown]);
  expect(textsOf(card, "p").slice(1)).toEqual(["No short text for this entry."]);
});

const heroic = (name: string, wpCost = "3") => ({ name, kind: "heroic" as const, wpCost });
/** a character with this one heroic ability and these skills */
const talented = (name: string, skills: Skill[], wpCost?: string) => ({ ...nils, skills, abilities: [heroic(name, wpCost)] });
const valueOf = (card: ParentNode, label: string) => Array.from(card.querySelectorAll("dt")).find((term) => term.textContent === label)?.nextElementSibling;

test.each([
  ["one skill, a point short", "Companion", [skill("Hunting & Fishing", { value: 11 })], "Hunting & Fishing 12 (Asta: 11 ✗not met)"],
  ["one skill, just enough", "Companion", [skill("Jagen & Fischen", { value: 12 })], "Hunting & Fishing 12 (Asta: 12 ✓met)"],
  ["one skill the sheet lacks", "Companion", [skill("Bows", { value: 18 })], "Hunting & Fishing 12 (Asta: —)"],
  ["either of two skills", "Double Slash", [skill("Axes", { value: 9 }), skill("Schwerter", { value: 13 })], "Axes or Swords 12 (Asta: Swords 13 ✓met)"],
  ["a kind of skill", "Defensive", [skill("Bows", { value: 18 }), skill("Knives", { value: 0 })], "Any melee weapon skill 12 (Asta: Knives 0 ✗not met)"],
  ["a kind the sheet lacks", "Defensive", [skill("Bows", { value: 18 })], "Any melee weapon skill 12 (Asta: —)"],
  ["any weapon", "Veteran", [skill("Bows", { value: 12 })], "Any weapon skill 12 (Asta: Bows 12 ✓met)"],
  ["a melee skill on STR", "Massive Blow", [skill("Knives", { value: 18 }), skill("Hammers", { value: 12 })], "Any STR-based melee weapon skill 12 (Asta: Hammers 12 ✓met)"],
  ["a magic school, which the sheet does not have", "Master Spellcaster", [skill("Bows", { value: 18 })], "Any magic school 12"],
  ["nothing", "Battle Cry", [skill("Bows")], "none"],
])("a requirement of %s reads with the character's own value and a sign", (_what, name, skills, text) => {
  expect(valueOf(cardOf(talented(name, skills), "ability", 0, name), "Requirement")?.textContent).toBe(text);
});

test("a screen reader hears the word in place of the sign", () => {
  const met = valueOf(cardOf(talented("Companion", [skill("Hunting & Fishing")]), "ability", 0, "Companion"), "Requirement")!;
  expect([textsOf(met, '[aria-hidden="true"]'), textsOf(met, ".sr-only")]).toEqual([["✓"], ["met"]]);
});

test("the character's own value goes to the next line as a whole, and value and sign never part", () => {
  const requirement = valueOf(cardOf(talented("Defensive", [skill("Knives", { value: 12 })]), "ability", 0, "Defensive"), "Requirement")!;
  expect(Array.from(requirement.querySelectorAll<HTMLElement>("[style]"), (part) => [part.textContent, part.style.display, part.style.whiteSpace])).toEqual([
    ["(Asta: Knives 12 ✓met)", "inline-block", ""],
    ["Knives 12 ✓met)", "", "nowrap"],
  ]);
});

test.each([
  ["Wuchtschlag", "Beliebige Nahkampffertigkeit auf STÄ 12 (Asta: —)"],
  ["Meisterzauberer", "Beliebige Magieschule 12"],
  ["Veteran", "Beliebige Waffenfertigkeit 12 (Asta: —)"],
  ["Schlachtruf", "keine"],
])("in German %s asks for %p", (name, text) => {
  setUserData({ language: "de" });
  expect(valueOf(cardOf(talented(name, []), "ability", 0, name), "Voraussetzung")?.textContent).toBe(text);
});

test("a character without a name is addressed", () => {
  const card = cardOf({ ...talented("Companion", [skill("Hunting & Fishing", { value: 11 })]), name: " " }, "ability", 0, "Companion");
  expect(valueOf(card, "Requirement")?.textContent).toBe("Hunting & Fishing 12 (You: 11 ✗not met)");
  act(() => setUserData({ language: "de" }));
  expect(valueOf(card, "Voraussetzung")?.textContent).toBe("Jagen & Fischen 12 (Du: 11 ✗nicht erfüllt)");
});

test.each([
  ["Double Slash", " 3 ", " 3 ", undefined],
  ["Double Slash", "03", "03", undefined],
  ["Double Slash", "2", "2 Rulebook: 3 WP", "Rulebook: 3 WP"],
  ["Double Slash", "", "— Rulebook: 3 WP", "Rulebook: 3 WP"],
  ["Catlike", "Variabel", "Variabel", undefined],
  ["Catlike", "variable", "variable", undefined],
  ["Catlike", "1", "1 Rulebook: variable", "Rulebook: variable"],
  ["Focused", "", "—", undefined],
  ["Focused", "—", "—", undefined],
  ["Focused", "0", "0", undefined],
  ["Focused", "1", "1 Rulebook: —", "Rulebook: —"],
])("%s with the cost %p on the sheet reads %p", (name, wpCost, text, muted) => {
  const cost = valueOf(cardOf(talented(name, [], wpCost), "ability", 0, name), "WP")!;
  expect([cost.textContent, cost.querySelector(".text-muted-foreground")?.textContent]).toEqual([text, muted]);
});

test("a heroic ability of the catalog has its cost, requirement, short text and page; an innate one of the same name has none of them", () => {
  const character = { ...talented("Double Slash", [skill("Axes", { value: 12 })]), kin: "" };
  const known = cardOf(character, "ability", 0, "Double Slash");
  expect(readCard(known)).toEqual(["Double Slash", "Heroic ability", "WP 3", "Requirement Axes or Swords 12 (Asta: Axes 12 ✓met)"]);
  expect(textsOf(known, "p").slice(1)).toEqual([findHeroic("Double Slash")!.text.en, "Rulebook p. 36 (German edition)"]);
  const innate = cardOf({ ...character, abilities: [{ name: "Double Slash", kind: "innate", wpCost: "2" }] }, "ability", 0, "Double Slash");
  expect(readCard(innate)).toEqual(["Double Slash", "Innate ability", "WP 2"]);
  expect(textsOf(innate, "p").slice(1)).toEqual(["No short text for this entry."]);
});

/** a character with this one weapon; every value but the name is the sheet's own, unlike the rulebook's */
const armed = (name: string, more: Partial<Character> = {}) => {
  const weapon: Weapon = { name, grip: "1h", range: "12.5 m", damage: "W12", durability: 3, features: "2d8 on Mondays" };
  return { ...nils, weapons: [weapon], ...more };
};
const withStrength = (value: number) => ({ attributes: { ...nils.attributes, STR: value } });

test("a weapon of the catalog names its skill with the character's value, the strength it asks for and its price between the sheet's own values", () => {
  const card = cardOf(armed("Longbow", { skills: [skill("Bows", { value: 14 })], ...withStrength(12) }), "weapon", 0, "Longbow");
  expect(readCard(card)).toEqual([
    "Longbow",
    "Weapon · Bows 14",
    "Grip 1h",
    "STR 13 (Asta: 12 ✗not met)",
    "Range 12.5 m",
    "Damage W12",
    "Durability 3",
    "Price 50 gold",
    "Features 2d8 on Mondays",
  ]);
  expect(textsOf(card, "p").slice(1)).toEqual([findWeapon("Longbow")!.text.en, "Rulebook p. 75 (German edition)"]);
});

test.each([
  ["Longbow", [], "Weapon · Bows"],
  ["Longbow", [skill("Bögen", { value: 9 }), skill("Bows", { value: 14 }), skill("Swords", { value: 18 })], "Weapon · Bows 14"],
  ["Longbow", [skill("Bows", { value: 0 })], "Weapon · Bows 0"],
  ["Waffenlos", [skill("Brawling", { value: 11 })], "Weapon · Brawling 11"],
  ["Shield", [skill("Hammers", { value: 14 })], "Weapon"],
  ["Large Shield", [skill("Swords", { value: 14 })], "Weapon"],
])("the kind line of %s with the skills %j is %p", (name, skills, kindLine) => {
  expect(readCard(cardOf(armed(name, { skills }), "weapon", 0, name))[1]).toBe(kindLine);
});

test("a weapon without a strength requirement and without a price shows a dash for both", () => {
  const card = cardOf(armed("Unarmed"), "weapon", 0, "Unarmed");
  expect([valueOf(card, "STR")?.textContent, valueOf(card, "Price")?.textContent]).toEqual(["—", "—"]);
});

test("armor and helmet show the sheet's rating and the catalog's price, text and page, each only from its own place", () => {
  const worn = { ...nils, armor: { name: "Leather", rating: 5 }, helmet: { name: "Offener Helm", rating: 3 } };
  const armor = cardOf(worn, "armor", 0, "Leather");
  const helmet = cardOf(worn, "helmet", 0, "Offener Helm");
  expect([readCard(armor), readCard(helmet)]).toEqual([
    ["Leather", "Armor", "Rating 5", "Price 2 gold"],
    ["Offener Helm", "Helmet", "Rating 3", "Price 12 gold"],
  ]);
  expect([textsOf(armor, "p").slice(1), textsOf(helmet, "p")[1]]).toEqual([[findArmor("armor", "Leather")!.text.en, "Rulebook p. 73 (German edition)"], findArmor("helmet", "Open Helmet")!.text.en]);
  const swapped = { ...nils, helmet: { name: "Leather", rating: 1 } };
  expect(readCard(cardOf(swapped, "helmet", 0, "Leather"))).toEqual(["Leather", "Helmet", "Rating 1"]);
});

test.each([
  [{ gold: 50 }, "50 gold", "50 Gold"],
  [{ silver: 5, gold: 1 }, "1 gold 5 silver", "1 Gold 5 Silber"],
  [{ copper: 3, silver: 2, gold: 1 }, "1 gold 2 silver 3 copper", "1 Gold 2 Silber 3 Kupfer"],
  [{ silver: 12, perPotency: true as const }, "12 silver × potency", "12 Silber × Wirkstärke"],
  [{ gold: 25, orMore: true as const }, "25 gold or more", "25 Gold oder mehr"],
  [null, "—", "—"],
])("the price %j reads %p in English and %p in German", (price, english, german) => {
  expect([priceText(TEXTS.en, price), priceText(TEXTS.de, price)]).toEqual([english, german]);
});

const packed = (name: string, quantity = 2) => ({ ...nils, gear: [{ name, quantity }] });

test("an item of the catalog shows the sheet's quantity, its price, text and page; one of the player's own, or a weapon among the gear, only the quantity", () => {
  const torch = cardOf(packed("Torch"), "item", 0, "Torch");
  expect(readCard(torch)).toEqual(["Torch", "Item", "Quantity 2", "Price 5 copper"]);
  expect(textsOf(torch, "p").slice(1)).toEqual([findGear("Torch")!.text.en, "Rulebook p. 78 (German edition)"]);
  for (const name of ["Juggling balls", "Dagger"]) {
    const plain = cardOf(packed(name), "item", 0, name);
    expect(readCard(plain)).toEqual([name, "Item", "Quantity 2"]);
    expect(textsOf(plain, "p").slice(1)).toEqual(["No short text for this entry."]);
  }
});

test.each([
  ["Paralyzing Poison", "12 silver × potency"],
  ["Book", "25 gold or more"],
])("the card of %s shows the price %p", (name, price) => {
  expect(valueOf(cardOf(packed(name), "item", 0, name), "Price")?.textContent).toBe(price);
});

test("without a kin an innate ability's kind stands alone, and blank names and values have a stand-in", () => {
  const blank = { ...nils, kin: " ", skills: [skill(" ")], weapons: [{ name: "", grip: "1h" as const, range: " ", damage: "", durability: 0, features: "" }] };
  expect(readCard(cardOf(blank, "ability", 1, "Night eyes"))[1]).toBe("Innate ability");
  expect(readCard(cardOf(blank, "skill", 0, " "))[0]).toBe("Unnamed skill");
  expect(readCard(cardOf(blank, "weapon", 0, ""))).toEqual(["Unnamed entry", "Weapon", "Grip 1h", "Range —", "Damage —", "Durability 0", "Features —"]);
});

/** the view on a page this wide, its section bar 46 px high */
function openView(width: number, { bar = true, character = nils as Character } = {}) {
  stage = stageWidth(width, 46);
  const scroller = document.createElement("div");
  const viewOf = (shown: Character) => <SheetView character={shown} sectionBar={bar ? { current: scroller } : undefined} />;
  const { rerender } = mount(viewOf(character), scroller);
  return { scroller, show: (next: Character) => rerender(viewOf(next)) };
}
const region = (scope: ParentNode) => scope.querySelector<HTMLElement>('[role="region"]') ?? undefined;
const entry = (scope: ParentNode, text: string) => Array.from(scope.querySelectorAll<HTMLButtonElement>("section button")).find((button) => button.textContent!.includes(text));
const press = (target: HTMLElement | undefined) =>
  act(async () => {
    target!.focus();
    target!.click();
  });
/** presses Escape and says whether the view took the key for itself */
async function escape(target: Element) {
  const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  await act(async () => target.dispatchEvent(event));
  return event.defaultPrevented;
}
const focusText = () => (document.activeElement === document.body ? "nothing" : document.activeElement?.textContent);

test("every skill, ability, weapon name, armor, helmet and item is a button that opens a card; values, coins and notes are not", () => {
  const { scroller } = openView(640);
  expect(Array.from(scroller.querySelectorAll("section"), (section) => textsOf(section, "button"))).toEqual([
    [],
    ["trained Sneaking AGL14", "BowsAGL13", "JugglingAGL9"],
    ["Night eyes Innatepassive", "Steady hand Heroic3 WP"],
    ["Longbow", "Family blade", "Leather vest (1)", "Open helm (2)", "Rope ×1", "Torch ×3"],
    [],
  ]);
  const buttons = Array.from(scroller.querySelectorAll<HTMLButtonElement>("section button"));
  expect(new Set(buttons.map((button) => [button.dataset.variant, button.getAttribute("aria-expanded"), button.hasAttribute("aria-controls")].join()))).toEqual(new Set(["ghost,false,false"]));
  const weapon = scroller.querySelector("table button")!;
  expect([weapon.parentElement!.tagName, scroller.querySelectorAll("table button").length]).toEqual(["TD", 2]);
});

test.each([
  ["Sneaking", "Skill · AGL"],
  ["Steady hand", "Heroic ability"],
  ["Night eyes", "Innate ability · Human"],
  ["Longbow", "Weapon · Bows 13"],
  ["Leather vest", "Armor"],
  ["Open helm", "Helmet"],
  ["Torch", "Item"],
])("a click on %s opens its own card in the column beside the list, and a second click closes it", async (name, kindLine) => {
  const { scroller } = openView(640);
  await press(entry(scroller, name));
  const button = entry(scroller, name)!;
  expect(readCard(region(scroller)!).slice(0, 2)).toEqual([name, kindLine]);
  const controlled = document.getElementById(button.getAttribute("aria-controls")!);
  expect([button.getAttribute("aria-expanded"), button.dataset.variant, controlled?.querySelector("h3")?.textContent, region(scroller)!.contains(controlled)]).toEqual(["true", "secondary", name, true]);
  expect(scroller.querySelectorAll('section [aria-expanded="true"]').length).toBe(1);
  await press(button);
  expect([region(scroller)!.textContent, button.getAttribute("aria-expanded"), button.dataset.variant, button.hasAttribute("aria-controls")]).toEqual(["Open an entry to see its card.", "false", "ghost", false]);
});

test("the card's region is named, announces politely, stays the same element from empty to card, and holds no action", async () => {
  const { scroller } = openView(640);
  const before = region(scroller)!;
  await press(entry(scroller, "Sneaking"));
  await press(entry(scroller, "Torch"));
  expect([region(scroller) === before, before.getAttribute("aria-label"), before.getAttribute("aria-live"), before.querySelectorAll("button").length]).toEqual([true, "Card", "polite", 0]);
  expect(readCard(before)[0]).toBe("Torch");
});

test("Escape in the list closes the open card, keeps the focus and takes the key; without a card the key goes on", async () => {
  const { scroller } = openView(640);
  await press(entry(scroller, "Bows"));
  expect(await escape(document.activeElement!)).toBe(true);
  expect([region(scroller)!.textContent, focusText()]).toEqual(["Open an entry to see its card.", "BowsAGL13"]);
  expect(await escape(document.activeElement!)).toBe(false);
});

test("another key in the list leaves the card open and goes on", async () => {
  const { scroller } = openView(640);
  await press(entry(scroller, "Bows"));
  const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  await act(async () => document.activeElement!.dispatchEvent(tab));
  expect([region(scroller)!.querySelector("h3")?.textContent, tab.defaultPrevented]).toEqual(["Bows", false]);
});

test("a view that grows wide hands the focus of the card to its row, the card staying open", async () => {
  const { scroller } = openView(639);
  await press(entry(scroller, "Torch"));
  act(() => stage!.resize(640));
  expect([region(scroller)!.querySelector("h3")?.textContent, focusText()]).toEqual(["Torch", "Torch ×3"]);
});

test("a view that grows narrow with a card open leaves a focus elsewhere where it is", async () => {
  const outside = document.createElement("input");
  document.body.append(outside);
  const { scroller } = openView(640);
  await press(entry(scroller, "Torch"));
  outside.focus();
  act(() => stage!.resize(639));
  expect([scroller.querySelectorAll("section").length, region(scroller)!.querySelector("h3")?.textContent, document.activeElement === outside]).toEqual([0, "Torch", true]);
});

test("a weapon's name breaks between its words only", () => {
  const name = entry(openView(640).scroller, "Longbow")!;
  expect([name.style.whiteSpace, name.style.overflowWrap]).toEqual(["normal", ""]);
});

test("from 640 px on the card has a column of 18rem beside the list, below that none", () => {
  const wide = openView(640).scroller;
  const grid = wide.querySelector("nav")!.nextElementSibling as HTMLElement;
  expect([grid.style.display, grid.style.gridTemplateColumns, grid.children.length, region(wide)?.textContent]).toEqual(["grid", "minmax(0, 1fr) 18rem", 2, "Open an entry to see its card."]);
  stage?.restore();
  const narrow = openView(639).scroller;
  const single = narrow.querySelector("nav")!.nextElementSibling as HTMLElement;
  expect([single.style.display, single.children.length, region(narrow) === undefined]).toEqual(["", 1, true]);
});

test.each([
  ["16 px below the section bar on the page", true, "62px"],
  ["at 16 px where there is no bar", false, "16px"],
])("the card sticks %s", (_where, bar, top) => {
  const { style } = region(openView(640, { bar }).scroller)!;
  expect([style.position, style.top, style.alignSelf]).toEqual(["sticky", top, "start"]);
});

test("in a narrow view the card takes the place of bar and list with the focus on its title, and Back leads to the row", async () => {
  const { scroller } = openView(639);
  await press(entry(scroller, "Night eyes"));
  expect([scroller.querySelector("nav") === null, scroller.querySelectorAll("section").length, readCard(region(scroller)!)[0], focusText()]).toEqual([true, 0, "Night eyes", "Night eyes"]);
  const back = scroller.querySelector("button")!;
  expect([back.textContent, back.dataset.variant, back.dataset.size, scroller.querySelectorAll("button").length]).toEqual(["Back", "ghost", "sm", 1]);
  await press(back);
  expect([scroller.querySelector("nav") !== null, scroller.querySelectorAll("section").length, region(scroller) === undefined, focusText()]).toEqual([true, 5, true, "Night eyes Innatepassive"]);
});

// Safari does not focus a clicked button: the click takes the focus off the title and gives it to nothing.
test("Back leads to the row even when the click took the focus out of the card", async () => {
  const { scroller } = openView(639);
  await press(entry(scroller, "Torch"));
  (document.activeElement as HTMLElement).blur();
  await act(async () => scroller.querySelector("button")!.click());
  expect(focusText()).toBe("Torch ×3");
});

test("Escape in the narrow card leads back to the row too, and there the key goes on", async () => {
  const { scroller } = openView(639);
  await press(entry(scroller, "Torch"));
  expect(await escape(document.activeElement!)).toBe(true);
  expect([region(scroller) === undefined, focusText()]).toEqual([true, "Torch ×3"]);
  expect(await escape(document.activeElement!)).toBe(false);
});

const renamed = { ...nils, skills: nils.skills.map((entry) => (entry.name === "Bows" ? { ...entry, name: "Slings" } : entry)) };
const removed = { ...nils, skills: nils.skills.slice(0, 2) };

test.each([
  ["renamed", renamed],
  ["removed", removed],
])("a narrow card whose entry is %s elsewhere closes, and its focus goes to the section's heading", async (_change, next) => {
  const { scroller, show } = openView(639);
  await press(entry(scroller, "Bows"));
  show(next);
  expect([region(scroller) === undefined, document.activeElement?.tagName, focusText()]).toEqual([true, "H2", "Skills"]);
  // the name coming back does not bring the card back
  show(nils);
  expect(region(scroller) === undefined).toBe(true);
});

test("the last item gone, the focus of its card goes to the heading Gear", async () => {
  const { scroller, show } = openView(639);
  await press(entry(scroller, "Torch"));
  show({ ...nils, gear: [] });
  expect([region(scroller) === undefined, focusText()]).toEqual([true, "Gear"]);
});

test("a card that closes because its entry is gone leaves a focus elsewhere where it is", async () => {
  const outside = document.createElement("input");
  document.body.append(outside);
  const { scroller, show } = openView(639);
  await press(entry(scroller, "Bows"));
  outside.focus();
  show(removed);
  expect([region(scroller) === undefined, document.activeElement === outside]).toEqual([true, true]);
});

test.each([
  ["renamed", renamed],
  ["removed", removed],
])("a card in the column whose entry is %s elsewhere closes", async (_change, next) => {
  const { scroller, show } = openView(640);
  await press(entry(scroller, "Bows"));
  show(next);
  expect([region(scroller)!.textContent, scroller.querySelectorAll('section [aria-expanded="true"]').length]).toEqual(["Open an entry to see its card.", 0]);
});

test.each([640, 639])("at %p px a changed value of the same entry shows in the open card", async (width) => {
  const { scroller, show } = openView(width);
  await press(entry(scroller, "Bows"));
  show({ ...nils, skills: nils.skills.map((skill) => ({ ...skill, value: 17 })) });
  expect(readCard(region(scroller)!).slice(0, 3)).toEqual(["Bows", "Skill · AGL", "Value 17"]);
});

test.each([640, 639])("at %p px a new value of the skill an open card asks for changes number and sign", async (width) => {
  const { scroller, show } = openView(width, { character: talented("Companion", [skill("Hunting & Fishing", { value: 11 })]) });
  await press(entry(scroller, "Companion"));
  const requirement = () => valueOf(region(scroller)!, "Requirement")?.textContent;
  expect(requirement()).toBe("Hunting & Fishing 12 (Asta: 11 ✗not met)");
  show(talented("Companion", [skill("Hunting & Fishing", { value: 12 })]));
  expect(requirement()).toBe("Hunting & Fishing 12 (Asta: 12 ✓met)");
});

test.each([640, 639])("at %p px a new strength changes number and sign in the open card of a weapon", async (width) => {
  const { scroller, show } = openView(width, { character: armed("Longbow", withStrength(12)) });
  await press(entry(scroller, "Longbow"));
  const strength = () => valueOf(region(scroller)!, "STR")?.textContent;
  expect(strength()).toBe("13 (Asta: 12 ✗not met)");
  show(armed("Longbow", withStrength(13)));
  expect(strength()).toBe("13 (Asta: 13 ✓met)");
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((file) => (file.isDirectory() ? sourceFiles(join(dir, file.name)) : [join(dir, file.name)]));
}

// The host's Tailwind generates only the classes that occur in its ui sources.
test.each([
  [640, "Sneaking"],
  [639, "Sneaking"],
  [640, "Companion"],
  [640, "Longbow"],
  [640, "Torch"],
])("at %p px every class with the card of %s open occurs in the host's ui sources", async (width, name) => {
  const uiDir = join(import.meta.dir, "../../../.repos/sharkord/packages/ui/src");
  if (!existsSync(uiDir)) throw new Error(`HOST_SOURCES_MISSING: ${uiDir} does not exist; run \`bun run setup\` to check out the pinned host sources`);
  const hostTokens = new Set(sourceFiles(uiDir).flatMap((path) => readFileSync(path, "utf8").split(/[\s'"`{}()]+/)));
  const { scroller } = openView(width, { character: { ...nils, abilities: [heroic("Companion", "")] } });
  await press(entry(scroller, name));
  const classes = Array.from(scroller.querySelectorAll("[class]")).flatMap((element) => Array.from(element.classList));
  expect(classes).toContain("text-muted-foreground");
  expect([...new Set(classes)].filter((token) => !hostTokens.has(token))).toEqual([]);
});

test.each([640, 639])("at %p px the card reads in German, and no English text is left", async (width) => {
  setUserData({ language: "de" });
  const { scroller } = openView(width, { character: { ...nils, skills: [skill("Heimlichkeit", { trained: true })] } });
  const empty = region(scroller)?.textContent;
  await press(entry(scroller, "Heimlichkeit"));
  expect(empty).toBe(width === 640 ? "Öffne einen Eintrag, um seine Karte zu sehen." : undefined);
  expect(region(scroller)!.getAttribute("aria-label")).toBe("Karte");
  expect(readCard(region(scroller)!)).toEqual(["Heimlichkeit", "Fertigkeit · GEW", "Wert 14", "Attribut GEW 15", "Geübt ●geübt"]);
  expect(textsOf(region(scroller)!, "p").at(-1)).toBe("Grundregelwerk S. 34 (deutsche Ausgabe)");
  expect(textsOf(region(scroller)!, "button")).toEqual(width === 640 ? [] : ["Zurück"]);
  expect(englishIn(shownTexts(scroller))).toEqual([]);
});

test("a heroic ability's card reads in German, and no English text is left", async () => {
  setUserData({ language: "de" });
  const character = { ...nils, skills: [skill("Knives", { value: 12 })], abilities: [heroic("Defensive", "2"), heroic("Double Slash")] };
  const { scroller } = openView(640, { character });
  await press(entry(scroller, "Defensive"));
  expect(readCard(region(scroller)!)).toEqual([
    "Defensive",
    "Heroisches Talent",
    "WP 2 Grundregelwerk: 3 WP",
    "Voraussetzung Beliebige Nahkampffertigkeit 12 (Asta: Messer 12 ✓erfüllt)",
  ]);
  expect(["Defensive", "Double Slash"].map((name) => entry(scroller, name)!.textContent)).toEqual([
    "Defensive Beliebige Nahkampffertigkeit 122 WP",
    "Double Slash Äxte oder Schwerter 123 WP",
  ]);
  expect(englishIn(shownTexts(scroller))).toEqual([]);
});

test("the cards of a weapon and an armor read in German, the sheet's own values as typed, and no English text is left", async () => {
  setUserData({ language: "de" });
  const character = armed("Langbogen", { skills: [skill("Bows", { value: 14 })], armor: { name: "Lederrüstung", rating: 1 }, helmet: null, gear: [] });
  const { scroller } = openView(640, { character });
  await press(entry(scroller, "Langbogen"));
  expect(readCard(region(scroller)!)).toEqual([
    "Langbogen",
    "Waffe · Bögen 14",
    "Griff 1h",
    "STÄ 13 (Asta: 12 ✗nicht erfüllt)",
    "Reichweite 12.5 m",
    "Schaden W12",
    "Haltbarkeit 3",
    "Preis 50 Gold",
    "Merkmale 2d8 on Mondays",
  ]);
  expect(englishIn(shownTexts(region(scroller)!))).toEqual([]);
  await press(entry(scroller, "Lederrüstung"));
  expect(readCard(region(scroller)!)).toEqual(["Lederrüstung", "Rüstung", "Rüstungswert 1", "Preis 2 Gold"]);
  expect(englishIn(shownTexts(region(scroller)!))).toEqual([]);
});

test.each([
  ["Fackel", "5 Kupfer"],
  ["Gift, Lähmung", "12 Silber × Wirkstärke"],
  ["Buch", "25 Gold oder mehr"],
])("the card of %s reads in German with the price %p, and no English text is left", async (name, price) => {
  setUserData({ language: "de" });
  const { scroller } = openView(640, { character: packed(name) });
  await press(entry(scroller, name));
  expect(readCard(region(scroller)!)).toEqual([name, "Gegenstand", "Anzahl 2", `Preis ${price}`]);
  expect(englishIn(shownTexts(region(scroller)!))).toEqual([]);
});
