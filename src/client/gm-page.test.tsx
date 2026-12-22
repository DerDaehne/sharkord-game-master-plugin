import "./test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, StrictMode } from "react";
import type { Root } from "react-dom/client";
import { PARTY_GM_ONLY, type CharacterView } from "../contract";
import { sampleCharacter } from "./sample-character";
import { saveBarInsetIn, stageSaveBar } from "./save-bar-stage";
import { installSdkMock, installUiMock, sdk, ui } from "./sdk-mock";
import { stageWidth } from "./width-stage";

// The page runs on the real party store with a stand-in SDK and plain-element ui components.
installSdkMock();
installUiMock();

const { createRoot } = await import("react-dom/client");
const { GmPage } = await import("./gm-page");
const { VoiceSheet } = await import("./voice-sheet");

const asta = sampleCharacter({ active: true });
const brann = sampleCharacter({
  id: "8:00000000-0000-4000-8000-000000000002",
  ownerUserId: 8,
  name: "Brann",
  active: true,
  conditions: { exhausted: false, sickly: false, dazed: false, angry: false, scared: false, disheartened: false },
  damageBonus: { STR: "none", AGL: "none" },
});

let root: Root | undefined;
let container: HTMLElement;
// settle the most recent char.listParty request
let answerParty: (list: CharacterView[]) => void;
let failParty: (error: Error) => void;

