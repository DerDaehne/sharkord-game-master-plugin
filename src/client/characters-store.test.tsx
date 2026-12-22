import "./test-dom";
import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { CharacterView } from "../contract";
import { en } from "../texts/en";
import { sampleCharacter } from "./sample-character";
import { installSdkMock, sdk } from "./sdk-mock";

installSdkMock();
const { createRoot } = await import("react-dom/client");
const { characterActions, useCharacters } = await import("./characters-store");

const asta = sampleCharacter({ active: true });
const brann = sampleCharacter({ id: "7:00000000-0000-4000-8000-000000000002", name: "Brann" });

let root: Root | undefined;
let seen: ReturnType<typeof useCharacters> | undefined;

function Probe() {
  seen = useCharacters();
  return null;
}

function mount() {
  const container = document.createElement("div");
  root = createRoot(container);
  act(() => root!.render(<Probe />));
}

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

const load = async (list: CharacterView[]) => {
  await act(async () => sdk.resolveList(list));
};

test("a push that arrives while the list loads is applied to the loaded snapshot", async () => {
  mount();
  act(() => sdk.push({ type: "character", character: { ...asta, hp: { current: 2, max: 14 } }, active: true }));
  await load([asta, brann]);
  expect(seen!.status).toBe("ready");
  expect(seen!.characters.map((character) => character.hp.current)).toEqual([2, brann.hp.current]);
});

test("setting a character active leaves exactly that one active", async () => {
  mount();
  await load([asta, brann]);
  expect(seen!.characters.map((character) => character.active)).toEqual([true, false]);
  await act(() => characterActions.setActive(brann.id));
  expect(sdk.calls).toContain("char.setActive");
  expect(seen!.characters.map((character) => character.active)).toEqual([false, true]);
});

test("an update sends the expected values along, and leaves them out when none are given", async () => {
  mount();
  await load([asta]);
  sdk.answers = { "char.update": async () => asta };
  sdk.payloads = [];

  await act(() => characterActions.update(asta.id, { notes: "New" }, { notes: "Old" }));
  await act(() => characterActions.update(asta.id, { notes: "New" }));
  sdk.answers = {};

  expect(sdk.payloads).toStrictEqual([
    { characterId: asta.id, patch: { notes: "New" }, expected: { notes: "Old" } },
    { characterId: asta.id, patch: { notes: "New" } },
  ]);
});

test("an update refused over a change that came first rejects with the reason and brings that change into the list; another refusal reads nothing", async () => {
  mount();
  await load([asta]);
  sdk.calls = [];
  const refused = async (message: string) => {
    sdk.answers = { "char.update": () => Promise.reject(new Error(message)), "char.get": async () => ({ ...asta, notes: "Theirs" }) };
    let reason = "";
    await act(async () => void (await characterActions.update(asta.id, { notes: "New" }, { notes: "Old" }).catch((error: Error) => (reason = error.message))));
    return [reason, seen!.characters[0]!.notes];
  };
  const changed = `CHAR_CHANGED: ${en.server.characters.changed}`;
  const results = [await refused("Not found."), await refused(changed)];
  sdk.answers = {};

  expect(results).toEqual([["Not found.", asta.notes], [changed, "Theirs"]]);
  expect(sdk.calls).toEqual(["char.update", "char.update", "char.get"]);
});

test("a remount shows no list from before the unmount while it loads afresh", async () => {
  mount();
  await load([asta, brann]);
  act(() => root!.unmount());
  mount();
  expect(seen!.status).toBe("loading");
  expect(seen!.characters).toEqual([]);
});

test("an update answered after the last unmount shows nothing on the next mount", async () => {
  mount();
  await load([asta]);
  sdk.answers = { "char.update": async () => ({ ...asta, notes: "New" }) };
  const saving = characterActions.update(asta.id, { notes: "New" });
  act(() => root!.unmount());
  await saving;
  sdk.answers = {};
  mount();
  expect(seen!.characters).toEqual([]);
});

test("a load that settles after the last unmount shows nothing on the next mount", async () => {
  mount();
  const settleFirstLoad = sdk.resolveList;
  act(() => root!.unmount());
  await act(async () => settleFirstLoad([asta, brann]));
  mount();
  expect(seen!.status).toBe("loading");
  expect(seen!.characters).toEqual([]);
  await load([brann]);
  expect(seen!.characters.map((character) => character.name)).toEqual(["Brann"]);
});

test("the remaining consumer keeps its list when another one unmounts", async () => {
  root = createRoot(document.createElement("div"));
  act(() => root!.render([<Probe key="a" />, <Probe key="b" />]));
  await load([asta, brann]);

  act(() => root!.render([<Probe key="a" />]));

  expect(seen!.status).toBe("ready");
  expect(seen!.characters.map((character) => character.name)).toEqual(["Asta", "Brann"]);
  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
  expect(seen!.characters.map((character) => character.name)).toEqual(["Brann"]);
});

test("the remaining consumer gets the list that was loading when another one unmounts", async () => {
  root = createRoot(document.createElement("div"));
  act(() => root!.render([<Probe key="a" />, <Probe key="b" />]));

  act(() => root!.render([<Probe key="a" />]));
  await load([asta, brann]);

  expect(seen!.status).toBe("ready");
  expect(seen!.characters.map((character) => character.name)).toEqual(["Asta", "Brann"]);
});

test("a push after the load updates the shared list", async () => {
  mount();
  await load([asta, brann]);
  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
  expect(seen!.characters.map((character) => character.name)).toEqual(["Brann"]);
});
