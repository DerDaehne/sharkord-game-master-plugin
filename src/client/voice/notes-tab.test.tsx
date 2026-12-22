import "../test-dom";
import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import { act } from "react";
import type { CharacterPatch, CharacterView } from "../../contract";
import { en } from "../../texts/en";
import { sampleCharacter } from "../sample-character";
import { sdk } from "../sdk-mock";
import { click, closeStage, openSheet, panel, press, pressEscape, resetStage, sheet, tab, toggleSheet } from "./stage";

const { dropNotes } = await import("./notes-draft");

const asta = sampleCharacter({ active: true, notes: "Old" });
const brann = sampleCharacter({ id: "7:00000000-0000-4000-8000-000000000002", name: "Brann", active: false, notes: "Brann's" });
const CHANGED = `CHAR_CHANGED: ${en.server.characters.changed}`;
const CONFLICT = "Not saved: the notes were changed in the meantime. Which text should stay?";

/** the notes the server holds, by character; a test changes them as the game master would */
let stored: Record<string, string>;

beforeEach(() => {
  resetStage();
  jest.useFakeTimers();
  stored = { [asta.id]: asta.notes, [brann.id]: brann.notes };
  serve();
});
afterEach(async () => {
  serve();
  await act(async () => closeStage());
  // Drafts outlive the page's parts, so also this test.
  act(() => [asta, brann].forEach(({ id }) => dropNotes(id)));
  jest.useRealTimers();
});

type Update = { characterId: string; patch: CharacterPatch; expected?: CharacterPatch };
const viewOf = (id: string): CharacterView => ({ ...[asta, brann].find((character) => character.id === id)!, notes: stored[id]! });
/** answers as the server does: only over the notes the update expects */
function serve() {
  sdk.answers["char.get"] = async (payload) => viewOf((payload as Update).characterId);
  sdk.answers["char.update"] = async (payload) => store(payload as Update);
}
function store({ characterId, patch, expected }: Update) {
  if (expected && expected.notes !== stored[characterId]) throw new Error(CHANGED);
  stored[characterId] = patch.notes!;
  return viewOf(characterId);
}
// The server's own errors carry `data`.
const refuse = (message: string) => (sdk.answers["char.update"] = async () => Promise.reject(Object.assign(new Error(message), { data: {} })));
/** holds each update back until its turn is let go, in order */
function holdUpdates() {
  const waiting: (() => void)[] = [];
  sdk.answers["char.update"] = (payload) => new Promise((resolve, reject) => waiting.push(() => {
    try {
      resolve(store(payload as Update));
    } catch (error) {
      reject(error);
    }
  }));
  return () => act(async () => waiting.shift()!());
}
const sent = () => sdk.payloads.filter((_, index) => sdk.calls[index] === "char.update").map((payload) => [(payload as Update).patch.notes, (payload as Update).expected?.notes]);
const pushNotes = (notes: string) => act(async () => {
  stored[asta.id] = notes;
  sdk.push({ type: "character", character: { ...asta, notes }, active: true });
});

async function openNotes(...characters: CharacterView[]) {
  await openSheet(characters.length > 0 ? characters : [asta]);
  await click(tab("Notes"));
}
const field = () => panel()!.querySelector("textarea")!;
/** what the user does to the field, as one input */
function type(value: string) {
  field().focus();
  return act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), value);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const wait = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
const button = (name: string) => Array.from(panel()!.querySelectorAll("button")).find((candidate) => candidate.textContent === name);
const alerts = () => Array.from(sheet()!.querySelectorAll('[role="alert"]'), (alert) => alert.textContent);
/** the line right below the field */
const status = () => field().nextElementSibling!.textContent;
/** why the text is not saved, as the line below the field says it; none while the head reports nothing */
const problem = () => (alerts().length === 0 ? undefined : field().nextElementSibling!.querySelector("p")!.textContent);
const WAITS = "Not saved: your notes. The tab “Notes” says why.";
const WAITS_BELOW = "Not saved: your notes. The line below the text says why.";

test("the notes save themselves once the typing rests for a second, over the notes they were typed on", async () => {
  await openNotes();
  const before = status();
  await type("Old, n");
  await wait(999);
  await type("Old, new");
  await wait(999);
  const resting = [sent(), status()];
  await wait(1);
  expect([before, resting, sent(), status(), field().value]).toEqual(["Saved", [[], "Saving…"], [["Old, new", "Old"]], "Saved", "Old, new"]);
});

