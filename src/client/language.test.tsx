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
function choose(select: HTMLSelectElement, value: string) {
  select.value = value;
  return act(async () => select.dispatchEvent(new Event("change", { bubbles: true })));
}
/** The control the label with exactly this text names. */
function labelled(scope: ParentNode, text: string) {
  const label = Array.from(scope.querySelectorAll("label")).find((candidate) => candidate.textContent === text);
  return label ? (document.getElementById(label.htmlFor) as HTMLSelectElement) : undefined;
}
const optionsOf = (select: HTMLSelectElement | undefined) =>
  Array.from(select?.options ?? []).map((option) => [option.value, option.textContent, option.getAttribute("lang")]);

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

// The choice sits on the Dragonbane page only until the sheet redesign gives it its place.
const pageStates: [string, () => Promise<void>][] = [
  ["loading", async () => {}],
  ["failed", () => act(async () => sdk.rejectList(new Error("The server did not answer.")))],
  ["without a character", () => act(async () => sdk.resolveList([]))],
  ["with characters", () => act(async () => sdk.resolveList([asta]))],
];

test.each(pageStates)("the language choice tops the Dragonbane page while %s, provisional until the sheet redesign", async (_, settle) => {
  const page = render(<DragonbanePage />);
  await settle();
  const first = page.firstElementChild!.firstElementChild!;
  const choice = labelled(first, "Language");
  expect({ found: choice !== undefined, value: choice?.value, options: optionsOf(choice) }).toEqual({
    found: true,
    value: "en",
    options: [
      ["en", "English", "en"],
      ["de", "Deutsch", "de"],
    ],
  });
});

test("one choice sends one save that keeps the rest of the user's data, and the page, the voice sheet and the GM page switch at once, provisional until the sheet redesign", async () => {
  setUserData({ lastRoll: 12 });
  sdk.answers["char.listParty"] = async () => [asta];
  const page = render(<DragonbanePage />);
  const voice = render(<VoiceSheet />);
  const gm = render(<GmPage />);
  await act(async () => sdk.resolveList([asta]));
  await click(voice.querySelector("button"));
  // the page's first label, the voice sheet's first section and the GM page's heading
  const shown = () => [
    page.querySelector("label")?.textContent,
    voice.querySelector("[data-sheet] section h2")?.textContent,
    gm.querySelector("h1")?.textContent,
  ];
  expect(shown()).toEqual(["Language", "Quick changes", "Party"]);

  await choose(labelled(page, "Language")!, "de");

  expect(sdk.saves).toEqual([{ lastRoll: 12, language: "de" }]);
  expect(shown()).toEqual(["Sprache", "Schnelle Änderungen", "Gruppe"]);
  expect(labelled(page, "Sprache")?.value).toBe("de");
});

test("a failed save shows the language in effect again and says why, provisional until the sheet redesign", async () => {
  sdk.answerSave = () => Promise.reject(new Error("Insufficient permissions"));
  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([asta]));

  await choose(labelled(page, "Language")!, "de");

  const choice = labelled(page, "Language");
  expect([sdk.saves.length, choice?.value, page.querySelector('[role="alert"]')?.textContent]).toEqual([1, "en", "Not saved: Insufficient permissions"]);
});

test("while the user's data loads the choice is disabled, so no save can drop what is not loaded yet", async () => {
  setUserData({}, true);
  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([asta]));
  expect(labelled(page, "Language")?.disabled).toBe(true);

  act(() => setUserData({}));
  expect(labelled(page, "Language")?.disabled).toBe(false);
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

test("a new choice replaces the stored one and keeps the rest of the user's data, provisional until the sheet redesign", async () => {
  setUserData({ language: "de", lastRoll: 12 });
  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([asta]));

  await choose(labelled(page, "Sprache")!, "en");

  expect(sdk.saves).toEqual([{ lastRoll: 12, language: "en" }]);
  expect(labelled(page, "Language")?.value).toBe("en");
});

test("while a choice is being saved the select shows it, provisional until the sheet redesign", async () => {
  let answer = () => {};
  sdk.answerSave = () => new Promise<void>((resolve) => (answer = resolve));
  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([asta]));

  await choose(labelled(page, "Language")!, "de");
  const during = labelled(page, "Language")?.value;
  await act(async () => answer());

  expect([during, labelled(page, "Sprache")?.value]).toEqual(["de", "de"]);
});

test("a choice after a failed save clears the error, provisional until the sheet redesign", async () => {
  sdk.answerSave = () => Promise.reject(new Error("Insufficient permissions"));
  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([asta]));
  await choose(labelled(page, "Language")!, "de");
  const failed = page.querySelector('[role="alert"]')?.textContent;

  sdk.answerSave = () => Promise.resolve();
  await choose(labelled(page, "Language")!, "de");

  expect([failed, sdk.saves.length, labelled(page, "Sprache")?.value, page.querySelector('[role="alert"]') === null]).toEqual([
    "Not saved: Insufficient permissions",
    2,
    "de",
    true,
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

const statusTexts = (scope: ParentNode) => Array.from(scope.querySelectorAll('[role="status"]'), (status) => status.textContent);

test("a notice on the Dragonbane page follows a change of language", async () => {
  sdk.answers["char.create"] = async () => sampleCharacter({ id: "7:00000000-0000-4000-8000-000000000009", name: "Ylva", active: false });
  const page = render(<DragonbanePage />);
  await act(async () => sdk.resolveList([asta]));
  await click(Array.from(page.querySelectorAll("button")).find((button) => button.textContent === "New character"));
  const name = labelled(page, "New character's name") as unknown as HTMLInputElement;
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