beforeEach(() => {
  sdk.calls = [];
  sdk.payloads = [];
  sdk.users = [{ id: 7, name: "Mira" }];
  sdk.currentVoiceChannelId = undefined;
  sdk.answers = {
    "char.listParty": () =>
      new Promise((resolve, reject) => {
        answerParty = resolve;
        failParty = reject;
      }),
  };
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(async () => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  // the store closes a tick after the last unmount
  await Bun.sleep(1);
});

function open() {
  root = createRoot(container);
  act(() => root!.render(<GmPage />));
}
async function mount(party: CharacterView[]) {
  open();
  await act(async () => answerParty(party));
}

const partyRequests = () => sdk.payloads.filter((_, index) => sdk.calls[index] === "char.listParty");
const rejectParty = (message: string) => (sdk.answers["char.listParty"] = () => Promise.reject(new Error(message)));
const rowOf = (name: string) =>
  Array.from(container.querySelectorAll("tbody tr")).find((row) => row.querySelector("th")?.textContent?.startsWith(name));
const cells = (name: string) => Array.from(rowOf(name)?.querySelectorAll("td") ?? []).map((cell) => cell.textContent);
const button = (text: string) => Array.from(container.querySelectorAll("button")).find((candidate) => candidate.textContent === text)!;
const field = (text: string) => {
  const label = Array.from(container.querySelectorAll("label")).find((candidate) => candidate.textContent === text);
  return document.getElementById(label!.htmlFor) as HTMLInputElement;
};
const voiceFilter = () =>
  Array.from(container.querySelectorAll("label"))
    .find((label) => label.textContent === "Only my voice channel")!
    .querySelector("input")!;
const click = (target: HTMLElement) => act(async () => target.click());
const sheetText = () => container.querySelector("[data-sheet]")?.textContent ?? "";
const editSheet = () => click(button("Edit sheet"));
const meterNow = (label: string) => container.querySelector(`[data-sheet] [role="meter"][aria-label="${label}"]`)?.getAttribute("aria-valuenow");
const panelFieldCount = () => container.querySelectorAll("[data-sheet] input, [data-sheet] select, [data-sheet] textarea").length;
const wait = (ms: number) => act(async () => Bun.sleep(ms));

// Brann's sheet is open over the voice party, and his owner just picked no active character.
async function openBrannInVoicePartyThenDropHim() {
  await mount([asta, brann]);
  await click(voiceFilter());
  await act(async () => answerParty([asta, brann]));
  await click(button("Brann"));
  act(() => sdk.push({ type: "activeCharacter", userId: 8, characterId: null }));
  await wait(1100);
}

function typeInto(input: HTMLInputElement, value: string) {
  // React tracks the value it set; the prototype's setter bypasses that, as typing does.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  act(() => input.dispatchEvent(new Event("input", { bubbles: true })));
}

test("opening the page asks for the whole party once, also when the host mounts it twice", async () => {
  root = createRoot(container);
  act(() =>
    root!.render(
      <StrictMode>
        <GmPage />
      </StrictMode>,
    ),
  );
  await act(async () => answerParty([asta]));
  expect(partyRequests()).toEqual([{ voiceOnly: false }]);
  expect(rowOf("Asta")).toBeDefined();
});

test("each row shows player, pools, conditions in words, movement and damage bonus", async () => {
  await mount([asta, brann]);
  expect(cells("Asta")).toEqual(["Mira", "9 / 14", "11 / 11", "Dazed", "10", "AGL d4"]);
  expect(cells("Brann")).toEqual(["Unknown user (#8)", "9 / 14", "11 / 11", "None", "10", "None"]);
});

test("at 0 HP the HP cell and the open panel tell the death rolls, follow a push without a reload, and lose the line with HP above 0", async () => {
  const dying = (failures: number) => ({ ...brann, hp: { current: 0, max: 14 }, deathRolls: { successes: 0, failures } });
  const inPanel = () => container.querySelector('[data-sheet] [role="meter"]')?.nextElementSibling?.textContent;
  await mount([asta, dying(1)]);
  await click(button("Brann"));
  const line = rowOf("Brann")!.querySelectorAll("td")[1]!.querySelector("p")!;
  // the cell itself keeps its numbers on one line
  expect([line.parentElement!.style.whiteSpace, line.style.whiteSpace]).toEqual(["nowrap", "normal"]);
  // the line asks for no width of its own, so it cannot push the table out of the page
  expect([line.style.width, line.style.minWidth]).toEqual(["0px", "100%"]);
  const seen = [[cells("Asta")[1], cells("Brann")[1], inPanel()]];
  act(() => sdk.push({ type: "character", character: dying(2), active: true }));
  seen.push([cells("Asta")[1], cells("Brann")[1], inPanel()]);
  act(() => sdk.push({ type: "character", character: { ...brann, hp: { current: 3, max: 14 } }, active: true }));
  seen.push([cells("Asta")[1], cells("Brann")[1], inPanel()]);

  expect(seen).toEqual([
    ["9 / 14", "0 / 14Death rolls: 0/3 successes, 1/3 failures", "Death rolls: 0/3 successes, 1/3 failures"],
    ["9 / 14", "0 / 14Death rolls: 0/3 successes, 2/3 failures", "Death rolls: 0/3 successes, 2/3 failures"],
    ["9 / 14", "3 / 14", undefined],
  ]);
  expect(partyRequests()).toHaveLength(1);
});

test("an active character's name carries an Active badge, another one's none", async () => {
  await mount([asta, { ...brann, active: false }]);
  const badge = (name: string) => rowOf(name)?.querySelector("th [data-badge]")?.textContent;
  expect(badge("Asta")).toBe("Active");
  expect(badge("Brann")).toBeUndefined();
});

test("a player's change shows in the row without another request", async () => {
  await mount([asta, brann]);
  act(() => sdk.push({ type: "character", character: { ...brann, hp: { current: 2, max: 14 } }, active: true }));
  expect(cells("Brann")[1]).toBe("2 / 14");
  expect(partyRequests()).toHaveLength(1);
});

test("a push that arrives while the party loads wins over the loaded entry", async () => {
  open();
  act(() => sdk.push({ type: "character", character: { ...brann, hp: { current: 2, max: 14 } }, active: true }));
  await act(async () => answerParty([asta, brann]));
  expect(cells("Brann")[1]).toBe("2 / 14");
});

test("a character deleted elsewhere leaves the table, and its open sheet says so", async () => {
  await mount([asta, brann]);
  await click(button("Brann"));
  act(() => sdk.push({ type: "characterDeleted", characterId: brann.id }));
  expect(rowOf("Brann") === undefined).toBe(true);
  expect(rowOf("Asta")).toBeDefined();
  expect(container.querySelector("[data-sheet]")?.textContent).toContain("Character deleted");
});

test("a player without the game master role sees No access instead of the party", async () => {
  rejectParty(PARTY_GM_ONLY);
  open();
  await act(async () => {});
  expect(container.querySelector("h1")?.textContent).toBe("No access");
  expect(container.querySelector("table") === null).toBe(true);
});

test("the game master refusal in German shows No access too, as it arrives between a change of language and the server reading it", async () => {
  rejectParty("Nur die Spielleitung sieht die ganze Gruppe.");
  open();
  await act(async () => {});
  expect(container.querySelector("h1")?.textContent).toBe("No access");
  expect(container.querySelector("table") === null).toBe(true);
});

test.each(["Dein Konto wurde nicht gefunden. Melde dich neu an.", `Fehler: ${PARTY_GM_ONLY}`, "Fehler: Nur die Spielleitung sieht die ganze Gruppe."])(
  "another refusal (%s) shows as a load error with its sentence, even one that holds the game master refusal",
  async (message) => {
    rejectParty(message);
    open();
    await act(async () => {});
    expect([container.querySelector("h1")?.textContent, container.textContent?.includes(`Could not load the party: ${message}`)]).toEqual(["Party", true]);
  },
);

test("an unknown account shows as a load error with its sentence, not as No access", async () => {
  rejectParty("Your account was not found. Sign in again.");
  open();
  await act(async () => {});
  expect(container.querySelector("h1")?.textContent).toBe("Party");
  expect(container.textContent).toContain("Could not load the party: Your account was not found. Sign in again.");
});

test("a host rejection without a prefix shows as a load error, not as No access", async () => {
  rejectParty("You do not have access to this action.");
  open();
  await act(async () => {});
  expect(container.querySelector("h1")?.textContent).toBe("Party");
  expect(container.textContent).toContain("Could not load the party: You do not have access to this action.");
});

test("the voice filter asks for the voice party and explains an empty one without a voice channel", async () => {
  await mount([asta]);
  await click(voiceFilter());
  await act(async () => answerParty([]));
  expect(partyRequests().at(-1)).toEqual({ voiceOnly: true });
  expect(rowOf("Asta") === undefined).toBe(true);
  expect(container.textContent).toContain("You are not in a voice channel.");
});

test("an empty voice party in a voice channel says no one there has an active character", async () => {
  sdk.currentVoiceChannelId = 3;
  await mount([asta]);
  await click(voiceFilter());
  await act(async () => answerParty([]));
  expect(container.textContent).toContain("No one in your voice channel has an active character.");
});

test("ten pushes the voice party cannot place reload it once, one second after the first", async () => {
  await mount([asta]);
  await click(voiceFilter());
  await act(async () => answerParty([asta]));
  const before = partyRequests().length;
  for (let i = 0; i < 10; i++) act(() => sdk.push({ type: "activeCharacter", userId: 8, characterId: brann.id }));
  await wait(900);
  expect(partyRequests()).toHaveLength(before);
  await wait(200);
  await act(async () => answerParty([asta, brann]));
  expect(partyRequests().slice(before)).toEqual([{ voiceOnly: true }]);
  expect(rowOf("Brann")).toBeDefined();
});

test("reopening the page within a second of a requested reload asks for the party once", async () => {
  await mount([asta]);
  await click(voiceFilter());
  await act(async () => answerParty([asta]));
  act(() => sdk.push({ type: "activeCharacter", userId: 8, characterId: brann.id }));
  act(() => root!.unmount());
  await Bun.sleep(5);
  const before = partyRequests().length;
  await mount([asta]);
  await wait(1100);
  expect(partyRequests().slice(before)).toEqual([{ voiceOnly: false }]);
});

test("closing the page drops a reload it had requested", async () => {
  await mount([asta]);
  await click(voiceFilter());
  await act(async () => answerParty([asta]));
  act(() => sdk.push({ type: "activeCharacter", userId: 8, characterId: brann.id }));
  act(() => root!.unmount());
  root = undefined;
  const before = partyRequests().length;
  await Bun.sleep(1100);
  expect(partyRequests()).toHaveLength(before);
});

test("Refresh keeps the voice filter", async () => {
  await mount([asta]);
  await click(voiceFilter());
  await act(async () => answerParty([asta]));
  await click(button("Refresh"));
  expect(partyRequests().at(-1)).toEqual({ voiceOnly: true });
  expect(voiceFilter().checked).toBe(true);
});

test("the answer to an older request does not replace a newer one", async () => {
  await mount([asta]);
  await click(voiceFilter());
  const first = answerParty;
  await click(voiceFilter());
  await act(async () => answerParty([asta, brann]));
  await act(async () => first([]));
  expect(voiceFilter().checked).toBe(false);
  expect(container.querySelectorAll("tbody tr").length).toBe(2);
});

test("the rejection of an older request does not replace a newer answer", async () => {
  await mount([asta]);
  await click(voiceFilter());
  const first = failParty;
  await click(voiceFilter());
  await act(async () => answerParty([asta, brann]));
  await act(async () => first(new Error("network down")));
  expect(container.textContent).not.toContain("Could not load the party");
  expect(container.querySelectorAll("tbody tr").length).toBe(2);
});

test("a push after a failed load adds no row to the error", async () => {
  rejectParty("network down");
  open();
  await act(async () => {});
  act(() => sdk.push({ type: "character", character: brann, active: true }));
  expect(container.querySelector("table") === null).toBe(true);
  expect(container.textContent).toContain("Could not load the party: network down");
});

test("the open sheet's read view shows a player's change to its character at once", async () => {
  await mount([asta, brann]);
  await click(button("Brann"));
  act(() => sdk.push({ type: "character", character: { ...brann, hp: { current: 2, max: 14 } }, active: true }));
  expect([meterNow("Hit points"), panelFieldCount()]).toEqual(["2", 0]);
  expect(sheetText()).not.toContain("No longer in the party list.");
});

test("the panel shows title, kin line, player, then Edit sheet beside its status, then the read view without a section bar, and Done leads back", async () => {
  await mount([asta, brann]);
  await click(button("Brann"));
  const panel = container.querySelector("[data-sheet]")!;
  const order = Array.from(panel.querySelectorAll("h2, p, button, section"), (element) => element.getAttribute("role") ?? element.tagName);
  expect(order.slice(0, 7)).toEqual(["H2", "P", "P", "BUTTON", "status", "SECTION", "H2"]);
  expect([panel.querySelector("p")?.textContent, panel.querySelector("nav") === null]).toEqual(["Human · Hunter · adult", true]);
  expect([panel.querySelector("button")?.textContent, panelFieldCount()]).toEqual(["Edit sheet", 0]);

  await editSheet();
  expect([panelFieldCount() > 20, button("Done") !== undefined]).toEqual([true, true]);
  await click(button("Done"));
  expect([panelFieldCount(), document.activeElement === button("Edit sheet")]).toEqual([0, true]);
});

test("the panel names kin, profession and age under the title with the missing ones left out, and no line without any", async () => {
  await mount([asta, { ...brann, kin: "Dwarf", profession: "", age: "old" }]);
  await click(button("Brann"));
  const lines = () => Array.from(container.querySelector("[data-sheet] h2")!.parentElement!.querySelectorAll("p"), (line) => line.textContent);
  const someMissing = lines();
  act(() => sdk.push({ type: "character", character: { ...brann, kin: "", profession: " ", age: "" }, active: true }));
  expect([someMissing, lines()]).toEqual([
    ["Dwarf · old", "Played by Unknown user (#8)"],
    ["Played by Unknown user (#8)"],
  ]);
});

test("a character that only left the voice party stays open with a note, not called deleted", async () => {
  await openBrannInVoicePartyThenDropHim();
  await act(async () => answerParty([asta]));
  expect(rowOf("Brann") === undefined).toBe(true);
  expect(sheetText()).not.toContain("Character deleted");
  expect(sheetText()).toContain("No longer in the party list.");
  expect(meterNow("Hit points")).toBe("9");
});

test("a failed reload does not call the open character deleted", async () => {
  await openBrannInVoicePartyThenDropHim();
  await act(async () => failParty(new Error("network down")));
  expect(sheetText()).not.toContain("Character deleted");
  expect(sheetText()).toContain("No longer in the party list.");
});

test("saving a character that left the list shows the saved values in its sheet", async () => {
  sdk.answers["char.update"] = async () => ({ ...brann, hp: { current: 4, max: 14 } });
  await openBrannInVoicePartyThenDropHim();
  await act(async () => answerParty([asta]));
  await editSheet();
  typeInto(field("HP current"), "4");
  await click(button("Save"));
  expect(meterNow("Hit points")).toBe("4");
  expect(sheetText()).not.toContain("You have unsaved changes");
});

test("saving in the sheet sends only the edited field, returns to the read view and the row shows the saved value", async () => {
  sdk.answers["char.update"] = async () => ({ ...brann, hp: { current: 4, max: 14 } });
  await mount([asta, brann]);
  await click(button("Brann"));
  await editSheet();
  typeInto(field("HP current"), "4");
  await click(button("Save"));
  expect(sdk.payloads[sdk.calls.indexOf("char.update")]).toEqual({ characterId: brann.id, patch: { hp: { current: 4 } } });
  expect(cells("Brann")[1]).toBe("4 / 14");
  expect([panelFieldCount(), meterNow("Hit points"), document.activeElement === button("Edit sheet")]).toEqual([0, "4", true]);
  expect(Array.from(container.querySelectorAll('[data-sheet] [role="status"]'), (status) => status.textContent)).toEqual(["Saved"]);
});

test("the game master edits a character's abilities in its sheet and saves the whole list", async () => {
  const changed = [brann.abilities[0]!, { ...brann.abilities[1]!, wpCost: "2" }];
  sdk.answers["char.update"] = async () => ({ ...brann, abilities: changed });
  await mount([asta, brann]);
  await click(button("Brann"));
  await editSheet();
  const costs = Array.from(container.querySelectorAll<HTMLLabelElement>("[data-sheet] label"))
    .filter((label) => label.textContent === "WP cost")
    .map((label) => document.getElementById(label.htmlFor) as HTMLInputElement);
  expect(costs.map((cost) => [cost.value, cost.readOnly])).toEqual([
    ["", false],
    ["3", false],
  ]);
  typeInto(costs[1]!, "2");
  await click(button("Save"));
  expect(sdk.payloads[sdk.calls.indexOf("char.update")]).toEqual({ characterId: brann.id, patch: { abilities: changed } });
  expect(sheetText()).not.toContain("You have unsaved changes");
});

test("a skill the game master names from the catalog fills its attribute, and Save sends the list with nothing else", async () => {
  sdk.answers["char.update"] = async () => brann;
  await mount([asta, brann]);
  await click(button("Brann"));
  await editSheet();
  await click(button("Add skill"));
  const inputs = Array.from(container.querySelectorAll<HTMLInputElement>("[data-sheet] input")).filter((input) => /skills\[\d\]\.name$/.test(input.id));
  const names = Array.from(document.getElementById(inputs[1]!.getAttribute("list")!)!.querySelectorAll("option"), (option) => option.value);
  // the first row holds Sneaking
  expect([inputs.length, names.length, names.includes("Healing"), names.includes("Sneaking")]).toEqual([2, 29, true, false]);
  typeInto(inputs[1]!, "Healing");
  await click(button("Save"));
  const healing = { name: "Healing", attribute: "INT", value: 0, trained: false, advancement: false };
  expect(sdk.payloads[sdk.calls.indexOf("char.update")]).toEqual({ characterId: brann.id, patch: { skills: [...brann.skills, healing] } });
});

test("a skill with a name of the game master's own is saved without a warning", async () => {
  const cooking = { name: "Cooking", attribute: "STR", value: 0, trained: false, advancement: false } as const;
  sdk.answers["char.update"] = async () => ({ ...brann, skills: [cooking] });
  await mount([{ ...brann, skills: [{ ...cooking, name: "Baking" }] }]);
  await click(button("Brann"));
  await editSheet();
  typeInto(field("Skill"), "Cooking");
  expect(container.querySelectorAll('[role="alert"], [aria-invalid]').length).toBe(0);
  await click(button("Save"));
  expect(sdk.payloads[sdk.calls.indexOf("char.update")]).toEqual({ characterId: brann.id, patch: { skills: [cooking] } });
  expect(container.querySelectorAll('[role="alert"], [aria-invalid]').length).toBe(0);
});

test("the party table keeps its columns and shows no abilities", async () => {
  await mount([asta, brann]);
  const headers = Array.from(container.querySelectorAll("thead th"), (header) => header.textContent);
  expect(headers).toEqual(["Character", "Player", "HP", "WP", "Conditions", "Movement", "Damage bonus"]);
  expect(container.querySelector("table")!.textContent!.includes("Night eyes")).toBe(false);
});

test("a rejected save in the sheet shows the message at its field", async () => {
  sdk.answers["char.update"] = () => Promise.reject(new Error("hp.max: Must be a whole number from 1 to 30."));
  await mount([brann]);
  await click(button("Brann"));
  await editSheet();
  typeInto(field("HP max"), "99");
  await click(button("Save"));
  const max = field("HP max");
  expect(max.getAttribute("aria-invalid")).toBe("true");
  expect(document.getElementById(max.getAttribute("aria-describedby")!)?.textContent).toBe("Must be a whole number from 1 to 30.");
});

test("a name the game master types while a save runs stays in the open sheet, and the next Save sends only the name", async () => {
  let answer = () => {};
  sdk.answers["char.update"] = () => new Promise((resolve) => (answer = () => resolve({ ...brann, hp: { current: 4, max: 14 } })));
  await mount([asta, brann]);
  await click(button("Brann"));
  await editSheet();
  typeInto(field("HP current"), "4");
  await click(button("Save"));
  typeInto(field("Name"), "Brann the Grey");
  await act(async () => answer());
  expect([panelFieldCount() > 0, field("Name").value, sheetText().includes("You have unsaved changes")]).toEqual([true, "Brann the Grey", true]);
  expect([button("Save").textContent, button("Save").getAttribute("aria-disabled")]).toEqual(["Save", null]);
  sdk.answers["char.update"] = async () => ({ ...brann, name: "Brann the Grey", hp: { current: 4, max: 14 } });
  await click(button("Save"));
  const patches = sdk.payloads.filter((_, index) => sdk.calls[index] === "char.update");
  expect(patches).toEqual([
    { characterId: brann.id, patch: { hp: { current: 4 } } },
    { characterId: brann.id, patch: { name: "Brann the Grey" } },
  ]);
  expect(panelFieldCount()).toBe(0);
});

test("a successful save in the sheet leaves nothing unsaved", async () => {
  sdk.answers["char.update"] = async () => ({ ...brann, hp: { current: 4, max: 14 } });
  await mount([brann]);
  await click(button("Brann"));
  await editSheet();
  typeInto(field("HP current"), "4");
  expect(sheetText()).toContain("You have unsaved changes");
  await click(button("Save"));
  expect(sheetText()).not.toContain("You have unsaved changes");
  expect(button("Save") === undefined).toBe(true);
});

test("the panel's save bar has no inset while the voice sheet is open under the panel", async () => {
  const { restore } = stageSaveBar({ windowWidth: 1280, left: 314, right: 1264 });
  const voice = document.createElement("div");
  document.body.append(voice);
  const voiceRoot = createRoot(voice);
  act(() => voiceRoot.render(<VoiceSheet />));
  await mount([brann]);
  await click(button("Brann"));
  await editSheet();
  typeInto(field("HP current"), "4");
  await click(voice.querySelector("button")!);
  const seen = [voice.querySelector("[data-sheet]") !== null, saveBarInsetIn(container)];
  act(() => voiceRoot.unmount());
  restore();
  expect(seen).toEqual([true, 0]);
});

test("Discard after a rejected save clears the field's error and restores its value", async () => {
  sdk.answers["char.update"] = () => Promise.reject(new Error("hp.max: Must be a whole number from 1 to 30."));
  await mount([brann]);
  await click(button("Brann"));
  await editSheet();
  typeInto(field("HP max"), "99");
  await click(button("Save"));
  expect(field("HP max").getAttribute("aria-invalid")).toBe("true");
  await click(button("Discard"));
  expect([panelFieldCount(), meterNow("Hit points")]).toEqual([0, "9"]);
  await editSheet();
  expect(field("HP max").getAttribute("aria-invalid")).toBeNull();
  expect(field("HP max").value).toBe("14");
});

/** the open panel's card region */
const cardRegion = () => container.querySelector<HTMLElement>('[data-sheet] [role="region"]') ?? undefined;
const skillRow = () => Array.from(container.querySelectorAll<HTMLButtonElement>("[data-sheet] section button")).find((row) => row.textContent!.includes("Sneaking"))!;
/** Escape as Radix hands it to the panel before closing it; says whether the panel stays open */
async function escapeKeepsPanelOpen() {
  const event = new Event("keydown", { cancelable: true });
  await act(async () => ui.sheetEscape?.(event));
  return event.defaultPrevented;
}

test("the panel keeps room for its scrollbar, so a card cannot switch between column and layer with it", async () => {
  await mount([asta, brann]);
  await click(button("Brann"));
  expect(container.querySelector<HTMLElement>("[data-sheet]")!.style.getPropertyValue("scrollbar-gutter")).toBe("stable");
});

test("in the panel Escape first closes the open card with the focus left on its row, and only then the panel", async () => {
  const { restore } = stageWidth(727);
  try {
    await mount([asta, brann]);
    await click(button("Brann"));
    skillRow().focus();
    await click(skillRow());
    const open = [cardRegion()?.querySelector("h3")?.textContent, cardRegion()?.style.top];
    const first = await escapeKeepsPanelOpen();
    const closed = [cardRegion()?.textContent, document.activeElement === skillRow()];
    expect([open, first, closed, await escapeKeepsPanelOpen()]).toEqual([["Sneaking", "16px"], true, ["Open an entry to see its card.", true], false]);
  } finally {
    restore();
  }
});

test("in a narrow panel Escape leads from the card back to its row, and a removed entry's card hands the focus to the heading Skills", async () => {
  await mount([asta, brann]);
  await click(button("Brann"));
  await click(skillRow());
  const title = document.activeElement?.textContent;
  const kept = await escapeKeepsPanelOpen();
  expect([title, kept, cardRegion() === undefined, document.activeElement === skillRow()]).toEqual(["Sneaking", true, true, true]);
  await click(skillRow());
  act(() => sdk.push({ type: "character", character: { ...brann, skills: [] }, active: true }));
  expect([cardRegion() === undefined, document.activeElement?.tagName, document.activeElement?.textContent]).toEqual([true, "H2", "Skills"]);
});

test("Edit sheet closes the card: the form has no card button and no card column, and Escape closes the panel", async () => {
  const { restore } = stageWidth(727);
  try {
    await mount([asta, brann]);
    await click(button("Brann"));
    await click(skillRow());
    await editSheet();
    const editing = [cardRegion() === undefined, container.querySelectorAll("[data-sheet] [data-card]").length, await escapeKeepsPanelOpen()];
    await click(button("Done"));
    expect([editing, cardRegion()?.textContent]).toEqual([[true, 0, false], "Open an entry to see its card."]);
  } finally {
    restore();
  }
});