const LEAVE: [string, () => Promise<unknown>][] = [
  ["the field is left", () => act(async () => field().blur())],
  // The focus has left the field by then only in a browser; the tab goes all the same.
  ["the tab is changed", () => click(tab("Skills"))],
  ["the sheet is closed", toggleSheet],
  ["the voice channel is left", async () => closeStage()],
  ["another character becomes active", () => act(async () => sdk.push({ type: "activeCharacter", userId: 7, characterId: brann.id }))],
];
test.each(LEAVE)("typed notes are saved at once when %s, for the character they are about", async (_case, leave) => {
  await openNotes(asta, brann);
  await type("New");
  await leave();
  expect([sent(), stored]).toEqual([[["New", "Old"]], { [asta.id]: "New", [brann.id]: "Brann's" }]);
});

test("Escape over typed notes closes the sheet and takes nothing back", async () => {
  await openNotes();
  await type("New");
  expect(await pressEscape()).toBe(false);
  expect(field().value).toBe("New");
});

test("the same text sends nothing, typed back or never changed", async () => {
  await openNotes();
  await act(async () => (field().focus(), field().blur()));
  await type("Older");
  await type("Old");
  await wait(1000);
  await toggleSheet();
  expect(sent()).toEqual([]);
});

test("what is typed while a save is on its way stays and follows it, one save at a time", async () => {
  await openNotes();
  const answer = holdUpdates();
  await type("One");
  await wait(1000);
  await type("One two");
  await wait(1000);
  const during = [sent().length, field().value, status()];
  await answer();
  const between = [field().value, status()];
  await answer();
  expect([during, between]).toEqual([[1, "One two", "Saving…"], ["One two", "Saving…"]]);
  expect([sent(), field().value, status()]).toEqual([[["One", "Old"], ["One two", "One"]], "One two", "Saved"]);
});

test("a save that ends while the typing goes on leaves the next one to the pause", async () => {
  await openNotes();
  const answer = holdUpdates();
  await type("One");
  await wait(1000);
  await type("One t");
  await answer();
  const early = sent().length;
  await wait(1000);
  await answer();
  expect([early, sent().length, status()]).toEqual([1, 2, "Saved"]);
});

test("a refused text says why, survives closing and leaving voice, and is saved by Try again", async () => {
  await openNotes();
  refuse("The server is away.");
  await type("New");
  await wait(1000);
  const refused = [problem(), field().value];
  await openNotes({ ...asta });
  const reopened = [problem(), field().value];
  serve();
  await press(button("Try again"));
  expect([refused, reopened]).toEqual([["Not saved: The server is away.", "New"], ["Not saved: The server is away.", "New"]]);
  expect([stored[asta.id], problem(), status(), document.activeElement === field()]).toEqual(["New", undefined, "Saved", true]);
});

test("a refused text of one character is still there after another one was active", async () => {
  await openNotes(asta, brann);
  refuse("The server is away.");
  await type("New");
  const activate = (characterId: string) => act(async () => sdk.push({ type: "activeCharacter", userId: 7, characterId }));
  await activate(brann.id);
  const other = [field().value, status()];
  await activate(asta.id);
  expect([other, field().value]).toEqual([["Brann's", "Saved"], "New"]);
});

test("in another tab the sheet says that notes wait unsaved", async () => {
  await openNotes();
  refuse("The server is away.");
  await type("New");
  await click(tab("Skills"));
  const elsewhere = alerts();
  await click(tab("Notes"));
  expect([elsewhere, alerts()]).toEqual([[WAITS], [WAITS_BELOW]]);
});

test("a conflict is told above the tabs in the open Notes tab and in every other one, once each", async () => {
  await openConflict();
  const here = alerts();
  await click(tab("Skills"));
  const skills = alerts();
  await click(tab("Gear"));
  expect([here, skills, alerts()]).toEqual([[WAITS_BELOW], [WAITS], [WAITS]]);
  await click(tab("Notes"));
  await press(button("Take the other one"));
  expect(alerts()).toEqual([]);
});

test("a card over the Notes tab does not hide that notes wait unsaved", async () => {
  await openNotes();
  await type("Mine");
  refuse("CHAR_BAD_FIELD: No.");
  await press(sheet()!.querySelector<HTMLElement>('[data-card="rest-0"]')!);
  const covered = alerts();
  await pressEscape();
  expect([covered, field().value, alerts()]).toEqual([[WAITS], "Mine", [WAITS_BELOW]]);
});

test("without typed text the field follows a push; typed text stays under one", async () => {
  await openNotes();
  await pushNotes("Theirs");
  const followed = field().value;
  await type("Mine");
  await pushNotes("Theirs, more");
  expect([followed, field().value, sent()]).toEqual(["Theirs", "Mine", []]);
});

