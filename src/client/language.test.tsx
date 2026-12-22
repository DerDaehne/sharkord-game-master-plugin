import "./test-dom";
import { ChannelType } from "@sharkord/plugin-sdk";
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { act, StrictMode, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { PARTY_GM_ONLY, type CharacterView, type InitiativeProps } from "../contract";
import type { CheckResult } from "../dice/check";
import { roll } from "../dice/dice";
import type { Language } from "../texts";
import { sampleCharacter } from "./sample-character";
import { installSdkMock, installUiMock, resetUserData, sdk, setUserData } from "./sdk-mock";

// The surfaces run on the real stores with a stand-in SDK and plain-element ui components.
installSdkMock();
installUiMock();

const { createRoot } = await import("react-dom/client");
const { firstWrite, useLanguage } = await import("./language");
const { TurnNotifier } = await import("./turn-notifier");
const { DragonbanePage } = await import("./dragonbane-page");
const { VoiceSheet } = await import("./voice-sheet");
const { GmPage } = await import("./gm-page");
const { VoiceCardBadge, VoiceRowHp } = await import("./voice-badges");
const { SecretRolls } = await import("./secret-rolls");
const { CheckRoll, DiceRoll } = await import("./dice-roll");
const { InitiativeTracker } = await import("./initiative-tracker");

const asta = sampleCharacter({ active: true });
const HAPPY_DOM_LANGUAGES = ["en-US", "en"];

let roots: Root[] = [];

beforeEach(() => {
  firstWrite.sent = false;
  sdk.calls = [];
  sdk.payloads = [];
  sdk.answers = {};
  sdk.users = [{ id: 7, name: "Mira" }];
  sdk.currentVoiceChannelId = undefined;
  sdk.selectedChannelId = 1;
  sdk.channels = [{ id: 1, name: "General", type: ChannelType.TEXT }];
});

afterEach(async () => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = "";
  resetUserData();
  browserLanguages(undefined);
  // the party store closes a tick after the last unmount
  await Bun.sleep(1);
});

/** Stubs the browser's language list as a browser reports it; undefined brings back happy-dom's own. */
function browserLanguages(languages: string[] | undefined, language?: string) {
  const own = navigator as unknown as Record<string, unknown>;
  delete own.languages;
  delete own.language;
  if (languages !== undefined || language !== undefined) {
    Object.defineProperty(navigator, "languages", { value: languages, configurable: true });
    Object.defineProperty(navigator, "language", { value: language, configurable: true });
  }
}

/** Renders into a container of its own and returns it. */
function render(node: ReactNode): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(node));
  return container;
}

function LanguageProbe() {
  return <span>{useLanguage().language}</span>;
}
const probe = () => render(<LanguageProbe />);

const click = (target: Element | null | undefined) => act(async () => (target as HTMLElement).click());
/** The control the label with exactly this text names. */
function labelled(scope: ParentNode, text: string) {
  const label = Array.from(scope.querySelectorAll("label")).find((candidate) => candidate.textContent === text);
  return label ? (document.getElementById(label.htmlFor) as HTMLInputElement) : undefined;
}
const switchIn = (scope: ParentNode) => scope.querySelector('[role="radiogroup"][aria-label="Language · Sprache"]') ?? undefined;
const optionIn = (scope: ParentNode, name: "Deutsch" | "English") => switchIn(scope)?.querySelector<HTMLButtonElement>(`[role="radio"][aria-label="${name}"]`) ?? undefined;
const checkedIn = (scope: ParentNode) => Array.from(switchIn(scope)?.querySelectorAll('[aria-checked="true"]') ?? [], (option) => option.textContent).join();
const alertIn = (scope: ParentNode) => scope.querySelector('[role="alert"]')?.textContent;
// a boolean: a failed match on an element prints the whole document
const hasFocus = (element: Element | undefined) => element !== undefined && document.activeElement === element;
const pressKey = (target: HTMLElement | undefined, key: string) =>
  act(async () => target!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));

async function mountPage(characters: CharacterView[] = [asta]) {
  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList(characters));
  return page;
}
/** The page and the open voice sheet, side by side. */
async function mountPageAndSheet() {
  const page = render(<DragonbanePage />);
  const voice = render(<VoiceSheet />);
  await act(async () => sdk.resolveList([asta]));
  await click(voice.querySelector("button"));
  return { page, voice };
}

