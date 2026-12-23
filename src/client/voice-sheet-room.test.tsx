import "./test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import type { Root } from "react-dom/client";
import { sampleCharacter } from "./sample-character";
import { installSdkMock, installUiMock, sdk } from "./sdk-mock";

installSdkMock();
installUiMock();

const { createRoot } = await import("react-dom/client");
const { VoiceSheet } = await import("./voice-sheet");

// As Sharkord v0.0.35 draws it; the slot sits in the channel list. A closed panel stays, 0 px wide.
const HOST = `
<div id="root"><div data-testid="server-view"><div class="row">
  <div data-testid="left-sidebar" data-open="true" style="width: 288px"><div class="slot"></div></div>
  <main><div contenteditable="true" tabindex="0">half a sentence</div></main>
  <div class="voice-chat" data-testid="side-panel" data-open="false" style="width: 0px"><div class="cursor-col-resize"></div></div>
  <div class="thread" data-testid="side-panel" data-open="false" style="width: 0px"><div class="cursor-col-resize"></div></div>
  <div class="members" data-open="true" style="width: 240px"></div>
</div></div></div>
<div id="portal"></div>`;

const { innerWidth } = window;
let root: Root | undefined;

beforeEach(() => {
  localStorage.clear();
  sdk.ownUserId = 7;
  sdk.hotkeys = {};
  sdk.answers = { "char.listMine": async () => [sampleCharacter({ active: true })] };
  document.body.innerHTML = HOST;
});

afterEach(() => {
  leaveVoice();
  window.innerWidth = innerWidth;
  document.body.innerHTML = "";
});

function leaveVoice() {
  act(() => root?.unmount());
  root = undefined;
}
const at = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const toggle = () => act(async () => at('button[aria-label="Character sheet"]').click());
const hotkey = () => act(async () => sdk.hotkeys["toggle-character-sheet"]!.handler("down"));
const styleOf = (selector: string) => getComputedStyle(at(selector));
/** px kept free on the right of the channels and of the settings */
const room = () => [".row", "#portal"].map((selector) => parseFloat(styleOf(selector).paddingRight) || 0);
const layout = () =>
  [".row", '[data-testid="left-sidebar"]', "main", ".voice-chat", ".thread", ".members", "#portal"].map((selector) => {
    const { display, paddingRight, gridArea, gridTemplate, width } = styleOf(selector);
    return [selector, display, paddingRight, gridArea, gridTemplate, width].join();
  });

async function joinVoice(windowWidth: number) {
  window.innerWidth = windowWidth;
  root = createRoot(at(".slot"));
  await act(async () => root!.render(<VoiceSheet />));
}

test.each([
  [1920, 480],
  [1280, 480],
  [1024, 480],
  [1023, 0],
  [375, 0],
])("in a %p px window the open sheet has %p px kept free beside the channels and the settings", async (windowWidth, px) => {
  await joinVoice(windowWidth);
  expect(room()).toEqual([0, 0]);
  await toggle();
  expect(room()).toEqual([px, px]);
});

test.each([
  [1536, false],
  [1535, true],
  [1024, true],
  [1023, false],
])("in a %p px window the member list goes while the sheet is open: %p", async (windowWidth, gone) => {
  await joinVoice(windowWidth);
  await toggle();
  expect(styleOf(".members").display === "none").toBe(gone);
});

test.each([
  ["the button", toggle],
  ["the hotkey", hotkey],
  ["leaving voice", async () => leaveVoice()],
])("the layout is as before once the sheet goes away by %s", async (_way, close) => {
  at(".voice-chat").dataset.open = "true";
  await joinVoice(1280);
  const before = layout();
  await toggle();
  expect(layout()).not.toEqual(before);
  await close();
  expect([layout(), document.querySelectorAll("style").length]).toEqual([before, 0]);
});