test("a text is saved over the notes its typing began on: a followed push counts, one that came later does not", async () => {
  await openNotes();
  await pushNotes("Theirs");
  await type("Theirs, mine");
  await wait(1000);
  await type("Theirs, mine 2");
  await pushNotes("Theirs again");
  await type("Theirs, mine 23");
  await wait(1000);
  expect([sent(), stored[asta.id], problem()]).toEqual([[["Theirs, mine", "Theirs"], ["Theirs, mine 23", "Theirs, mine"]], "Theirs again", CONFLICT]);
});

/** types "Mine" over notes that the game master changed to "Theirs" meanwhile */
async function openConflict() {
  await openNotes();
  await type("Mine");
  await pushNotes("Theirs");
  await wait(1000);
}

test("notes changed by another meanwhile are not overwritten: both texts show, and typing on saves nothing", async () => {
  await openConflict();
  const shown = [problem(), field().value, panel()!.querySelector('[role="group"]')?.textContent];
  await type("Mine, more");
  await wait(5000);
  await act(async () => field().blur());
  expect([shown, sent().length, stored[asta.id], field().value]).toEqual([[CONFLICT, "Mine", "Theirs"], 1, "Theirs", "Mine, more"]);
});

test("Save my text puts it over the other one", async () => {
  await openConflict();
  await press(button("Save my text"));
  expect([stored[asta.id], field().value, problem(), status(), document.activeElement === field()]).toEqual(["Mine", "Mine", undefined, "Saved", true]);
  expect(sent().at(-1)).toEqual(["Mine", "Theirs"]);
});

test("Save my text asks again when a third text came in between", async () => {
  await openConflict();
  // Its push has not arrived yet.
  stored[asta.id] = "Third";
  await press(button("Save my text"));
  expect([stored[asta.id], problem(), field().value, panel()!.querySelector('[role="group"]')?.textContent]).toEqual(["Third", CONFLICT, "Mine", "Third"]);
});

test("Take the other one shows it, saves nothing, and the field follows pushes again", async () => {
  await openConflict();
  await press(button("Take the other one"));
  const taken = [field().value, status(), sent().length, document.activeElement === field()];
  await pushNotes("Theirs, more");
  expect([taken, field().value]).toEqual([["Theirs", "Saved", 1, true], "Theirs, more"]);
});

test("a save whose answer was lost is no conflict on the next try", async () => {
  await openNotes();
  sdk.answers["char.update"] = async (payload) => {
    store(payload as Update);
    throw new Error("The connection was lost.");
  };
  await type("New");
  await wait(1000);
  const lost = problem();
  serve();
  await press(button("Try again"));
  expect([lost, problem(), status(), stored[asta.id]]).toEqual(["Not saved: No answer from the server.", undefined, "Saved", "New"]);
});

test("a save without an answer for ten seconds has failed: the text stays, and the next save goes through", async () => {
  await openNotes();
  sdk.answers["char.update"] = () => new Promise(() => {});
  await type("New");
  await wait(1000);
  await type("New one");
  await wait(9999);
  const waiting = [status(), problem()];
  await wait(1);
  const failed = [problem(), field().value, button("Try again") !== undefined];
  serve();
  await type("New ones");
  await wait(1000);
  expect([waiting, failed]).toEqual([["Saving…", undefined], ["Not saved: No answer from the server.", "New one", true]]);
  expect([stored[asta.id], problem(), status()]).toEqual(["New ones", undefined, "Saved"]);
});

test("an answer after ten seconds changes nothing of what was typed since, and that is saved over it", async () => {
  await openNotes();
  const answer = holdUpdates();
  await type("New");
  await wait(11_000);
  await type("New one");
  await answer();
  const late = [stored[asta.id], field().value, problem()];
  serve();
  await wait(1000);
  expect(late).toEqual(["New", "New one", "Not saved: No answer from the server."]);
  expect([stored[asta.id], field().value, problem(), status()]).toEqual(["New one", "New one", undefined, "Saved"]);
});

test("notes typed back to the start are saved over an unanswered text that had arrived", async () => {
  await openNotes();
  sdk.answers["char.update"] = async (payload) => {
    store(payload as Update);
    throw new Error("The connection was lost.");
  };
  await type("Oops");
  await wait(1000);
  serve();
  await type("Old");
  await wait(1000);
  expect([stored[asta.id], field().value, status()]).toEqual(["Old", "Old", "Saved"]);
});

/** the server stores each update, and its answer is lost */
const loseAnswers = () => (sdk.answers["char.update"] = async (payload) => {
  store(payload as Update);
  throw new Error("The connection was lost.");
});