test("happy-dom reports an English browser, which the English tests rely on", () => {
  expect([...navigator.languages]).toEqual(HAPPY_DOM_LANGUAGES);
  expect(probe().textContent).toBe("en");
});

test("a stored choice wins over the browser in both directions", () => {
  setUserData({ language: "de" });
  const shown = probe();
  expect(shown.textContent).toBe("de");

  browserLanguages(["de-DE", "de"]);
  act(() => setUserData({ language: "en" }));
  expect(shown.textContent).toBe("en");
});

test.each([
  [["de-DE", "de"], "de"],
  [["fr-FR", "de"], "de"],
  [["fr-FR", "en"], "en"],
  [["fr"], "en"],
])("without a choice the browser languages %p give %s", (languages, expected) => {
  browserLanguages(languages);
  expect(probe().textContent).toBe(expected);
});

test("a browser without a language list falls back to its one language", () => {
  browserLanguages(undefined, "de-AT");
  expect(probe().textContent).toBe("de");
});

test.each([["fr"], [5], ["__proto__"], ["toString"], ["constructor"], [["de"]], [null]])("a stored %p counts as no choice, so the browser holds", (stored) => {
  browserLanguages(["de-DE"]);
  setUserData({ language: stored });
  expect(probe().textContent).toBe("de");
});

test("while the user's data loads the browser's language holds, then the stored choice", () => {
  browserLanguages(["de-DE"]);
  setUserData({ language: "en" }, true);
  const shown = probe();
  expect(shown.textContent).toBe("de");

  act(() => setUserData({ language: "en" }));
  expect(shown.textContent).toBe("en");
});

const listStates: [string, () => Promise<void>][] = [
  ["loading", async () => {}],
  ["failed", () => act(async () => sdk.rejectList(new Error("The server did not answer.")))],
  ["without a character", () => act(async () => sdk.resolveList([]))],
  ["with characters", () => act(async () => sdk.resolveList([asta]))],
];

test("the switch is a radio group named in both languages, its options named in their own, and only the one in effect is reached by Tab", async () => {
  const page = await mountPage();
  const options = () =>
    Array.from(switchIn(page)!.querySelectorAll<HTMLButtonElement>('[role="radio"]'), (option) => [
      option.textContent,
      option.getAttribute("aria-label"),
      option.lang,
      option.getAttribute("aria-checked"),
      option.tabIndex,
    ]);
  expect(options()).toEqual([
    ["DE", "Deutsch", "de", "false", -1],
    ["EN", "English", "en", "true", 0],
  ]);

  act(() => setUserData({ language: "de" }));
  expect(options()).toEqual([
    ["DE", "Deutsch", "de", "true", 0],
    ["EN", "English", "en", "false", -1],
  ]);
});

test.each(listStates.slice(0, 3))("the Dragonbane page while %s has the switch at the right of a row of its own before the content", async (_, settle) => {
  const page = render(<DragonbanePage />);
  await settle();
  const row = page.firstElementChild!.firstElementChild as HTMLElement;
  expect([row.firstElementChild === switchIn(page), row.children.length, row.style.flexBasis, row.style.justifyContent, checkedIn(page)]).toEqual([
    true,
    1,
    "100%",
    "flex-end",
    "EN",
  ]);
});

test("the Dragonbane page with characters has its one switch in the header right after Help", async () => {
  const page = await mountPage();
  expect([switchIn(page)?.previousElementSibling?.textContent, page.querySelectorAll('[role="radiogroup"]').length]).toEqual(["Help", 1]);
});

test("after the shown character was deleted elsewhere the switch follows Help, so Tab from the message reaches the choice of character first", async () => {
  const page = await mountPage([asta, sampleCharacter({ id: "7:00000000-0000-4000-8000-000000000002", name: "Brann", active: false })]);
  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
  const first = page.querySelector("select, button, [role=radio]");
  expect([first?.tagName, switchIn(page)?.previousElementSibling?.textContent, checkedIn(page)]).toEqual(["SELECT", "Help", "EN"]);
});

test.each(listStates)("the voice sheet while %s has the switch in its header after the title and the description", async (_, settle) => {
  const voice = render(<VoiceSheet />);
  await settle();
  await click(voice.querySelector("button"));
  const header = voice.querySelector("[data-sheet]")!.firstElementChild!;
  const parts = Array.from(header.children, (part) => (part.firstElementChild === switchIn(voice) ? "switch" : part.tagName));
  expect([parts, checkedIn(voice)]).toEqual([["H2", "P", "switch"], "EN"]);
});

