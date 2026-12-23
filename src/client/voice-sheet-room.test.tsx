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
  <div class="voice-chat" data-testid="side-panel" data-open="false" style="width: 0px"></div>
  <div class="thread" data-testid="side-panel" data-open="false" style="width: 0px"></div>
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

test.each([".voice-chat", ".thread"])("where the window is tight an open %s goes below the channel instead of squeezing it", async (panel) => {
  Object.assign(at(panel).dataset, { open: "true" });
  at(panel).style.width = "384px";
  const closed = panel === ".thread" ? ".voice-chat" : ".thread";
  await joinVoice(1280);
  await toggle();
  expect([styleOf(".row").display, styleOf("main").gridArea, styleOf(panel).gridArea, styleOf(panel).width, styleOf(closed).display]).toEqual([
    "grid",
    "1 / 2",
    "2 / 2",
    "auto",
    "none",
  ]);
  expect(styleOf('[data-testid="left-sidebar"]').gridArea).toBe("1 / 1 / 3 / 2");
});

test.each([
  ["with a closed panel", 1280, "false"],
  ["in a wide window", 1536, "true"],
])("the channel and its panels stay side by side %s", async (_when, windowWidth, open) => {
  at(".thread").dataset.open = open;
  await joinVoice(windowWidth);
  const { display } = styleOf(".row");
  await toggle();
  expect(styleOf(".row").display).toBe(display);
});

test.each([
  ["no panel for a thread or the voice chat", () => [".voice-chat", ".thread"].forEach((panel) => at(panel).remove())],
  ["nothing beside the channel", () => at(".row").replaceChildren(at('[data-testid="left-sidebar"]'), at("main"))],
  ["a member list it cannot tell from a panel", () => void (at(".members").dataset.testid = "member-list")],
  ["another channel list", () => void delete at('[data-testid="left-sidebar"]').dataset.testid],
  ["no channel element", () => at("main").replaceWith(document.createElement("section"))],
])("a host with %s keeps its layout under the open sheet", async (_what, rebuild) => {
  rebuild();
  await joinVoice(1280);
  await toggle();
  expect([room()[0], styleOf(".row").display === "grid"]).toEqual([0, false]);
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

test("the pinned host still draws what the rules look for", () => {
  const client = join(import.meta.dir, "../../.repos/sharkord/apps/client");
  if (!existsSync(client)) throw new Error(`HOST_SOURCES_MISSING: ${client} does not exist; run \`bun run setup\` to check out the pinned host sources`);
  const source = (path: string) => readFileSync(join(client, path), "utf8");
  const view = source("src/screens/server-view/index.tsx");
  const order = ["<LeftSidebar", "<MainContentLayout>", "<VoiceChatSidebar", "<ThreadSidebar", "<RightSidebar"].map((part) => view.indexOf(part));
  expect([Math.min(...order) > 0, order]).toEqual([true, order.toSorted((a, b) => a - b)]);
  expect(source("src/components/content-header/main-content-layout.tsx")).toContain("<main ");
  expect(source("src/components/resizable-sidebar/index.tsx")).toContain("data-open={isOpen}");
  for (const panel of ["voice-chat-sidebar", "thread-sidebar"]) expect(source(`src/components/${panel}/index.tsx`)).toContain("data-testid={TestId.SIDE_PANEL}");
  expect(source("src/components/left-sidebar/index.tsx")).toContain("data-testid={TestId.LEFT_SIDEBAR}");
  // The rules tell the member list from the panels by its missing test id.
  expect(source("src/components/right-sidebar/index.tsx").match(/<ResizableSidebar[^>]*>/)![0]).not.toContain("data-testid");
  expect(source("../../packages/shared/src/test-ids.ts")).toMatch(/LEFT_SIDEBAR = 'left-sidebar'[^]*SIDE_PANEL = 'side-panel'/);
  expect(source("index.html")).toContain('<div id="portal"></div>');
});
