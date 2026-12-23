import "./test-dom";
import { ChannelType } from "@sharkord/plugin-sdk";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { PARTY_GM_ONLY, ROLL_NO_PUSH, type CharacterPatch, type CharacterView, type InitiativeProps } from "../contract";
import type { CheckOutcome, CheckResult } from "../dice/check";
import { roll } from "../dice/dice";
import { HELP_LINES } from "../help-text";
import { TEXTS } from "../texts";
import { sampleCharacter } from "./sample-character";
import { installSdkMock, installUiMock, resetUserData, sdk, setUserData } from "./sdk-mock";
import { englishIn, shownTexts } from "./text-sweep";

// Every surface drawn in German, on the real stores with a stand-in SDK and plain-element ui components.
installSdkMock();
installUiMock();

const { createRoot } = await import("react-dom/client");
const { DragonbanePage } = await import("./dragonbane-page");
const { VoiceSheet } = await import("./voice-sheet");
const { GmPage } = await import("./gm-page");
const { VoiceCardBadge, VoiceRowHp } = await import("./voice-badges");
const { SecretRolls } = await import("./secret-rolls");
const { TurnNotifier } = await import("./turn-notifier");
const { CheckRoll, DiceRoll } = await import("./dice-roll");
const { InitiativeTracker } = await import("./initiative-tracker");
const { dropNotes } = await import("./voice/notes-draft");
const { CharacterSheet, SheetAbilities } = await import("./sheet/blocks");

const asta = sampleCharacter({ active: true });
const brann = sampleCharacter({ id: "8:00000000-0000-4000-8000-000000000002", ownerUserId: 8, name: "Brann", active: true, damageBonus: { STR: "none", AGL: "none" } });
const NO_WRITE = "ROLL_NO_WRITE: You cannot write in this channel. Open a channel you can write in and roll again.";
const HOTKEY_ID = "toggle-character-sheet";
// happy-dom's observer never reports, so a table stays in cards unless a test sets a width.
const NoOpResizeObserver = globalThis.ResizeObserver;

let roots: Root[] = [];

beforeEach(() => {
  localStorage.clear();
  sdk.ownUserId = 7;
  sdk.calls = [];
  sdk.payloads = [];
  sdk.answers = {};
  sdk.users = [{ id: 7, name: "Mira" }];
  sdk.currentVoiceChannelId = undefined;
  sdk.selectedChannelId = 1;
  sdk.channels = [{ id: 1, name: "General", type: ChannelType.TEXT }];
  sdk.hotkeys = {};
  sdk.hotkeysEnabled = false;
  sdk.notifications = [];
  setUserData({ language: "de" });
});

afterEach(async () => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = "";
  globalThis.ResizeObserver = NoOpResizeObserver;
  resetUserData();
  // the party store closes a tick after the last unmount
  await Bun.sleep(1);
});

function render(node: ReactNode): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(node));
  return container;
}