test.each(["en", "de"] as const)("no language select is left, and the GM page and its character panel have no switch in %s", async (language) => {
  setUserData({ language });
  sdk.answers["char.listParty"] = async () => [asta];
  const { page, voice } = await mountPageAndSheet();
  const gm = render(<GmPage />);
  await act(async () => {});
  await click(gm.querySelector("tbody button"));

  const selects = [page, voice, gm].map((surface) => labelled(surface, "Language") ?? labelled(surface, "Sprache"));
  expect([selects.every((select) => select === undefined), gm.querySelector("[data-sheet]") !== null, gm.querySelector('[role="radio"]') === null]).toEqual([true, true, true]);
});

test("one click sends one save that keeps the rest of the user's data, and the page, the voice sheet and the GM page switch at once, both ways", async () => {
  setUserData({ lastRoll: 12 });
  sdk.answers["char.listParty"] = async () => [asta];
  const { page, voice } = await mountPageAndSheet();
  const gm = render(<GmPage />);
  await act(async () => {});
  const shown = () => [
    page.querySelector("nav")?.getAttribute("aria-label"),
    voice.querySelector("[data-sheet] section h2")?.textContent,
    gm.querySelector("h1")?.textContent,
    checkedIn(page),
    checkedIn(voice),
  ];
  expect(shown()).toEqual(["Sections", "Quick changes", "Party", "EN", "EN"]);

  await click(optionIn(page, "Deutsch"));
  expect(sdk.saves).toEqual([{ lastRoll: 12, language: "de" }]);
  expect(shown()).toEqual(["Abschnitte", "Schnelle Änderungen", "Gruppe", "DE", "DE"]);

  await click(optionIn(voice, "English"));
  expect(sdk.saves.slice(1)).toEqual([{ lastRoll: 12, language: "en" }]);
  expect(shown()).toEqual(["Sections", "Quick changes", "Party", "EN", "EN"]);
});

test("a click on the language in effect sends nothing", async () => {
  const page = await mountPage();
  await click(optionIn(page, "English"));
  expect([sdk.saves, checkedIn(page)]).toEqual([[], "EN"]);
});

test.each(["page", "voice"] as const)("an arrow key on the switch of the %s chooses the other language and keeps the focus on it once every text has changed", async (place) => {
  const surface = (await mountPageAndSheet())[place];
  optionIn(surface, "English")!.focus();
  await pressKey(optionIn(surface, "English"), "ArrowRight");
  expect([sdk.saves, checkedIn(surface), hasFocus(optionIn(surface, "Deutsch"))]).toEqual([[{ language: "de" }], "DE", true]);
});

test.each([
  ["page", "voice"],
  ["voice", "page"],
] as const)("a failed save shows the language in effect again, keeps the focus and says why below the switch used: %s, not %s", async (used, other) => {
  sdk.answerSave = () => Promise.reject(new Error("Insufficient permissions"));
  const surfaces = await mountPageAndSheet();
  optionIn(surfaces[used], "English")!.focus();
  await pressKey(optionIn(surfaces[used], "English"), "ArrowLeft");

  const below = switchIn(surfaces[used])?.nextElementSibling;
  expect([below?.getAttribute("role"), below?.textContent]).toEqual(["alert", "Not saved: Insufficient permissions"]);
  expect([sdk.saves.length, checkedIn(surfaces[used]), hasFocus(optionIn(surfaces[used], "Deutsch"))]).toEqual([1, "EN", true]);
  expect([checkedIn(surfaces[other]), alertIn(surfaces[other])]).toEqual(["EN", undefined]);
});

const FAILED = "Not saved: Insufficient permissions";

/** The page with the message of a failed save, and the voice sheet beside it; the next save succeeds. */
async function mountWithFailedSave() {
  const surfaces = await mountPageAndSheet();
  sdk.answerSave = () => Promise.reject(new Error("Insufficient permissions"));
  await click(optionIn(surfaces.page, "Deutsch"));
  sdk.answerSave = () => Promise.resolve();
  return { ...surfaces, before: alertIn(surfaces.page) };
}

test("the message of a failed save goes as soon as the next choice is made", async () => {
  const { page, before } = await mountWithFailedSave();
  sdk.answerSave = () => new Promise(() => {});
  await click(optionIn(page, "Deutsch"));
  expect([before, sdk.saves.length, alertIn(page)]).toEqual([FAILED, 2, undefined]);
});

