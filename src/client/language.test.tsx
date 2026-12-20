import "./test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { CharacterView, InitiativeProps } from "../contract";
import type { CheckResult } from "../dice/check";
import { roll } from "../dice/dice";
import type { Language } from "../texts";
import { sampleCharacter } from "./sample-character";
import { installSdkMock, installUiMock, resetUserData, sdk, setUserData } from "./sdk-mock";

// The surfaces run on the real stores with a stand-in SDK and plain-element ui components.
installSdkMock();
installUiMock();

const { createRoot } = await import("react-dom/client");
const { useLanguage } = await import("./language");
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
  sdk.calls = [];
  sdk.payloads = [];
  sdk.answers = {};
  sdk.users = [{ id: 7, name: "Mira" }];
  sdk.currentVoiceChannelId = undefined;
  sdk.selectedChannelId = 1;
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
  act(() => sdk.push({ type: "secretRoll", userId: 8, name: "Brann", text: "d20 = 5" }));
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