/** Makes every observed element report this width, as a container of that width would. */
function containerWidth(width: number) {
  globalThis.ResizeObserver = class {
    report: ResizeObserverCallback;
    constructor(report: ResizeObserverCallback) {
      this.report = report;
    }
    observe(target: Element) {
      this.report([{ target, contentRect: { width } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

const click = (target: Element | null | undefined) => act(async () => (target as HTMLElement).click());
function choose(select: HTMLSelectElement, value: string) {
  select.value = value;
  return act(async () => select.dispatchEvent(new Event("change", { bubbles: true })));
}
function typeInto(input: HTMLInputElement, value: string) {
  // React tracks the value it set; the prototype's setter bypasses that, as typing does.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  act(() => input.dispatchEvent(new Event("input", { bubbles: true })));
}
const textsOf = (scope: ParentNode, selector: string) => Array.from(scope.querySelectorAll(selector), (element) => element.textContent);
const attributesOf = (scope: ParentNode, selector: string, name: string) => Array.from(scope.querySelectorAll(selector), (element) => element.getAttribute(name));
function labelled(scope: ParentNode, text: string) {
  const label = Array.from(scope.querySelectorAll("label")).find((candidate) => candidate.textContent === text);
  return label ? (document.getElementById(label.htmlFor) as HTMLInputElement & HTMLSelectElement) : undefined;
}
const buttonNamed = (scope: ParentNode, text: string) => Array.from(scope.querySelectorAll("button")).find((button) => button.textContent === text);
/** the texts a control points to with aria-describedby */
const describedTexts = (control: Element) => (control.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent);
/** the first skill row, which rolls on a click */
const rollRow = (scope: ParentNode) => scope.querySelector<HTMLButtonElement>('li button[aria-label^="Würfeln: "]') ?? undefined;
const optionTexts = (select: HTMLSelectElement | undefined) => Array.from(select?.options ?? [], (option) => option.textContent);
/** The comboboxes named "Art", the kind of each ability, in row order. */
const kindSelects = (scope: ParentNode) =>
  Array.from(scope.querySelectorAll("select")).filter((select) => Array.from(scope.querySelectorAll("label")).some((label) => label.htmlFor === select.id && label.textContent === "Art"));
/** The English dictionary texts left in the surface; texts that are not the DOM's, as a notification, come as `more`. */
const englishLeft = (root: Node, more: string[] = []) => englishIn([...shownTexts(root), ...more]);

test("the sheet shows its sections, fields and column headers in the rulebook's German terms, and no English text", () => {
  containerWidth(1000);
  const sheet = render(<CharacterSheet character={sampleCharacter()} onChange={() => {}} />);

  expect(textsOf(sheet, "h2")).toEqual(["Charakter", "Attribute und Zustände", "Trefferpunkte und Willenskraft", "Fertigkeiten", "Fähigkeiten", "Ausrüstung", "Notizen"]);
  expect(textsOf(sheet, "h3")).toEqual(["Waffen", "Rüstung", "Gegenstände", "Münzen"]);
  expect(textsOf(sheet, '[role="columnheader"]')).toEqual([
    ...["Fertigkeit", "Attribut", "Wert", "Geübt", "Steig.", "Entfernen"],
    ...["Fähigkeit", "Art", "WP-Kosten", "Entfernen"],
    ...["Waffe", "Griff", "Reichw.", "Schaden", "Haltbarkeit", "Merkmale", "Entfernen"],
  ]);
  expect(textsOf(sheet, "label")).toEqual([
    ...["Name", "Volk", "Beruf", "Alter", "Schwäche", "Andenken"],
    ...["STÄ", "Erschöpft", "KON", "Kränkelnd", "GEW", "Benommen", "INT", "Wütend", "WIL", "Verängstigt", "CHA", "Verzagt"],
    ...["Bewegung", "Schadensbonus STÄ", "Schadensbonus GEW"],
    ...["TP aktuell", "TP Maximum", "WP aktuell", "WP Maximum"],
    ...["Fertigkeit", "Attribut", "Wert", "Geübt", "Steigerung"],
    ...["Fähigkeit", "Art", "WP-Kosten", "Fähigkeit", "Art", "WP-Kosten"],
    ...["Waffe", "Griff", "Reichweite", "Schaden", "Haltbarkeit", "Merkmale"],
    ...["Rüstung", "Rüstungswert (Rüstung)", "Helm", "Rüstungswert (Helm)"],
    ...["Gegenstand", "Anzahl", "Gold", "Silber", "Kupfer"],
  ]);
  expect(textsOf(sheet, "button")).toEqual([
    ...["Entfernen", "Fertigkeit hinzufügen", "Entfernen", "Entfernen", "Fähigkeit hinzufügen"],
    ...["Entfernen", "Waffe hinzufügen", "Entfernen", "Gegenstand hinzufügen"],
  ]);
  expect(attributesOf(sheet, "button[aria-label]", "aria-label")).toEqual([
    ...["Fertigkeit 1 entfernen", "Fähigkeit 1 entfernen", "Fähigkeit 2 entfernen", "Waffe 1 entfernen", "Gegenstand 1 entfernen"],
  ]);
  expect(kindSelects(sheet).map((select) => select.selectedOptions[0]?.textContent)).toEqual(["Angeborene Fähigkeit", "Heroisches Talent"]);
  expect(sheet.textContent).toContain("(GEW 15)");
  expect(englishLeft(sheet)).toEqual([]);
});

test("the sheet as cards shows its labels in German, and no English text", () => {
  containerWidth(300);
  const sheet = render(<CharacterSheet character={sampleCharacter()} onChange={() => {}} />);

  expect(sheet.querySelectorAll('[role="table"]').length).toBe(0);
  expect(textsOf(sheet, "label")).toContain("Steigerung");
  expect(englishLeft(sheet)).toEqual([]);
});

// What each table needs, summed from its columns as in the English sheet test: German changes no width.
const SKILLS_NEED = 112 + 148 + 88 + 64 + 48 + 80 + 5 * 8;
const ABILITIES_NEED = 112 + 200 + 88 + 80 + 3 * 8;
const WEAPONS_NEED = 112 + 72 + 72 + 72 + 88 + 112 + 80 + 6 * 8;

test.each([
  ["Fertigkeiten", SKILLS_NEED],
  ["Fähigkeiten", ABILITIES_NEED],
  ["Waffen", WEAPONS_NEED],
] as const)("in German the %s table becomes rows at exactly the width its columns need, as in English", (label, needed) => {
  const reports: ((width: number) => void)[] = [];
  globalThis.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) {
      reports.push((width) => callback([{ contentRect: { width } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver));
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  const sheet = render(<CharacterSheet character={sampleCharacter()} onChange={() => {}} />);
  const tables = () => attributesOf(sheet, '[role="table"]', "aria-label");
  const reportAll = (width: number) => act(() => reports.forEach((report) => report(width)));

  expect(reports.length).toBe(3);
  reportAll(needed - 1);
  const below = tables();
  reportAll(needed);
  expect([below.includes(label), tables().includes(label)]).toEqual([false, true]);
});

test("a choice shows its German text and sends the stored key: an attribute, a damage bonus and a condition", async () => {
  const patches: CharacterPatch[] = [];
  const skill = { ...sampleCharacter().skills[0]!, attribute: "STR" as const };
  const sheet = render(<CharacterSheet character={sampleCharacter({ skills: [skill] })} onChange={(patch) => patches.push(patch)} />);
  const attribute = labelled(sheet, "Attribut")!;
  const bonus = labelled(sheet, "Schadensbonus GEW")!;
  expect([optionTexts(attribute), attribute.selectedOptions[0]?.textContent]).toEqual([["STÄ", "KON", "GEW", "INT", "WIL", "CHA"], "STÄ"]);
  expect([optionTexts(bonus), bonus.selectedOptions[0]?.textContent]).toEqual([["keiner", "W4", "W6"], "W4"]);

  const valueOf = (select: HTMLSelectElement, text: string) => Array.from(select.options).find((option) => option.textContent === text)!.value;
  await choose(attribute, valueOf(attribute, "GEW"));
  await choose(bonus, valueOf(bonus, "keiner"));
  await click(labelled(sheet, "Benommen"));

  expect(patches).toEqual([{ skills: [{ ...skill, attribute: "AGL" }] }, { damageBonus: { AGL: "none" } }, { conditions: { dazed: false } }]);
});

test("an ability's kind shows its German text and sends the stored key", async () => {
  const patches: CharacterPatch[] = [];
  const [innate, heroic] = sampleCharacter().abilities;
  const sheet = render(<CharacterSheet character={sampleCharacter()} onChange={(patch) => patches.push(patch)} />);
  const kind = kindSelects(sheet)[0]!;
  expect(Array.from(kind.options, (option) => [option.value, option.textContent])).toEqual([
    ["innate", "Angeborene Fähigkeit"],
    ["heroic", "Heroisches Talent"],
  ]);

  await choose(kind, Array.from(kind.options).find((option) => option.textContent === "Heroisches Talent")!.value);

  expect(patches).toEqual([{ abilities: [{ ...innate!, kind: "heroic" }, heroic!] }]);
});

test("the Dragonbane page with characters shows its choices, header, section bar, help, menu, dialog and save bar in German, and no English text", async () => {
  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([asta, { ...brann, ownerUserId: 7, active: false }]));
  await click(buttonNamed(page, "Hilfe"));
  await click(buttonNamed(page, "Neuer Charakter"));
  await click(page.querySelector('[role="menuitem"]'));
  const bar = page.querySelector("nav");
  const header = { bar: [bar?.getAttribute("aria-label"), textsOf(bar!, "button")], badge: page.querySelector("h2 + [data-badge]")?.textContent };
  const readView = { edit: buttonNamed(page, "Bogen bearbeiten") !== undefined, english: englishLeft(page) };
  await click(buttonNamed(page, "Bogen bearbeiten"));
  const done = buttonNamed(page, "Fertig") !== undefined;
  typeInto(labelled(page, "TP aktuell")!, "4");

  expect(page.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe("DE");
  expect(textsOf(page, "section[id] p")).toEqual(HELP_LINES.de);
  expect(optionTexts(labelled(page, "Charakter"))).toEqual(["Asta · Aktiv", "Brann"]);
  expect(header).toEqual({ bar: ["Abschnitte", ["Werte", "Fertigkeiten", "Fähigkeiten", "Ausrüstung", "Notizen"]], badge: "Aktiv" });
  expect([labelled(page, "Name des neuen Charakters") !== undefined, buttonNamed(page, "Charakter anlegen") !== undefined]).toEqual([true, true]);
  expect(attributesOf(page, "button[aria-label^='Weitere']", "aria-label")).toEqual(["Weitere Aktionen für Asta"]);
  expect(textsOf(page, '[role="menuitem"]')).toEqual(["Charakter löschen"]);
  expect(textsOf(page, "[data-dialog] button")).toEqual(["Abbrechen", "Löschen"]);
  expect(page.querySelector("[data-dialog]")?.textContent).toContain("Asta löschen?Der Charakter und sein ganzer Bogen sind dann endgültig weg.");
  expect(page.textContent).toContain("Der Name deines aktiven Charakters steht im Kampf in der Reihenfolge.");
  expect(page.textContent).toContain("Du hast ungespeicherte Änderungen");
  expect([buttonNamed(page, "Verwerfen") !== undefined, buttonNamed(page, "Speichern") !== undefined]).toEqual([true, true]);
  expect([readView, done]).toEqual([{ edit: true, english: [] }, true]);
  expect(englishLeft(page)).toEqual([]);
});

test("the Dragonbane page's notices and hints are German: none active, set as active, discarded, saved, created", async () => {
  const kira = sampleCharacter({ id: "7:00000000-0000-4000-8000-000000000003", name: "Kira", active: false });
  sdk.answers["char.update"] = async () => kira;
  sdk.answers["char.create"] = async () => ({ ...kira, id: "7:00000000-0000-4000-8000-000000000004", name: "Ylva" });
  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([kira]));
  const notices: string[] = [];
  // the sheet's status, then the page's status line
  const note = () => notices.push(textsOf(page, '[role="status"]').join(" | "));
  const changeHp = async () => {
    await click(buttonNamed(page, "Bogen bearbeiten"));
    typeInto(labelled(page, "TP aktuell")!, "4");
  };

  expect(page.textContent).toContain("Kein aktiver Charakter. Öffne einen und wähle „Als aktiv setzen“.");
  await click(buttonNamed(page, "Als aktiv setzen"));
  note();
  await changeHp();
  await click(buttonNamed(page, "Verwerfen"));
  note();
  await changeHp();
  await click(buttonNamed(page, "Speichern"));
  note();
  await click(buttonNamed(page, "Neuer Charakter"));
  typeInto(labelled(page, "Name des neuen Charakters")!, "Ylva");
  await click(buttonNamed(page, "Charakter anlegen"));
  note();

  expect(notices).toEqual([
    " | Kira ist jetzt dein aktiver Charakter.",
    "Änderungen verworfen | Kira ist jetzt dein aktiver Charakter.",
    "Gespeichert | Kira ist jetzt dein aktiver Charakter.",
    " | Ylva angelegt.",
  ]);
  expect(englishLeft(page)).toEqual([]);
});

test("the empty Dragonbane page and its loading and failed states are German, and a deletion is reported in German", async () => {
  const empty = render(<DragonbanePage />);
  expect(empty.textContent).toContain("Deine Charaktere werden geladen…");
  expect(englishLeft(empty)).toEqual([]);
  await act(async () => sdk.resolveList([]));

  expect(textsOf(empty, "h2")).toEqual(["Dein erster Charakter", "Erste Schritte"]);
  expect(empty.textContent).toContain("Diese Seite verwahrt deine Dragonbane-Charakterbögen.");
  expect(textsOf(empty, "section:last-child p")).toEqual(HELP_LINES.de);
  expect(englishLeft(empty)).toEqual([]);
  act(() => roots.pop()!.unmount());

  const failed = render(<DragonbanePage />);
  await act(async () => sdk.rejectList(new Error("The server did not answer.")));
  expect(failed.querySelector("span")?.textContent).toBe("Deine Charaktere konnten nicht geladen werden: The server did not answer.");
  act(() => roots.pop()!.unmount());

  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([asta, { ...brann, ownerUserId: 7, active: false }]));
  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
  expect(textsOf(page, '[role="status"]')).toEqual(["Charakter gelöscht. Es gibt ihn nicht mehr; wähle einen anderen oder lege einen neuen an."]);
  expect([buttonNamed(page, "Neuer Charakter") !== undefined, buttonNamed(page, "Hilfe") !== undefined]).toEqual([true, true]);
  expect(englishLeft(page)).toEqual([]);
});

const checkResult = (outcome: CheckOutcome): CheckResult => ({ value: 14, rolls: [7], keptIndex: 0, outcome });

async function openVoiceSheet(characters: CharacterView[]) {
  const voice = render(<VoiceSheet />);
  await act(async () => sdk.resolveList(characters));
  await click(voice.querySelector("button"));
  return voice;
}

test("the voice sheet shows its button, quick changes, rolls, push offer and hotkey in German, and no English text", async () => {
  sdk.hotkeysEnabled = true;
  sdk.answers.roll = async (payload) => checkResult((payload as { kind: string }).kind === "push" ? "dragon" : "failure");
  const voice = await openVoiceSheet([asta]);
  const sheet = voice.querySelector("[data-sheet]")!;
  const button = voice.querySelector("button")!;

  expect([button.getAttribute("aria-label"), button.title, sdk.hotkeys[HOTKEY_ID]?.label]).toEqual(["Charakterbogen", "Charakterbogen", "Charakterbogen ein- und ausblenden"]);
  expect(textsOf(sheet, "h2")).toEqual(["Asta", "Schnelle Änderungen", "Fertigkeiten", "Fähigkeiten"]);
  expect(textsOf(sheet, "h3")).toEqual(["Grundfertigkeiten", "Angeborene Fähigkeiten", "Heroische Talente"]);
  const intro = sheet.querySelector("p");
  expect([intro?.textContent, intro?.className]).toEqual(["Dein aktiver Charakter. Schnelle Änderungen werden sofort gespeichert.", "sr-only"]);
  expect(textsOf(sheet, "span[aria-live]")).toEqual(["TP 9 / 14", "WP 11 / 11"]);
  expect(attributesOf(sheet.querySelector("section")!, "button[aria-label]", "aria-label")).toEqual(["TP −1", "TP +1", "WP −1", "WP +1"]);
  expect(textsOf(sheet.querySelector("section")!, "label")).toEqual(["TP", "WP"]);
  expect(attributesOf(sheet.querySelector("section")!, '[role="meter"]', "aria-label")).toEqual(["Trefferpunkte", "Willenskraft"]);
  expect(textsOf(sheet.querySelector("section")!, "button[aria-pressed]")).toEqual(["Erschöpft", "Kränkelnd", "Benommen", "Wütend", "Verängstigt", "Verzagt"]);
  const choice = sheet.querySelector('[role="radiogroup"][aria-labelledby]')!;
  expect([document.getElementById(choice.getAttribute("aria-labelledby")!)?.textContent, ...textsOf(choice, '[role="radio"]')]).toEqual([
    "Nächster Wurf",
    "Ohne Vorteil oder Nachteil",
    "Vorteil",
    "Nachteil",
  ]);
  expect([buttonNamed(sheet, "Einsetzen · 3 WP")?.getAttribute("aria-label"), textsOf(sheet, "li [data-badge]")]).toEqual(["Steady hand einsetzen (3 WP)", ["passiv"]]);
  expect(sheet.textContent).toContain("Würfe gehen in: #General");
  expect(attributesOf(sheet, "li button", "aria-label")).toEqual(["Würfeln: Sneaking (14)", "Karte: Sneaking", "Karte: Night eyes", "Steady hand einsetzen (3 WP)", "Karte: Steady hand"]);
  expect(buttonNamed(sheet, "Seite Dragonbane öffnen") !== undefined).toBe(true);
  expect(sheet.querySelector('[role="group"] span')?.textContent).toBe("Tastenkürzel: Charakterbogen ein- und ausblenden");

  await click(rollRow(sheet));
  const offer = sheet.querySelector('[role="group"]')!;
  expect([sheet.querySelector('[role="status"]')?.textContent, offer.querySelector("span")?.textContent]).toEqual([
    "Sneaking (14) gewürfelt: 7 · Fehlschlag",
    "Strapaziere den Wurf und nimm einen Zustand:",
  ]);
  expect(textsOf(offer, "button")).toEqual(["Erschöpft", "Kränkelnd", "Wütend", "Verängstigt", "Verzagt"]);
  expect(englishLeft(voice, [sdk.hotkeys[HOTKEY_ID]!.label])).toEqual([]);

  await click(buttonNamed(offer, "Wütend"));
  expect(sheet.querySelector('[role="status"]')?.textContent).toBe("Sneaking strapaziert, Zustand Wütend: 7 · Drache · ◆ für eine Steigerung markiert");
  expect(englishLeft(voice)).toEqual([]);
});

test("the voice sheet's tabs and the Fight tab are German, with and without weapons, and no English text is left", async () => {
  const voice = await openVoiceSheet([{ ...asta, helmet: { name: "Topfhelm", rating: 2 } }]);
  const sheet = voice.querySelector("[data-sheet]")!;
  expect([sheet.querySelector('[role="tablist"]')?.getAttribute("aria-label"), textsOf(sheet, '[role="tab"]')]).toEqual(["Teile des Bogens", ["Fertigkeiten", "Kampf", "Gepäck", "Notizen"]]);
  await click(sheet.querySelectorAll('[role="tab"]')[1]);
  const fight = sheet.querySelector('[role="tabpanel"] section')!;
  expect(fight.textContent!.replaceAll("\u00a0", " ")).toBe("KampfBewegung 10Schadensbonus STÄ — · GEW +W4Rüstung 1Helm 2LongbowSchaden d12 · Reichweite 100 · Haltbarkeit 6 · Griff 2hFertigkeit Bögen fehlt im BogenSchaden W12 + W4");
  expect(attributesOf(fight, "button", "aria-label")).toEqual(["Rüstung 1, Karte: Leather vest", "Helm 2, Karte: Topfhelm", "Karte: Longbow", "Longbow: Schaden W12 + W4"]);
  expect(englishLeft(voice)).toEqual([]);

  act(() => sdk.push({ type: "character", character: { ...asta, weapons: [] }, active: true }));
  expect(fight.textContent).toContain("Noch keine Waffen. Trag sie auf der Seite Dragonbane ein.");
  expect(englishLeft(voice)).toEqual([]);
});

test("in a combat the Fight tab, its order and the announcement are German, and no English text is left", async () => {
  sdk.currentVoiceChannelId = 10;
  const voice = await openVoiceSheet([asta]);
  const sheet = voice.querySelector("[data-sheet]")!;
  await click(sheet.querySelectorAll('[role="tab"]')[1]);
  act(() => sdk.push({ type: "combat", channelId: 10, combat: { round: 2, current: 0, participants: [{ name: "Asta", card: 1, userId: 7 }] } }));
  act(() => sdk.push({ type: "yourTurn", channelId: 1, name: "Asta" }));

  expect([textsOf(sheet, '[role="tab"]'), textsOf(sheet, '[role="tabpanel"] ol li'), sheet.querySelector('[role="tabpanel"] strong')?.textContent]).toEqual([
    ["Fertigkeiten", "Kampf Du bist dran", "Gepäck", "Notizen"],
    ["▸1AstaDu bist dranKarte 1"],
    "Runde 2",
  ]);
  expect(textsOf(sheet, '[role="status"]')).toEqual(["", "Du bist dran: Asta"]);
  expect(englishLeft(voice)).toEqual([]);
});

test("the voice sheet's Gear tab is German, with a removed entry, a change that came first and without gear, and no English text is left", async () => {
  const lamp = { name: "Laterne", quantity: 2 };
  const voice = await openVoiceSheet([{ ...asta, gear: [lamp] }]);
  const sheet = voice.querySelector("[data-sheet]")!;
  await click(sheet.querySelectorAll('[role="tab"]')[2]);
  const gear = sheet.querySelector('[role="tabpanel"]')!;
  expect([textsOf(gear, "h2"), textsOf(gear, "label")]).toEqual([["Münzen", "Gegenstände"], ["Gold", "Silber", "Kupfer", "Gegenstand hinzufügen"]]);
  expect(attributesOf(gear, "li button", "aria-label")).toEqual(["Laterne −1", "Laterne +1", "Laterne entfernen", "Karte: Laterne"]);
  expect(textsOf(gear, "form button")).toEqual(["Hinzufügen"]);
  expect(englishLeft(voice)).toEqual([]);

  sdk.answers["char.update"] = async () => ({ ...asta, gear: [] });
  await click(buttonNamed(gear, "Entfernen"));
  expect([attributesOf(gear, "li button", "aria-label").at(-1), textsOf(gear, '[aria-live="polite"]')]).toEqual(["Rückgängig: Laterne entfernt", ["Laterne entfernt"]]);
  expect(englishLeft(voice)).toEqual([]);

  sdk.answers["char.update"] = async () => Promise.reject(new Error(`CHAR_CHANGED: ${TEXTS.de.server.characters.changed}`));
  sdk.answers["char.get"] = async () => ({ ...asta, gear: [] });
  await click(buttonNamed(gear, "Rückgängig"));
  expect(textsOf(sheet, '[role="alert"]')).toEqual(["Nicht gespeichert: Gepäck inzwischen geändert – bitte noch einmal."]);
  await click(sheet.querySelectorAll('[role="tab"]')[0]);
  await click(sheet.querySelectorAll('[role="tab"]')[2]);
  expect(gear.textContent).toContain("Noch nichts im Gepäck.");
  expect(englishLeft(voice)).toEqual([]);
});

test("the voice sheet's Notes tab is German, saved, refused, in conflict and waiting behind another tab, and no English text is left", async () => {
  const voice = await openVoiceSheet([{ ...asta, weakness: "Misstrauisch", memento: "Knochen", notes: "Alt" }]);
  const sheet = voice.querySelector("[data-sheet]")!;
  const tabs = sheet.querySelectorAll('[role="tab"]');
  await click(tabs[3]);
  const notes = sheet.querySelector('[role="tabpanel"]')!;
  const field = notes.querySelector("textarea")!;
  const status = () => field.nextElementSibling!.textContent;
  expect([textsOf(notes, "h2"), textsOf(notes, "dt"), status()]).toEqual([["Notizen"], ["Schwäche", "Andenken"], "Gespeichert"]);
  expect(englishLeft(voice)).toEqual([]);

  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "Neu");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(status()).toBe("Speichert …");
  sdk.answers["char.update"] = async () => Promise.reject(new Error("Unknown error"));
  await act(async () => field.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  expect(status()).toBe("Nicht gespeichert: Keine Antwort vom Server.Erneut versuchen");
  expect(englishLeft(voice)).toEqual([]);

  expect(textsOf(sheet, '[role="alert"]')).toEqual(["Nicht gespeichert: deine Notizen. Die Zeile unter dem Text sagt, warum."]);

  sdk.answers["char.update"] = async () => Promise.reject(new Error(`CHAR_CHANGED: ${TEXTS.de.server.characters.changed}`));
  await click(buttonNamed(notes, "Erneut versuchen"));
  expect([status(), textsOf(notes, "p").at(-1), textsOf(notes, "button")]).toEqual([
    "Nicht gespeichert: Die Notizen wurden inzwischen geändert. Welcher Text soll bleiben?",
    "Der andere Text",
    ["Meinen Text speichern", "Anderen übernehmen"],
  ]);
  expect(englishLeft(voice)).toEqual([]);

  await click(tabs[0]);
  expect(textsOf(sheet, '[role="alert"]')).toEqual(["Nicht gespeichert: deine Notizen. Im Reiter „Notizen“ steht, warum."]);
  expect(englishLeft(voice)).toEqual([]);
  act(() => dropNotes(asta.id));
});

const dying = { ...asta, hp: { current: 0, max: 14 }, deathRolls: { successes: 1, failures: 0 } };
const TALLY = "Todeswürfe: 1/3 Erfolge, 0/3 Fehlschläge";

test("the voice sheet's death rolls read in German, and no English text", async () => {
  const voice = await openVoiceSheet([dying]);
  const group = voice.querySelector('[data-sheet] [role="group"]')!;

  expect(Array.from(group.children, (part) => part.textContent)).toEqual(["Todeswürfe", "Erfolge", "Fehlschläge", TALLY]);
  expect(attributesOf(group, "button", "aria-label")).toEqual([
    ...["Todeswurf-Erfolge: 1 von 3", "Todeswurf-Erfolge: 2 von 3", "Todeswurf-Erfolge: 3 von 3"],
    ...["Todeswurf-Fehlschläge: 1 von 3", "Todeswurf-Fehlschläge: 2 von 3", "Todeswurf-Fehlschläge: 3 von 3"],
  ]);
  expect(englishLeft(voice)).toEqual([]);
});

test("the GM page's table, panel and form tell the death rolls in German, and no English text", async () => {
  sdk.answers["char.listParty"] = async () => [dying];
  const gm = render(<GmPage />);
  await act(async () => {});
  await click(gm.querySelector("tbody button"));

  expect(textsOf(gm, "td p")).toEqual([TALLY]);
  expect(gm.querySelector('[data-sheet] [role="meter"]')?.nextElementSibling?.textContent).toBe(TALLY);
  const readView = englishLeft(gm);
  await click(buttonNamed(gm, "Bogen bearbeiten"));
  expect([labelled(gm, "Todeswurf-Erfolge")?.value, labelled(gm, "Todeswurf-Fehlschläge")?.value]).toEqual(["1", "0"]);
  expect([readView, englishLeft(gm)]).toEqual([[], []]);
});

test("before the first roll the voice sheet says in German where its result will show, and no English text", async () => {
  const voice = await openVoiceSheet([asta]);
  expect(textsOf(voice.querySelector("[data-sheet] section")!, "p")).toEqual(["", "Hier erscheint das Ergebnis deines Wurfs."]);
  expect(englishLeft(voice)).toEqual([]);
});

test("the voice sheet's skill groups, ability kinds and a Use short of WP read in German, and no English text", async () => {
  const bows = { name: "Bows", attribute: "AGL" as const, value: 12, trained: false, advancement: false };
  const juggling = { ...bows, name: "Juggling" };
  const voice = await openVoiceSheet([{ ...asta, skills: [...asta.skills, bows, juggling], wp: { current: 1, max: 11 } }]);
  const sheet = voice.querySelector("[data-sheet]")!;
  const use = buttonNamed(sheet, "Einsetzen · 3 WP")!;

  expect(textsOf(sheet, "h3")).toEqual(["Grundfertigkeiten", "Waffenfertigkeiten", "Sekundäre Fertigkeiten", "Angeborene Fähigkeiten", "Heroische Talente"]);
  expect([use.title, describedTexts(use)]).toEqual(["2 WP fehlen noch", ["2 WP fehlen noch"]]);
  expect(englishLeft(voice)).toEqual([]);
});

test("the voice sheet's card, its button and its action read in German, and no English text", async () => {
  const voice = await openVoiceSheet([{ ...asta, skills: [{ ...asta.skills[0]!, name: "Heimlichkeit" }] }]);
  const sheet = voice.querySelector("[data-sheet]")!;
  await click(sheet.querySelector('[aria-label="Karte: Heimlichkeit"]'));
  const card = sheet.querySelector('[role="region"]')!;

  expect([card.getAttribute("aria-label"), textsOf(card, "button")]).toEqual(["Karte", ["Zurück", "Würfeln: Heimlichkeit (14)"]]);
  expect(textsOf(card, "p").at(-1)).toBe("Grundregelwerk S. 34 (deutsche Ausgabe)");
  expect(englishLeft(voice)).toEqual([]);
});

test("a Use short of one WP says so in the singular in German", async () => {
  const voice = await openVoiceSheet([{ ...asta, wp: { current: 2, max: 11 } }]);
  const use = buttonNamed(voice.querySelector("[data-sheet]")!, "Einsetzen · 3 WP")!;

  expect([use.title, describedTexts(use)]).toEqual(["1 WP fehlt noch", ["1 WP fehlt noch"]]);
});

test("a quick change of a condition shows the German name and sends the condition's key", async () => {
  const voice = await openVoiceSheet([asta]);
  await click(buttonNamed(voice.querySelector("[data-sheet] section")!, "Benommen"));

  expect(sdk.payloads.filter((_, index) => sdk.calls[index] === "char.update")).toEqual([{ characterId: asta.id, patch: { conditions: { dazed: false } }, expected: { conditions: { dazed: true } } }]);
});

test("the voice sheet's other states are German: no active character, no skill, no channel, voice chat, hotkeys off", async () => {
  sdk.selectedChannelId = undefined;
  const unnamed = { name: " ", attribute: "STR" as const, value: 0, trained: false, advancement: true };
  const voice = await openVoiceSheet([{ ...asta, active: false }, { ...asta, id: "7:b", name: "Kira", active: false, skills: [] }]);
  const sheet = voice.querySelector("[data-sheet]")!;
  expect([textsOf(sheet, "h2")[0], sheet.querySelector("p")?.textContent, labelled(sheet, "Aktiver Charakter") !== undefined]).toEqual([
    "Charakterbogen",
    "Hier öffnet sich dein aktiver Charakter.",
    true,
  ]);
  expect(optionTexts(labelled(sheet, "Aktiver Charakter"))[0]).toBe("Kein Charakter");
  expect(sheet.textContent).toContain("Schalte in deinen Einstellungen die Hotkeys ein, um diesem Bogen eine Taste zuzuweisen.");
  expect(englishLeft(voice)).toEqual([]);
  act(() => roots.pop()!.unmount());

  sdk.channels = [{ id: 2, name: "General Voice", type: ChannelType.VOICE }];
  sdk.selectedChannelId = 2;
  const withSkills = await openVoiceSheet([{ ...asta, skills: [unnamed] }]);
  expect(withSkills.textContent).toContain("Würfe gehen in: General Voice (Voice-Chat)");
  expect([rollRow(withSkills)?.textContent, describedTexts(rollRow(withSkills)!)]).toEqual([
    "Unbenannte Fertigkeit◆für eine Steigerung markiert0",
    ["Würfe gehen in: General Voice (Voice-Chat)", "für eine Steigerung markiert"],
  ]);
  expect(attributesOf(withSkills, "li button", "aria-label")).toEqual([
    "Würfeln: unbenannte Fertigkeit (0)",
    "Karte: Unbenannte Fertigkeit",
    "Karte: Night eyes",
    "Steady hand einsetzen (3 WP)",
    "Karte: Steady hand",
  ]);
  expect(englishLeft(withSkills)).toEqual([]);
  act(() => roots.pop()!.unmount());

  sdk.selectedChannelId = undefined;
  const noSkills = await openVoiceSheet([{ ...asta, skills: [] }]);
  expect([noSkills.textContent?.includes("Noch keine Fertigkeiten. Trag sie auf der Seite Dragonbane ein."), noSkills.textContent?.includes("Kein Kanal offen: Öffne einen Textkanal, um zu würfeln.")]).toEqual([true, true]);
  act(() => roots.pop()!.unmount());

  const none = await openVoiceSheet([]);
  expect(none.textContent).toContain("Du hast noch keinen Charakter. Leg einen auf der Seite Dragonbane an.");
});

test("the GM page shows its table and character panel in German, and no English text", async () => {
  sdk.answers["char.listParty"] = async () => [asta, brann];
  const gm = render(<GmPage />);
  await act(async () => {});
  await click(gm.querySelector("tbody button"));
  const cells = (name: string) =>
    Array.from(gm.querySelectorAll("tbody tr"))
      .find((row) => row.querySelector("th")?.textContent?.startsWith(name))
      ?.querySelectorAll("td");

  const toolbar = gm.querySelector("h1")!.parentElement!;
  expect([textsOf(toolbar, "h1"), textsOf(toolbar, "label"), textsOf(toolbar, "button")]).toEqual([["Gruppe"], ["Nur mein Voice-Kanal"], ["Aktualisieren"]]);
  expect(textsOf(gm.querySelector("table")!, "thead th")).toEqual(["Charakter", "Spieler", "TP", "WP", "Zustände", "Bewegung", "Schadensbonus"]);
  expect(Array.from(cells("Asta") ?? [], (cell) => cell.textContent)).toEqual(["Mira", "9 / 14", "11 / 11", "Benommen", "10", "GEW W4"]);
  expect(Array.from(cells("Brann") ?? [], (cell) => cell.textContent)).toEqual(["Unbekannter Nutzer (#8)", "9 / 14", "11 / 11", "Benommen", "10", "Keiner"]);
  expect(textsOf(gm, "tbody [data-badge]")).toEqual(["Aktiv", "Aktiv"]);
  // kin, profession and age stand as the player typed them
  expect(textsOf(gm.querySelector("[data-sheet] h2")!.parentElement!, "p")).toEqual(["Human · Hunter · adult", "Gespielt von Mira"]);
  expect([gm.querySelector("[data-sheet] button")?.textContent, textsOf(gm, "[data-sheet] section > h2")]).toEqual([
    "Bogen bearbeiten",
    ["Werte", "Fertigkeiten", "Fähigkeiten", "Ausrüstung", "Notizen"],
  ]);
  const readView = englishLeft(gm);
  await click(buttonNamed(gm, "Bogen bearbeiten"));
  expect([buttonNamed(gm, "Fertig") !== undefined, readView, englishLeft(gm)]).toEqual([true, [], []]);
});

test.each([
  ["while it loads", () => new Promise<CharacterView[]>(() => {}), "Die Gruppe wird geladen…"],
  ["after a failed load, with the server's text", () => Promise.reject(new Error("The plugin is not running.")), "Die Gruppe konnte nicht geladen werden: The plugin is not running."],
  ["without characters", async () => [], "Noch keine Charaktere. Spieler legen ihre auf der Seite Dragonbane an."],
] as const)("the GM page's status %s is German", async (_, answer, expected) => {
  sdk.answers["char.listParty"] = answer;
  const gm = render(<GmPage />);
  await act(async () => {});
  expect(gm.querySelector("p")?.textContent).toBe(expected);
});

test("a condition-free character shows None in German on the GM page", async () => {
  sdk.answers["char.listParty"] = async () => [{ ...brann, conditions: { ...brann.conditions, dazed: false } }];
  const gm = render(<GmPage />);
  await act(async () => {});
  expect(Array.from(gm.querySelectorAll("tbody td"), (cell) => cell.textContent)[3]).toBe("Keine");
});

test("the badges show TP and the conditions in German, and no English text", async () => {
  sdk.currentVoiceChannelId = 10;
  const state = { characterId: asta.id, name: "Asta", hp: asta.hp, wp: asta.wp, conditions: ["dazed" as const, "scared" as const] };
  sdk.answers["char.voiceState"] = async () => [{ userId: 7, state }];
  const badges = render(
    <>
      <VoiceCardBadge channelId={10} userId={7} />
      <VoiceRowHp channelId={10} userId={7} />
    </>,
  );
  await act(async () => {});
  const [card, row] = Array.from(badges.children);

  expect([card?.getAttribute("aria-label"), card?.textContent, row?.textContent]).toEqual([
    "Asta, TP 9/14, WP 11/11, benommen, verängstigt",
    "AstaTP 9/14WP 11/11benommenverängstigt",
    "TP 9/14",
  ]);
  act(() => sdk.push({ type: "voiceState", userId: 7, state: { ...state, hp: { current: 0, max: 14 } } }));
  expect(card?.textContent).toContain("TP 0/14 am Boden");
  act(() => sdk.push({ type: "combat", channelId: 10, combat: { round: 1, current: 0, participants: [{ name: "Asta", card: 1, userId: 7 }] } }));
  expect([card?.firstElementChild?.textContent, card?.getAttribute("aria-label")?.startsWith("Am Zug, Asta, TP 0/14")]).toEqual(["AstaAm Zug", true]);
  expect(englishLeft(badges)).toEqual([]);
});

test("a secret roll is announced, counted, listed and notified in German, with the server's text as it came", async () => {
  const top = render(<SecretRolls />);
  act(() => sdk.push({ type: "secretRoll", userId: 8, name: "Brann", text: "d20 = 5", lang: "en" }));
  const button = top.querySelector("button")!;

  expect([top.querySelector('[role="status"]')?.textContent, button.textContent, button.getAttribute("aria-label")]).toEqual([
    "Geheimer Wurf von Brann",
    "Geheime Würfe 1",
    "Geheime Würfe, 1 neu",
  ]);
  expect(sdk.notifications).toEqual([{ title: "Geheimer Wurf", body: "Brann hat geheim gewürfelt" }]);
  await click(button);
  const list = top.querySelector("[data-popover]")!;
  expect([list.getAttribute("aria-label"), list.querySelector("p")?.textContent, list.querySelector("li")?.textContent?.endsWith("Brann: d20 = 5")]).toEqual([
    "Geheime Würfe",
    "Geheime Würfe",
    true,
  ]);
  expect(list.lastElementChild?.textContent).toBe("Neueste zuerst, höchstens 20. Neu laden leert diese Liste.");
  expect(englishLeft(top, sdk.notifications.flatMap(({ title, body }) => [title, body ?? ""]))).toEqual([]);
});

test("the turn notification is German", () => {
  render(<TurnNotifier />);
  act(() => sdk.push({ type: "yourTurn", channelId: 3, name: "Asta" }));

  expect(sdk.notifications).toEqual([{ title: "Du bist dran", body: "Asta ist in der Initiative an der Reihe" }]);
  expect(englishIn(sdk.notifications.flatMap(({ title, body }) => [title, body ?? ""]))).toEqual([]);
});

test.each([
  ["dragon", "Drache"],
  ["demon", "Dämon"],
  ["success", "Erfolg"],
  ["failure", "Fehlschlag"],
] as const)("the check card names a %s in German, its two dice kept and not kept, and no English text", (outcome, word) => {
  const card = render(<CheckRoll props={{ value: 12, rolls: [3, 15], keptIndex: 0, outcome }} messageId={1} channelId={1} />);

  expect([card.querySelector("strong")?.textContent, attributesOf(card, "span[title]", "title")]).toEqual([word, ["behalten", "nicht behalten"]]);
  expect(englishLeft(card)).toEqual([]);
});

test("the dice card keeps its dice notation, and no English text", () => {
  const card = render(<DiceRoll props={roll("2d6+1", () => 3)} messageId={1} channelId={1} />);

  expect(attributesOf(card, "span[title]", "title")).toEqual(["d6", "d6"]);
  expect(englishLeft(card)).toEqual([]);
});

test("the initiative tracker shows the round, the card column and whose turn it is in German, and no English text", () => {
  const order = (current: number): InitiativeProps => ({
    round: 2,
    current,
    participants: [
      { name: "Asta", card: 3, userId: 7 },
      { name: "Brann", card: 6, userId: 8 },
    ],
  });
  const own = render(<InitiativeTracker props={order(0)} messageId={1} channelId={1} />);
  const other = render(<InitiativeTracker props={order(1)} messageId={1} channelId={1} />);

  const header = own.firstElementChild!.firstElementChild!;
  expect([header.querySelector("strong")?.textContent, header.querySelector("span")?.textContent]).toEqual(["Runde 2", "Karte"]);
  expect([textsOf(own, "[aria-current] span").includes("Du bist dran"), textsOf(other, "[aria-current] span").includes("Am Zug")]).toEqual([true, true]);
  expect(textsOf(own, ".sr-only")).toEqual(["Karte ", "Karte "]);
  expect([...englishLeft(own), ...englishLeft(other)]).toEqual([]);
});

test("a server error stands unchanged behind the German prefix in the voice sheet, for a save and for a roll", async () => {
  sdk.answers["char.update"] = () => Promise.reject(new Error("No such character. Reload the list."));
  sdk.answers.roll = () => Promise.reject(new Error(NO_WRITE));
  const voice = await openVoiceSheet([asta]);
  const sheet = voice.querySelector("[data-sheet]")!;

  await click(sheet.querySelector('button[aria-label="TP −1"]'));
  await click(rollRow(sheet));

  expect(textsOf(sheet, '[role="alert"]')).toEqual(["Nicht gespeichert: No such character. Reload the list.", `Nicht gewürfelt: ${NO_WRITE}`]);
});

test("a field error in German still lands at its field, and the bar says Not saved in German", async () => {
  sdk.answers["char.update"] = () => Promise.reject(new Error("hp.max: Must be a whole number from 1 to 30."));
  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([asta]));
  await click(buttonNamed(page, "Bogen bearbeiten"));
  typeInto(labelled(page, "TP Maximum")!, "99");
  await click(buttonNamed(page, "Speichern"));

  const max = labelled(page, "TP Maximum")!;
  expect([max.getAttribute("aria-invalid"), document.getElementById(max.getAttribute("aria-describedby")!)?.textContent]).toEqual(["true", "Must be a whole number from 1 to 30."]);
  expect(page.querySelector('[role="alert"]')?.textContent).toBe("Nicht gespeichert: Must be a whole number from 1 to 30.");
});

test("the GM page tells no access in German from the server's English refusal", async () => {
  sdk.answers["char.listParty"] = () => Promise.reject(new Error(PARTY_GM_ONLY));
  const gm = render(<GmPage />);
  await act(async () => {});

  expect([gm.querySelector("h1")?.textContent, gm.querySelector("p")?.textContent]).toEqual([
    "Kein Zugriff",
    "Diese Seite ist für die Spielleitung. Bitte den Besitzer des Servers um die Rolle der Spielleitung.",
  ]);
});

test("ROLL_NO_PUSH ends the push offer in German as in English, and shows the server's text behind the German prefix", async () => {
  sdk.answers.roll = (payload) => ((payload as { kind: string }).kind === "push" ? Promise.reject(new Error(ROLL_NO_PUSH)) : Promise.resolve(checkResult("failure")));
  const voice = await openVoiceSheet([asta]);
  const sheet = voice.querySelector("[data-sheet]")!;
  await click(rollRow(sheet));
  const offered = () => sheet.textContent!.includes("Strapaziere den Wurf und nimm einen Zustand:");
  const before = offered();
  await click(buttonNamed(sheet.querySelector('[role="group"]')!, "Wütend"));

  expect([before, offered(), sheet.querySelector('[role="alert"]')?.textContent]).toEqual([true, false, `Nicht gewürfelt: ${ROLL_NO_PUSH}`]);
});

test.each([
  ["outside a voice channel", undefined, "Du bist in keinem Voice-Kanal. Tritt einem bei und aktualisiere, um die Charaktere an deinem Tisch zu sehen."],
  ["in a voice channel without an active character", 3, "Niemand in deinem Voice-Kanal hat einen aktiven Charakter. Aktualisiere, sobald Spieler beitreten oder einen wählen."],
] as const)("the GM page's empty voice party %s is explained in German, and no English text", async (_, voiceChannelId, expected) => {
  sdk.currentVoiceChannelId = voiceChannelId;
  sdk.answers["char.listParty"] = async () => [asta];
  const gm = render(<GmPage />);
  await act(async () => {});
  sdk.answers["char.listParty"] = async () => [];
  await click(gm.querySelector('input[type="checkbox"]'));

  expect(gm.querySelector("p")?.textContent).toBe(expected);
  expect(englishLeft(gm)).toEqual([]);
});

test("the GM panel of a character deleted elsewhere says so in German, and no English text", async () => {
  sdk.answers["char.listParty"] = async () => [asta, brann];
  const gm = render(<GmPage />);
  await act(async () => {});
  await click(buttonNamed(gm, "Brann"));
  act(() => sdk.push({ type: "characterDeleted", characterId: brann.id }));
  const panel = gm.querySelector("[data-sheet]")!;

  expect([panel.querySelector("h2")?.textContent, panel.querySelector("p")?.textContent]).toEqual([
    "Charakter gelöscht",
    "Es gibt ihn nicht mehr; schließe dieses Feld und wähle einen anderen.",
  ]);
  expect(englishLeft(gm)).toEqual([]);
});

test("the GM panel of a character no longer listed says so in German, and no English text", async () => {
  sdk.answers["char.listParty"] = async () => [asta, brann];
  const gm = render(<GmPage />);
  await act(async () => {});
  await click(buttonNamed(gm, "Brann"));
  sdk.answers["char.listParty"] = async () => [asta];
  await click(buttonNamed(gm, "Aktualisieren"));

  // the sheet's status, empty, then the note
  expect(textsOf(gm, '[data-sheet] [role="status"]')).toEqual([
    "",
    "Nicht mehr in der Gruppenliste. Das ist der Bogen wie zuletzt geladen; du kannst Änderungen trotzdem speichern.",
  ]);
  expect(englishLeft(gm)).toEqual([]);
});

test("the voice sheet says in German that the characters are loading, and no English text", async () => {
  const voice = render(<VoiceSheet />);
  await click(voice.querySelector("button"));

  expect(voice.querySelector("[data-sheet]")?.textContent).toContain("Deine Charaktere werden geladen…");
  expect(englishLeft(voice)).toEqual([]);
});

test("a failed roll with every condition active says in German that it cannot be pushed, and no English text", async () => {
  sdk.answers.roll = async () => checkResult("failure");
  const conditions = { exhausted: true, sickly: true, dazed: true, angry: true, scared: true, disheartened: true };
  const voice = await openVoiceSheet([{ ...asta, conditions }]);
  const sheet = voice.querySelector("[data-sheet]")!;
  await click(rollRow(sheet));

  expect(sheet.textContent).toContain("Alle Zustände sind aktiv, darum lässt sich dieser Wurf nicht strapazieren.");
  expect(englishLeft(voice)).toEqual([]);
});

test("a roll into an open channel the sheet does not know names it in German, and no English text", async () => {
  sdk.selectedChannelId = 99;
  const voice = await openVoiceSheet([asta]);

  expect(voice.querySelector("[data-sheet]")?.textContent).toContain("Würfe gehen in: den offenen Kanal");
  expect(englishLeft(voice)).toEqual([]);
});

test("a roll and a push of a skill without a name read in German, and no English text", async () => {
  const unnamed = { name: " ", attribute: "STR" as const, value: 10, trained: false, advancement: false };
  const outcomes: CheckOutcome[] = ["dragon", "demon", "failure", "demon"];
  sdk.answers.roll = async () => checkResult(outcomes.shift()!);
  const voice = await openVoiceSheet([{ ...asta, skills: [unnamed] }]);
  const sheet = voice.querySelector("[data-sheet]")!;
  const status = () => sheet.querySelector('[role="status"]')?.textContent;
  await click(rollRow(sheet));
  const dragon = status();
  await click(rollRow(sheet));
  const demon = status()! + sheet.querySelector('[role="status"]')!.nextElementSibling?.textContent;
  expect(englishLeft(voice)).toEqual([]);
  await click(rollRow(sheet));
  const offer = sheet.querySelector('[role="group"] span')?.textContent;
  expect(englishLeft(voice)).toEqual([]);
  await click(buttonNamed(sheet.querySelector('[role="group"]')!, "Wütend"));

  expect([dragon, demon, offer, status()]).toEqual([
    "Probe (14) gewürfelt: 7 · Drache · ◆ für eine Steigerung markiert",
    "Probe (14) gewürfelt: 7 · Dämon · ◆ für eine Steigerung markiertEin Dämon lässt sich nicht strapazieren.",
    "Strapaziere den Wurf und nimm einen Zustand:",
    "Probe strapaziert, Zustand Wütend: 7 · Dämon · ◆ für eine Steigerung markiert",
  ]);
  expect(englishLeft(voice)).toEqual([]);
});

test("a deletion on the page and the last character deleted elsewhere are reported in German, and no English text", async () => {
  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([asta, { ...brann, ownerUserId: 7, active: false }]));
  await click(page.querySelector('[role="menuitem"]'));
  await click(page.querySelector("[data-dialog] button[data-confirm]"));
  const deleted = textsOf(page, '[role="status"]');
  expect(englishLeft(page)).toEqual([]);
  act(() => roots.pop()!.unmount());

  const last = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([asta]));
  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));

  // after the deletion the next character's sheet shows, with its own empty status first
  expect([deleted, textsOf(last, '[role="status"]')]).toEqual([["", "Asta gelöscht."], ["Charakter gelöscht. Es gibt ihn nicht mehr."]]);
  expect(englishLeft(last)).toEqual([]);
});

test("the save bar says in German that it is saving, and no English text", async () => {
  let finish = () => {};
  sdk.answers["char.update"] = () => new Promise((resolve) => (finish = () => resolve(asta)));
  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([asta]));
  await click(buttonNamed(page, "Bogen bearbeiten"));
  typeInto(labelled(page, "TP aktuell")!, "4");
  await click(buttonNamed(page, "Speichern"));
  const saving = buttonNamed(page, "Speichert…") !== undefined;
  const english = englishLeft(page);
  await act(async () => finish());

  expect([saving, english]).toEqual([true, []]);
});