test("the message of a failed save goes with a choice of the language in effect, which sends nothing", async () => {
  const { page, before } = await mountWithFailedSave();
  await click(optionIn(page, "English"));
  expect([before, sdk.saves.length, alertIn(page)]).toEqual([FAILED, 1, undefined]);
});

test("the message of a failed save goes once a save at the other switch succeeds", async () => {
  const { page, voice, before } = await mountWithFailedSave();
  await click(optionIn(voice, "Deutsch"));
  expect([before, checkedIn(page), alertIn(page)]).toEqual([FAILED, "DE", undefined]);
});

/** Keeps every save waiting until the test settles it, oldest first. */
function holdSaves() {
  const held: { resolve: () => void; reject: (error: Error) => void }[] = [];
  sdk.answerSave = () => new Promise<void>((resolve, reject) => held.push({ resolve, reject }));
  return held;
}

test.each([0, 1])("with three choices under way the last one stays shown when choice %p, counted from 0, fails", async (failing) => {
  const held = holdSaves();
  const page = await mountPage();
  await click(optionIn(page, "Deutsch"));
  await click(optionIn(page, "English"));
  await click(optionIn(page, "Deutsch"));
  await act(async () => held[failing]!.reject(new Error("Insufficient permissions")));
  expect([held.length, checkedIn(page), alertIn(page)]).toEqual([3, "DE", FAILED]);
});

test("a choice made while earlier ones are answered is still sent and holds in the end", async () => {
  const held = holdSaves();
  const page = await mountPage();
  await click(optionIn(page, "Deutsch"));
  await click(optionIn(page, "English"));
  await click(optionIn(page, "Deutsch"));
  await act(async () => held[0]!.resolve());
  await click(optionIn(page, "English"));
  await act(async () => held[1]!.resolve());
  await act(async () => held[2]!.resolve());
  await click(optionIn(page, "Deutsch"));
  await act(async () => held.slice(3).forEach((save) => save.resolve()));
  expect([held.length, checkedIn(page)]).toEqual([5, "DE"]);
});

test("the message of a failed save goes once a later choice made before it succeeds, even back to the language in effect", async () => {
  const held = holdSaves();
  const page = await mountPage();
  await click(optionIn(page, "Deutsch"));
  await click(optionIn(page, "English"));
  await act(async () => held[0]!.reject(new Error("Insufficient permissions")));
  const afterFailure = alertIn(page);
  await act(async () => held[1]!.resolve());
  expect([afterFailure, checkedIn(page), alertIn(page)]).toEqual([FAILED, "EN", undefined]);
});

test("while the user's data loads the switch is disabled, so no save can drop what is not loaded yet", async () => {
  setUserData({}, true);
  const page = await mountPage();
  const disabled = () => [optionIn(page, "Deutsch")?.disabled, optionIn(page, "English")?.disabled];
  const loading = disabled();
  act(() => setUserData({}));
  expect([loading, disabled()]).toEqual([
    [true, true],
    [false, false],
  ]);
});

/** The language the text-bearing element is read in, and what carries it. */
function langOf(element: Element | null | undefined) {
  const owner = element?.closest("[lang]");
  const drawnOutside = owner?.matches("[data-sheet], [data-popover], [data-dialog], [role=menu]") ?? false;
  return { lang: owner?.getAttribute("lang"), owner: drawnOutside ? "content" : owner?.tagName };
}

const languages: Language[] = ["en", "de"];

test.each(languages)("the Dragonbane page, its menu and its delete dialog are read in %s", async (language) => {
  setUserData({ language });
  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([asta]));
  await click(page.querySelector('[role="menuitem"]'));

  expect([
    langOf(page.querySelector("nav")),
    langOf(page.querySelector('[role="menuitem"]')),
    langOf(page.querySelector("[data-dialog] button")),
  ]).toEqual([
    { lang: language, owner: "DIV" },
    { lang: language, owner: "content" },
    { lang: language, owner: "content" },
  ]);
  expect(page.firstElementChild!.getAttribute("lang")).toBe(language);
});

test.each(languages)("the GM page and its character panel are read in %s", async (language) => {
  setUserData({ language });
  sdk.answers["char.listParty"] = async () => [asta];
  const gm = render(<GmPage />);
  await act(async () => {});
  await click(gm.querySelector("tbody button"));

  expect([langOf(gm.querySelector("h1")), langOf(gm.querySelector("[data-sheet] p"))]).toEqual([
    { lang: language, owner: "DIV" },
    { lang: language, owner: "content" },
  ]);
});