const PANELS = [".voice-chat", ".thread"];
function openPanels(...open: string[]) {
  for (const panel of open) Object.assign(at(panel).dataset, { open: "true" });
}
const isStacked = () => styleOf(".row").display === "grid";
const rowCount = () => Number(styleOf(".row").gridTemplate.match(/repeat\((\d)/)?.[1]);
const isDrawn = (selector: string) => styleOf(selector).display !== "none";

test.each([
  [1024, [".thread"], 2],
  [1536, [".thread"], 2],
  [1919, [".voice-chat"], 2],
  [1024, PANELS, 3],
  [1920, PANELS, 3],
  [2303, PANELS, 3],
])("in a %p px window %p goes below the channel, in %p rows of one height", async (windowWidth, open, rows) => {
  openPanels(...open);
  await joinVoice(windowWidth);
  await toggle();
  expect([isStacked(), rowCount(), styleOf("main").gridColumn]).toEqual([true, rows, "2"]);
  expect(PANELS.filter(isDrawn)).toEqual(open);
  expect(open.map((panel) => [styleOf(panel).gridColumn, styleOf(panel).width])).toEqual(open.map(() => ["2", "auto"]));
  expect(['[data-testid="left-sidebar"]', ".members"].map((bar) => styleOf(bar).gridArea)).toEqual(["1 / 1 / -1 / 2", "1 / 3 / -1 / 4"]);
});

test.each([
  ["no open panel", 1280, []],
  ["one open panel", 1920, [".thread"]],
  ["both panels open", 2304, PANELS],
])("with %s in a %p px window everything stays side by side", async (_what, windowWidth, open) => {
  openPanels(...open);
  await joinVoice(windowWidth);
  await toggle();
  expect([isStacked(), room()[0], isDrawn(".members") === windowWidth >= 1536]).toEqual([false, 480, true]);
});

test.each([
  [1280, [".thread"], false],
  [1920, [".thread"], true],
  [1920, PANELS, false],
  [2304, PANELS, true],
])("in a %p px window with %p open the panel's edge can be dragged: %p", async (windowWidth, open, draggable) => {
  openPanels(...open);
  await joinVoice(windowWidth);
  expect(isDrawn(".thread > .cursor-col-resize")).toBe(true);
  await toggle();
  expect(isDrawn(".thread > .cursor-col-resize")).toBe(draggable);
});

test.each([
  ["no panel for a thread or the voice chat", () => [".voice-chat", ".thread"].forEach((panel) => at(panel).remove())],
  ["nothing beside the channel", () => at(".row").replaceChildren(at('[data-testid="left-sidebar"]'), at("main"))],
  ["a member list it cannot tell from a panel", () => void (at(".members").dataset.testid = "member-list")],
  ["a thread it cannot tell from the member list", () => void delete at(".thread").dataset.testid],
  ["one more bar before the member list", () => at(".members").insertAdjacentHTML("beforebegin", '<div data-open="true"></div>')],
  ["one more bar after the member list", () => at(".members").insertAdjacentHTML("afterend", '<div data-open="true"></div>')],
  ["one more bar with a name of its own", () => at(".members").insertAdjacentHTML("beforebegin", '<div data-open="true" data-testid="new-bar"></div>')],
  ["another channel list", () => void delete at('[data-testid="left-sidebar"]').dataset.testid],
  ["no channel element", () => at("main").replaceWith(document.createElement("section"))],
])("a host with %s keeps its layout under the open sheet", async (_what, rebuild) => {
  openPanels(".thread");
  rebuild();
  await joinVoice(1280);
  await toggle();
  const hidden = Array.from(document.querySelectorAll<HTMLElement>(".row > *")).filter((part) => getComputedStyle(part).display === "none");
  expect([room()[0], isStacked(), hidden.length]).toEqual([0, false, 0]);
});

test("the hotkey leaves the focus and the text in the chat field, on opening and on closing", async () => {
  await joinVoice(1280);
  const chat = at("main [contenteditable]");
  chat.focus();
  let blurs = 0;
  chat.addEventListener("blur", () => blurs++);
  await hotkey();
  expect([document.querySelector("[data-sheet]") !== null, document.activeElement === chat]).toEqual([true, true]);
  await hotkey();
  expect([document.querySelector("[data-sheet]") !== null, document.activeElement === chat, blurs, chat.textContent]).toEqual([false, true, 0, "half a sentence"]);
});

test.each([
  ["a checkbox", '<input type="checkbox">'],
  ["a radio button", '<input type="radio">'],
  ["a slider", '<input type="range">'],
  ["a button-like input", '<input type="submit">'],
  ["a button", "<button></button>"],
])("the hotkey moves the focus from %s into the sheet, as nobody types there", async (_what, html) => {
  await joinVoice(1280);
  at("main").innerHTML = html;
  at("main > *").focus();
  expect(document.activeElement === at("main > *")).toBe(true);
  await hotkey();
  expect(document.activeElement === at("[data-sheet]")).toBe(true);
});

test.each(["<input>", '<input type="number">', "<textarea></textarea>"])("the hotkey leaves the focus in %s", async (html) => {
  await joinVoice(1280);
  at("main").innerHTML = html;
  at("main > *").focus();
  await hotkey();
  expect([document.querySelector("[data-sheet]") !== null, document.activeElement === at("main > *")]).toEqual([true, true]);
});

test("the pinned host still draws what the rules look for", () => {
  const client = join(import.meta.dir, "../../.repos/sharkord/apps/client");
  if (!existsSync(client)) throw new Error(`HOST_SOURCES_MISSING: ${client} does not exist; run \`bun run setup\` to check out the pinned host sources`);
  const source = (path: string) => readFileSync(join(client, path), "utf8");
  const view = source("src/screens/server-view/index.tsx");
  // The row's direct children: a new bar or an element around some of them changes this list.
  const row = view.match(/^ {8}<div className="relative flex min-h-0 flex-1 overflow-hidden">\n([^]*?)^ {8}<\/div>/m)?.[1] ?? "";
  expect(Array.from(row.matchAll(/^ {10}[<{]([\w.]+)/gm), ([, part]) => part)).toEqual([
    "PreventBrowser",
    "isMobileMenuOpen",
    "isMobileUsersOpen",
    "LeftSidebar",
    "MainContentContext.Provider",
    "VoiceChatSidebar",
    "ThreadSidebar",
    "RightSidebar",
    "Protect",
  ]);
  expect(source("src/components/content-header/main-content-layout.tsx")).toContain("<main ");
  expect(source("src/components/resizable-sidebar/index.tsx")).toContain("data-open={isOpen}");
  expect(source("src/components/resizable-sidebar/index.tsx")).toContain("cursor-col-resize");
  for (const panel of ["voice-chat-sidebar", "thread-sidebar"]) expect(source(`src/components/${panel}/index.tsx`)).toContain("data-testid={TestId.SIDE_PANEL}");
  expect(source("src/components/left-sidebar/index.tsx")).toContain("data-testid={TestId.LEFT_SIDEBAR}");
  // The rules tell the member list from the panels by its missing test id.
  expect(source("src/components/right-sidebar/index.tsx").match(/<ResizableSidebar[^>]*>/)![0]).not.toContain("data-testid");
  expect(source("../../packages/shared/src/test-ids.ts")).toMatch(/LEFT_SIDEBAR = 'left-sidebar'[^]*SIDE_PANEL = 'side-panel'/);
  expect(source("index.html")).toContain('<div id="portal"></div>');
});
