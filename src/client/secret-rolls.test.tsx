import "./test-dom";
import { PluginSlot } from "@sharkord/plugin-sdk";
import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { installSdkMock, installUiMock, sdk } from "./sdk-mock";

installSdkMock();
installUiMock();

const { createRoot } = await import("react-dom/client");
const { SecretRolls } = await import("./secret-rolls");
const { components } = await import("./index");

let root: Root;
let container: HTMLElement;
// bun test runs in UTC unless TZ is set; deleting TZ instead would switch to the machine's zone.
const zone = process.env.TZ ?? "Etc/UTC";

beforeEach(() => {
  setSystemTime(new Date(2026, 11, 17, 9, 5));
  sdk.notifications = [];
  container = document.createElement("div");
  root = createRoot(container);
  act(() => root.render(<SecretRolls />));
});

afterEach(() => {
  act(() => root.unmount());
  setSystemTime();
  process.env.TZ = zone;
});

const button = () => container.querySelector("button");
const status = () => container.querySelector('[role="status"]')?.textContent;
const entries = () => Array.from(container.querySelectorAll("li"), (item) => item.textContent);
const secretRoll = (name: string, text: string) => act(() => sdk.push({ type: "secretRoll", userId: 8, name, text, lang: "en" }));
const toggle = () => act(() => button()!.click());

test("it sits in the top bar beside the turn notifier", () => {
  expect(components[PluginSlot.TOPBAR_RIGHT]?.map((component) => component.name)).toEqual(["TurnNotifier", "SecretRolls"]);
});

test("before a secret roll it shows no button and no text, and other pushes change that not", () => {
  act(() => sdk.push({ type: "yourTurn", channelId: 3, name: "Asta" }));

  expect(button() === null).toBe(true);
  expect(container.textContent).toBe("");
  expect(status()).toBe("");
});

test("each secret roll counts on the button, which opens a panel named Secret rolls with the rolls newest first as text and clears the count", () => {
  secretRoll("Bob", "d20 = 5");
  setSystemTime(new Date(2026, 11, 17, 21, 40));
  secretRoll("<b>Eve</b>", "Check against 12: 3. Success.");

  expect([button()?.textContent, button()?.getAttribute("aria-label")]).toEqual(["Secret rolls 2", "Secret rolls, 2 new"]);
  expect(entries()).toEqual([]);

  toggle();

  expect(container.querySelector("[data-popover]")?.getAttribute("aria-label")).toBe("Secret rolls");
  expect(entries()).toEqual(["21:40 <b>Eve</b>: Check against 12: 3. Success.", "09:05 Bob: d20 = 5"]);
  expect(container.querySelector("li b") === null).toBe(true);
  expect([button()?.textContent, button()?.getAttribute("aria-label")]).toEqual(["Secret rolls", "Secret rolls"]);
});

test("each roll's text carries the language the server wrote it in, not the language the list is read in", () => {
  act(() => sdk.push({ type: "secretRoll", userId: 8, name: "Bob", text: "Probe gegen 12: 3. Erfolg.", lang: "de" }));
  secretRoll("Eve", "d20 = 5");
  toggle();

  const texts = Array.from(container.querySelectorAll("li span[lang]"), (span) => [span.getAttribute("lang"), span.textContent]);
  expect(texts).toEqual([
    ["en", "d20 = 5"],
    ["de", "Probe gegen 12: 3. Erfolg."],
  ]);
  expect(container.querySelector("[data-popover]")?.getAttribute("lang")).toBe("en");
});

test("a roll that arrives while the list is open is seen, one after closing counts again", () => {
  secretRoll("Bob", "d20 = 5");
  toggle();
  secretRoll("Bob", "d20 = 6");

  expect(button()?.textContent).toBe("Secret rolls");
  expect(entries()[0]).toBe("09:05 Bob: d20 = 6");

  toggle();
  secretRoll("Bob", "d20 = 7");

  expect([button()?.textContent, entries().length]).toEqual(["Secret rolls 1", 0]);
});

test("the list keeps the newest 20 rolls and the count stops at 20", () => {
  for (let roll = 1; roll <= 25; roll += 1) secretRoll("Bob", `d20 = ${roll}`);

  expect(button()?.textContent).toBe("Secret rolls 20");
  toggle();

  const shown = entries();
  expect([shown.length, shown[0], shown.at(-1)]).toEqual([20, "09:05 Bob: d20 = 25", "09:05 Bob: d20 = 6"]);
});

test("the list shows the local time of arrival, not UTC", () => {
  process.env.TZ = "Asia/Kolkata";
  setSystemTime(new Date(Date.UTC(2026, 11, 17, 3, 35)));
  expect(new Date().getTimezoneOffset()).toBe(-330);

  secretRoll("Bob", "d20 = 5");
  toggle();

  expect(entries()).toEqual(["09:05 Bob: d20 = 5"]);
});

test("each secret roll asks for one notification that names the roller but not the result", () => {
  secretRoll("Bob", "d20 = 5");

  expect(sdk.notifications).toEqual([{ title: "Secret roll", body: "Bob rolled in secret" }]);
});

test("the status line announces each secret roll by the roller's name", () => {
  secretRoll("Bob", "d20 = 5");
  expect(status()).toBe("Secret roll from Bob");

  secretRoll("Eve", "d20 = 6");
  expect(status()).toBe("Secret roll from Eve");
});

test("a second roll from the same name puts a new node into the status line, so it is announced again", () => {
  secretRoll("Bob", "d20 = 5");
  const first = container.querySelector('[role="status"] span');
  secretRoll("Bob", "d20 = 6");

  expect(first !== null).toBe(true);
  expect(container.querySelector('[role="status"] span') === first).toBe(false);
  expect(status()).toBe("Secret roll from Bob");
});