test.each(languages)("the voice sheet's button and its content are read in %s", async (language) => {
  setUserData({ language });
  const voice = render(<VoiceSheet />);
  await act(async () => sdk.resolveList([asta]));
  await click(voice.querySelector("button"));

  expect([langOf(voice.querySelector("button")), langOf(voice.querySelector("[data-sheet] section h2"))]).toEqual([
    { lang: language, owner: "BUTTON" },
    { lang: language, owner: "content" },
  ]);
});

test.each(languages)("the voice badges are read in %s", async (language) => {
  setUserData({ language });
  sdk.currentVoiceChannelId = 10;
  const state = { characterId: asta.id, name: "Asta", hp: asta.hp, wp: asta.wp, conditions: ["dazed" as const] };
  sdk.answers["char.voiceState"] = async () => [{ userId: 7, state }];
  const badges = render(
    <>
      <VoiceCardBadge channelId={10} userId={7} />
      <VoiceRowHp channelId={10} userId={7} />
    </>,
  );
  await act(async () => {});

  const [card, row] = Array.from(badges.children);
  expect([langOf(card?.firstElementChild), langOf(row)]).toEqual([
    { lang: language, owner: "SPAN" },
    { lang: language, owner: "SPAN" },
  ]);
});

test.each(languages)("the secret rolls' announcement, button and list are read in %s", async (language) => {
  setUserData({ language });
  const top = render(<SecretRolls />);
  act(() => sdk.push({ type: "secretRoll", userId: 8, name: "Brann", text: "d20 = 5", lang: "en" }));
  await click(top.querySelector("button"));

  expect([langOf(top.querySelector('[role="status"] span')), langOf(top.querySelector("button")), langOf(top.querySelector("[data-popover] p"))]).toEqual([
    { lang: language, owner: "SPAN" },
    { lang: language, owner: "BUTTON" },
    { lang: language, owner: "content" },
  ]);
});

const check: CheckResult = { value: 12, rolls: [3, 15], keptIndex: 0, outcome: "success" };
const order: InitiativeProps = { round: 2, current: 0, participants: [{ name: "Asta", card: 3, userId: 7 }] };

test.each(languages)("each chat card is read in %s", (language) => {
  setUserData({ language });
  const dice = render(<DiceRoll props={roll("2d6", () => 3)} messageId={1} channelId={1} />);
  const checkCard = render(<CheckRoll props={check} messageId={1} channelId={1} />);
  const initiative = render(<InitiativeTracker props={order} messageId={1} channelId={1} />);

  expect([langOf(dice.querySelector("span[title]")), langOf(checkCard.querySelector("strong")), langOf(initiative.querySelector("strong"))]).toEqual([
    { lang: language, owner: "DIV" },
    { lang: language, owner: "DIV" },
    { lang: language, owner: "DIV" },
  ]);
});

test("a new choice replaces the stored one and keeps the rest of the user's data", async () => {
  setUserData({ language: "de", lastRoll: 12 });
  const page = await mountPage();
  await click(optionIn(page, "English"));
  expect([sdk.saves, checkedIn(page)]).toEqual([[{ lastRoll: 12, language: "en" }], "EN"]);
});

test("while a choice is being saved the switch shows it and the texts wait for the answer", async () => {
  let answer = () => {};
  sdk.answerSave = () => new Promise<void>((resolve) => (answer = resolve));
  const page = await mountPage();
  const shown = () => [checkedIn(page), page.querySelector("nav")?.getAttribute("aria-label")];
  await click(optionIn(page, "Deutsch"));
  const during = shown();
  await act(async () => answer());
  expect([during, shown()]).toEqual([
    ["DE", "Sections"],
    ["DE", "Abschnitte"],
  ]);
});

test.each(["en", "de"] as const)("the Dragonbane page is read in %s while it loads, after a failed load and without a character", async (language) => {
  setUserData({ language });
  const loading = render(<DragonbanePage />);
  const loadingLang = loading.firstElementChild?.getAttribute("lang");
  act(() => roots.pop()!.unmount());
  const failed = render(<DragonbanePage />);
  await act(async () => sdk.rejectList(new Error("The server did not answer.")));
  const failedLang = failed.firstElementChild?.getAttribute("lang");
  act(() => roots.pop()!.unmount());
  const empty = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([]));

  expect([loadingLang, failedLang, empty.firstElementChild?.getAttribute("lang")]).toEqual([language, language, language]);
});

