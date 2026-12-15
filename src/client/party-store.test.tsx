import "./test-dom";
import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { sampleCharacter } from "./sample-character";
import { installSdkMock, sdk } from "./sdk-mock";

installSdkMock();
const { createRoot } = await import("react-dom/client");
const { partyActions, useParty } = await import("./party-store");

const asta = sampleCharacter();
const brann = sampleCharacter({ id: "8:00000000-0000-4000-8000-000000000002", ownerUserId: 8, name: "Brann" });

let root: Root | undefined;
let seen: ReturnType<typeof useParty> | undefined;

function Probe() {
  seen = useParty();
  return null;
}

afterEach(async () => {
  act(() => root?.unmount());
  root = undefined;
  sdk.answers = {};
  // lets the store notice that the page closed
  await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
});

test("a reload keeps the ids a push reported deleted", async () => {
  sdk.answers["char.listParty"] = () => Promise.resolve([asta, brann]);
  root = createRoot(document.createElement("div"));
  await act(async () => root!.render(<Probe />));
  expect(seen!.status).toBe("ready");

  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
  expect(seen!.deletedIds).toEqual([asta.id]);

  await act(() => partyActions.refresh());

  expect(seen!.status).toBe("ready");
  expect(seen!.deletedIds).toEqual([asta.id]);
});

test("a failed reload keeps the ids a push reported deleted", async () => {
  sdk.answers["char.listParty"] = () => Promise.resolve([asta, brann]);
  root = createRoot(document.createElement("div"));
  await act(async () => root!.render(<Probe />));
  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));

  sdk.answers["char.listParty"] = () => Promise.reject(new Error("party down"));
  await act(() => partyActions.refresh());

  expect(seen!.status).toBe("failed");
  expect(seen!.deletedIds).toEqual([asta.id]);
});
