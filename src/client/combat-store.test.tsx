import "./test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { InitiativeProps } from "../contract";
import { installSdkMock, sdk } from "./sdk-mock";

installSdkMock();
const { createRoot } = await import("react-dom/client");
const { useCombat } = await import("./combat-store");

const VOICE = 20;
const OTHER_VOICE = 21;
const inRound = (round: number): InitiativeProps => ({ round, current: 0, participants: [{ name: "Asta", card: 2, userId: 7 }, { name: "Orc", card: 5 }] });

let root: Root | undefined;
/** what useCombat returned in each render since the last clear, oldest first */
let seen: (InitiativeProps | null)[];
let requests: unknown[];
let settleSnapshot: (combat: InitiativeProps | null) => void;
let failSnapshot: (error: Error) => void;

function Probe() {
  seen.push(useCombat());
  return null;
}

function render(probes = 1) {
  root ??= createRoot(document.createElement("div"));
  act(() => root!.render(Array.from({ length: probes }, (_, index) => <Probe key={index} />)));
}

async function unmount() {
  act(() => root?.unmount());
  root = undefined;
  // lets the store notice that nothing is mounted any more
  await act(async () => {});
}

beforeEach(() => {
  seen = [];
  requests = [];
  sdk.currentVoiceChannelId = VOICE;
  sdk.answers = {
    "combat.state": (payload) => {
      requests.push(payload);
      return new Promise((resolve, reject) => {
        settleSnapshot = resolve;
        failSnapshot = reject;
      });
    },
  };
});

afterEach(unmount);

const snapshot = (combat: InitiativeProps | null) => act(async () => settleSnapshot(combat));
const push = (combat: InitiativeProps | null, channelId = VOICE) => act(() => sdk.push({ type: "combat", channelId, combat }));

test("the combat comes from one snapshot for all components, then from the pushes, until one ends it", async () => {
  render(3);
  expect(seen.at(-1)).toBeNull();

  await snapshot(inRound(1));
  expect(seen.at(-1)).toEqual(inRound(1));
  push(inRound(2));
  expect(seen.at(-1)).toEqual(inRound(2));
  push(null);

  expect(seen.at(-1)).toBeNull();
  expect(requests).toEqual([{ channelId: VOICE }]);
});

test("a push that arrives while the snapshot loads wins over it, an ended combat too", async () => {
  render();
  push(inRound(2));
  await snapshot(inRound(1));
  expect(seen.at(-1)).toEqual(inRound(2));

  await unmount();
  render();
  push(null);
  await snapshot(inRound(1));
  expect(seen.at(-1)).toBeNull();
});

test("moving to another voice channel never shows the old channel's combat, nor its late snapshot or push", async () => {
  render();
  await snapshot(inRound(1));
  seen = [];

  sdk.currentVoiceChannelId = OTHER_VOICE;
  render();
  push(inRound(2), VOICE);
  const settleOther = settleSnapshot;
  sdk.currentVoiceChannelId = VOICE;
  render();
  await act(async () => settleOther(inRound(8)));

  expect(seen.filter((combat) => combat !== null)).toEqual([]);
  expect(requests).toEqual([{ channelId: VOICE }, { channelId: OTHER_VOICE }, { channelId: VOICE }]);
  await snapshot(inRound(3));
  expect(seen.at(-1)).toEqual(inRound(3));
});

test("outside voice there is no combat and no request", async () => {
  render();
  await snapshot(inRound(1));
  seen = [];

  sdk.currentVoiceChannelId = undefined;
  render();

  expect(seen.filter((combat) => combat !== null)).toEqual([]);
  expect(requests).toHaveLength(1);
});

test("after the last component unmounts, the next one loads afresh and shows nothing from before", async () => {
  render();
  await snapshot(inRound(1));
  await unmount();
  seen = [];

  render();
  expect(seen.filter((combat) => combat !== null)).toEqual([]);
  await snapshot(inRound(4));

  expect(seen.at(-1)).toEqual(inRound(4));
  expect(requests).toHaveLength(2);
});

test("a snapshot that fails warns and shows no combat, and the next push shows", async () => {
  const warn = console.warn;
  const warnings: unknown[][] = [];
  console.warn = (...args: unknown[]) => void warnings.push(args);
  try {
    render();
    await act(async () => failSnapshot(new Error("no snapshot")));
    expect([seen.at(-1), warnings.length]).toEqual([null, 1]);

    push(inRound(2));
    expect(seen.at(-1)).toEqual(inRound(2));
  } finally {
    console.warn = warn;
  }
});

test("one component unmounting leaves the combat to the others", async () => {
  render(2);
  await snapshot(inRound(1));

  render(1);
  await act(async () => {});

  expect(seen.at(-1)).toEqual(inRound(1));
  push(inRound(2));
  expect(seen.at(-1)).toEqual(inRound(2));
  expect(requests).toHaveLength(1);
});

test("a combat pushed while the snapshot loads stays when the answer is none", async () => {
  render();
  push(inRound(1));
  await snapshot(null);

  expect(seen.at(-1)).toEqual(inRound(1));
});

test("a combat pushed by the join stays when the snapshot, asked for before the join, is refused", async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    render();
    push(inRound(1));
    await act(async () => failSnapshot(new Error("You are not connected to this voice channel.")));

    expect(seen.at(-1)).toEqual(inRound(1));
  } finally {
    console.warn = warn;
  }
});

test("a turn push from the voice channel's own chat leaves the combat as it is", async () => {
  render();
  await snapshot(inRound(1));

  act(() => sdk.push({ type: "yourTurn", channelId: VOICE, name: "Asta" }));

  expect(seen.at(-1)).toEqual(inRound(1));
});