test.each(["en", "de"] as const)("the GM page's no-access notice is read in %s", async (language) => {
  setUserData({ language });
  sdk.answers["char.listParty"] = () => Promise.reject(new Error(PARTY_GM_ONLY));
  const gm = render(<GmPage />);
  await act(async () => {});

  expect(langOf(gm.querySelector("h1"))).toEqual({ lang: language, owner: "DIV" });
});

const statusTexts = (scope: ParentNode) => Array.from(scope.querySelectorAll('[role="status"]'), (status) => status.textContent).filter((text) => text !== "");

test("a notice on the Dragonbane page follows a change of language", async () => {
  sdk.answers["char.create"] = async () => sampleCharacter({ id: "7:00000000-0000-4000-8000-000000000009", name: "Ylva", active: false });
  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([asta]));
  await click(Array.from(page.querySelectorAll("button")).find((button) => button.textContent === "New character"));
  const name = labelled(page, "New character's name")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Ylva");
  act(() => name.dispatchEvent(new Event("input", { bubbles: true })));
  await click(Array.from(page.querySelectorAll("button")).find((button) => button.textContent === "Create character"));
  const before = statusTexts(page);

  act(() => setUserData({ language: "de" }));

  expect([before.includes("Ylva created."), statusTexts(page).includes("Ylva angelegt.")]).toEqual([true, true]);
});

test("the voice sheet's last roll result follows a change of language", async () => {
  sdk.answers.roll = async (): Promise<CheckResult> => ({ value: 14, rolls: [7], keptIndex: 0, outcome: "success" });
  const voice = render(<VoiceSheet />);
  await act(async () => sdk.resolveList([asta]));
  await click(voice.querySelector("button"));
  await click(Array.from(voice.querySelectorAll("[data-sheet] li button")).find((button) => button.getAttribute("aria-label")?.startsWith("Roll ")));
  const before = statusTexts(voice.querySelector("[data-sheet]")!);

  act(() => setUserData({ language: "de" }));

  expect([before, statusTexts(voice.querySelector("[data-sheet]")!)]).toEqual([["Rolled Sneaking (14): 7 · Success"], ["Sneaking (14) gewürfelt: 7 · Erfolg"]]);
});

/** What the page asked the server to adopt as the user's language, oldest first. */
const adopted = () => sdk.payloads.filter((_, index) => sdk.calls[index] === "language.adopt");

test("once the user's data has loaded without a choice, the page asks the server once to store the browser's language, never saving its own copy", async () => {
  browserLanguages(["de-DE", "en"]);
  setUserData({}, true);
  render(
    <>
      <TurnNotifier />
      <TurnNotifier />
      <TurnNotifier />
    </>,
  );
  expect(adopted()).toEqual([]);

  await act(async () => setUserData({}));

  expect([adopted(), sdk.saves]).toEqual([[{ language: "de" }], []]);
});

test("the development build's double effects still send one first write", async () => {
  render(
    <StrictMode>
      <TurnNotifier />
    </StrictMode>,
  );
  await act(async () => {});

  expect(adopted()).toEqual([{ language: "en" }]);
});

test.each(["en", "de"])("a stored choice %s sends no first write", async (stored) => {
  browserLanguages(stored === "de" ? ["en-US"] : ["de-DE"]);
  setUserData({ language: stored });
  render(<TurnNotifier />);
  await act(async () => {});

  expect(adopted()).toEqual([]);
});

test("a stored value that is no language counts as no choice, so the browser's language is sent", async () => {
  browserLanguages(["de-DE"]);
  setUserData({ language: "fr" });
  render(<TurnNotifier />);
  await act(async () => {});

  expect(adopted()).toEqual([{ language: "de" }]);
});

test("after a failed first write the page sends none again, also from components mounted later, and only warns", async () => {
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    sdk.answers["language.adopt"] = () => Promise.reject(new Error("The server did not answer."));
    render(<TurnNotifier />);
    await act(async () => {});
    render(<TurnNotifier />);
    await act(async () => {});

    expect([adopted().length, warn.mock.calls.map((call) => String(call[0]))]).toEqual([1, ["Could not store the language en: The server did not answer."]]);
  } finally {
    warn.mockRestore();
  }
});