test("a text of two unanswered tries ago is still known as one's own", async () => {
  await openNotes();
  loseAnswers();
  await type("One");
  await wait(1000);
  sdk.answers["char.update"] = async () => Promise.reject(new Error("The connection was lost."));
  await type("One two");
  await wait(1000);
  serve();
  await type("One two three");
  await wait(1000);
  expect([stored[asta.id], problem()]).toEqual(["One two three", undefined]);
});

test("Try again after a lost answer, with more typed since, is no conflict", async () => {
  await openNotes();
  loseAnswers();
  await type("One");
  await wait(1000);
  await type("One two");
  serve();
  // Clicked without taking the focus, as in Safari: leaving the field would save first.
  await click(button("Try again"));
  expect([stored[asta.id], problem()]).toEqual(["One two", undefined]);
});

test("notes changed by another right before the second try over one's own text are not overwritten", async () => {
  await openNotes();
  loseAnswers();
  await type("One");
  await wait(1000);
  serve();
  sdk.answers["char.get"] = async () => {
    const seen = viewOf(asta.id);
    stored[asta.id] = "Theirs";
    return seen;
  };
  await type("One two");
  await wait(1000);
  expect([stored[asta.id], problem()]).toEqual(["Theirs", CONFLICT]);
});

test("the same text saved from another session is no conflict", async () => {
  await openNotes();
  await type("Same");
  stored[asta.id] = "Same";
  await wait(1000);
  expect([status(), problem()]).toEqual(["Saved", undefined]);
});

test("one character's notes are saved while another's are still on their way", async () => {
  await openNotes(asta, brann);
  const answer = holdUpdates();
  await type("New");
  await wait(1000);
  await act(async () => sdk.push({ type: "activeCharacter", userId: 7, characterId: brann.id }));
  sdk.answers["char.update"] = async (payload) => ({ ...store(payload as Update), active: true });
  await type("Brann's own");
  await wait(1000);
  const seen = [stored[brann.id], status()];
  await answer();
  expect(seen).toEqual(["Brann's own", "Saved"]);
});

test("after a lost answer another's notes are still not overwritten", async () => {
  await openNotes();
  sdk.answers["char.update"] = async () => Promise.reject(new Error("The connection was lost."));
  await type("Mine");
  await wait(1000);
  serve();
  await pushNotes("Theirs");
  await press(button("Try again"));
  expect([stored[asta.id], field().value, problem()]).toEqual(["Theirs", "Mine", CONFLICT]);
});

test("the server's reason names the field as the sheet does", async () => {
  await openNotes();
  refuse(`notes: ${en.server.fields.atMost(4000)}`);
  await type("New");
  await wait(1000);
  expect(problem()).toBe(`Not saved: Notes: ${en.server.fields.atMost(4000)}`);
});

test("the field takes 4000 characters and counts from 3800", async () => {
  await openNotes({ ...asta, notes: "x".repeat(3799) });
  const below = status();
  await type("x".repeat(3800));
  expect([field().maxLength, below, status()]).toEqual([4000, "Saved", "Saving…3800 / 4000"]);
});

test("pasted tabs and other control characters become spaces at once, with the cursor where it was", async () => {
  await openNotes();
  field().focus();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), "a\tb\u000bc\nd");
    field().setSelectionRange(2, 2);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
  const shown = [field().value, field().selectionStart];
  await wait(1000);
  expect([shown, sent()]).toEqual([["a b c\nd", 2], [["a b c\nd", "Old"]]]);
});

test("half of a character that takes two is replaced before it is sent", async () => {
  await openNotes();
  await type("a\ud83d b");
  await wait(1000);
  expect(stored[asta.id]).toBe("a\ufffd b");
});

test("weakness and memento stand above the field where they are filled in", async () => {
  const facts = () => Array.from(panel()!.querySelectorAll("dt, dd"), (part) => part.textContent);
  await openNotes({ ...asta, weakness: " " });
  const one = facts();
  await openNotes({ ...asta, weakness: "", memento: "" });
  expect([one, facts(), panel()!.querySelector("dl") === null]).toEqual([["Memento", "Bone pendant"], [], true]);
});

test("the field fills what the sheet leaves, with eight rows at least, and nothing in it is announced", async () => {
  await openNotes();
  const grow = [panel()!, field().parentElement!, field()].map(({ style }) => style.flexGrow);
  await type("New");
  expect([grow, Number(field().rows), panel()!.querySelector("[aria-live], [role=status], [role=alert]") === null]).toEqual([["1", "1", "1"], 8, true]);
});