test("a sheet without abilities shows only the German section and its add button, and no English text", () => {
  const sheet = render(<SheetAbilities character={sampleCharacter({ abilities: [] })} onChange={() => {}} />);

  expect([textsOf(sheet, "h2"), textsOf(sheet, "button"), sheet.querySelectorAll("input, select").length]).toEqual([["Fähigkeiten"], ["Fähigkeit hinzufügen"], 0]);
  expect(englishLeft(sheet)).toEqual([]);
});

/** The fields of the column "WP-Kosten", one per ability in row order. */
const wpCosts = (scope: ParentNode) =>
  Array.from(scope.querySelectorAll("label"))
    .filter((label) => label.textContent === "WP-Kosten")
    .map((label) => document.getElementById(label.htmlFor) as HTMLInputElement);

test("a rejected ability lands at its German field on the page, and the bar says Not saved in German", async () => {
  sdk.answers["char.update"] = () => Promise.reject(new Error("abilities[1].wpCost: Must be at most 20 characters long."));
  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([asta]));
  await click(buttonNamed(page, "Bogen bearbeiten"));
  typeInto(wpCosts(page)[1]!, "3 oder 4");
  await click(buttonNamed(page, "Speichern"));

  const costs = wpCosts(page);
  expect(costs.map((cost) => cost.getAttribute("aria-invalid"))).toEqual([null, "true"]);
  expect(document.getElementById(costs[1]!.getAttribute("aria-describedby")!)?.textContent).toBe("Must be at most 20 characters long.");
  expect(page.querySelector('[role="alert"]')?.textContent).toBe("Nicht gespeichert: Must be at most 20 characters long.");
});
