import "./test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, type CSSProperties } from "react";
import type { Root } from "react-dom/client";
import type { InitiativeProps, PublicCharacterState, VoiceStateEntry } from "../contract";
import { installSdkMock, sdk } from "./sdk-mock";

installSdkMock();
const { createRoot } = await import("react-dom/client");
const { VoiceCardBadge, VoiceRowHp } = await import("./voice-badges");

const VOICE = 20;
const OTHER_VOICE = 21;
const ASTA = 7;
const BRANN = 8;
const asta: PublicCharacterState = { characterId: "7:a", name: "Asta", hp: { current: 9, max: 14 }, wp: { current: 11, max: 11 }, conditions: ["dazed", "scared"] };
const brann: PublicCharacterState = { characterId: "8:b", name: "Brann", hp: { current: 12, max: 12 }, wp: { current: 4, max: 8 }, conditions: [] };

let root: Root | undefined;
let container: HTMLElement;
let snapshotRequests: unknown[];
let settleSnapshot: (entries: VoiceStateEntry[]) => void;

beforeEach(() => {
  sdk.calls = [];
  sdk.currentVoiceChannelId = VOICE;
  snapshotRequests = [];
  sdk.answers = {
    "char.voiceState": (payload) => {
      snapshotRequests.push(payload);
      return new Promise((resolve) => (settleSnapshot = resolve));
    },
  };
  container = document.createElement("div");
});

afterEach(async () => {
  act(() => root?.unmount());
  root = undefined;
  // lets the store notice that no badge is mounted any more
  await act(async () => {});
});

type Slot = { kind: "card" | "row"; channelId: number; userId: number };

function render(slots: Slot[]) {
  root ??= createRoot(container);
  act(() =>
    root!.render(
      slots.map(({ kind, channelId, userId }, index) => {
        const Component = kind === "card" ? VoiceCardBadge : VoiceRowHp;
        return (
          <div key={index} data-slot={`${kind}-${channelId}-${userId}`}>
            <Component channelId={channelId} userId={userId} />
          </div>
        );
      }),
    ),
  );
}

const slot = (kind: Slot["kind"], userId: number, channelId = VOICE) => container.querySelector(`[data-slot="${kind}-${channelId}-${userId}"]`)!;
/** the requests for the values; the cards also ask once for the combat */
const valueCalls = () => sdk.calls.filter((name) => name === "char.voiceState");
const snapshot = async (entries: VoiceStateEntry[]) => act(async () => settleSnapshot(entries));
const push = (userId: number, state: PublicCharacterState | null) => act(() => sdk.push({ type: "voiceState", userId, state }));
const tableOf = (userIds: number[]): Slot[] =>
  userIds.flatMap((userId) => [
    { kind: "card", channelId: VOICE, userId },
    { kind: "row", channelId: VOICE, userId },
  ]);

test("six cards and six rows of the own channel load its states with one request", async () => {
  render(tableOf([1, 2, 3, 4, 5, ASTA]));
  await snapshot([{ userId: ASTA, state: asta }]);

  expect(snapshotRequests).toEqual([{ channelId: VOICE }]);
  expect(sdk.calls.toSorted()).toEqual(["char.voiceState", "combat.state"]);
  expect(slot("card", ASTA).textContent).toContain("HP 9/14");
  expect(slot("row", ASTA).textContent).toBe("HP 9/14");
});

test("a pushed state shows on card and row without a request", async () => {
  render(tableOf([ASTA]));
  await snapshot([{ userId: ASTA, state: asta }]);

  push(ASTA, { ...asta, hp: { current: 3, max: 14 } });

  expect(slot("card", ASTA).textContent).toContain("HP 3/14");
  expect(slot("row", ASTA).textContent).toBe("HP 3/14");
  expect(valueCalls()).toEqual(["char.voiceState"]);
});

test("a user without an active character shows nothing on card and row", async () => {
  render(tableOf([ASTA, BRANN]));
  await snapshot([{ userId: ASTA, state: asta }]);

  expect(slot("card", ASTA).textContent).not.toBe("");
  expect(slot("card", BRANN).innerHTML).toBe("");
  expect(slot("row", BRANN).innerHTML).toBe("");
});

test("rows of a channel the viewer is not connected to show nothing, not even a known state", async () => {
  render([...tableOf([ASTA]), { kind: "row", channelId: OTHER_VOICE, userId: ASTA }]);
  await snapshot([{ userId: ASTA, state: asta }]);

  expect(slot("row", ASTA).textContent).toBe("HP 9/14");
  expect(slot("row", ASTA, OTHER_VOICE).innerHTML).toBe("");
});

test("the badge names HP, WP and every active condition in its text, title and label and takes no focus", async () => {
  render(tableOf([ASTA]));
  await snapshot([{ userId: ASTA, state: asta }]);
  const badge = slot("card", ASTA).firstElementChild as HTMLElement;

  expect(badge.getAttribute("role")).toBe("img");
  expect(badge.getAttribute("aria-label")).toBe("Asta, HP 9/14, WP 11/11, dazed, scared");
  expect(badge.title).toBe("Asta, HP 9/14, WP 11/11, dazed, scared");
  expect(badge.textContent).toBe("AstaHP 9/14WP 11/11dazedscared");
  expect(badge.tabIndex).toBe(-1);
});

/** The filled part of the HP bar on the card: the one element with a width. */
const barWidth = (userId: number) =>
  Array.from(slot("card", userId).querySelectorAll<HTMLElement>("span"), (element) => element.style.width).filter((width) => width !== "");

test("the card's bar is as full as the HP, and at 0 HP a word says the character is down", async () => {
  render(tableOf([ASTA]));
  await snapshot([{ userId: ASTA, state: { ...asta, hp: { current: 7, max: 14 } } }]);
  expect([barWidth(ASTA), slot("card", ASTA).textContent!.includes("down")]).toEqual([["50%"], false]);

  push(ASTA, { ...asta, hp: { current: 0, max: 14 } });

  expect(barWidth(ASTA)).toEqual(["0%"]);
  expect(slot("card", ASTA).textContent).toContain("HP 0/14 down");
  expect(slot("card", ASTA).firstElementChild!.getAttribute("aria-label")).toBe("Asta, HP 0/14 down, WP 11/11, dazed, scared");
});

test("a long name stays on one line of the card and ends in an ellipsis, and the title holds it whole", async () => {
  const name = "Wilhelmina von und zu Hohenstein-Drachenfels";
  render(tableOf([ASTA]));
  await snapshot([{ userId: ASTA, state: { ...asta, name } }]);
  const badge = slot("card", ASTA).firstElementChild as HTMLElement;
  const line = badge.firstElementChild!.firstElementChild as HTMLElement;

  expect(line.textContent).toBe(name);
  // happy-dom drops the -webkit- properties, so the clamp is read from what React was given.
  const given = Object.entries(line).find(([key]) => key.startsWith("__reactProps"))![1] as { style: CSSProperties };
  expect([given.style.WebkitLineClamp, line.style.overflow, line.style.wordBreak, badge.style.minWidth]).toEqual([1, "hidden", "break-all", "0"]);
  expect(badge.title).toStartWith(name);
});

const NPC = { name: "Orc", card: 9 };
const player = (userId: number, card: number) => ({ name: "Someone", card, userId });
const combatPush = (current: number, participants: InitiativeProps["participants"], channelId = VOICE) =>
  act(() => sdk.push({ type: "combat", channelId, combat: { round: 1, current, participants } }));
/** the users whose card says it is their turn */
const onTurn = (userIds: number[]) => userIds.filter((userId) => slot("card", userId).textContent!.includes("On turn"));

test("only the card of the user on turn says so, with and without a character, and none on an NPC's turn, before and after the combat", async () => {
  render(tableOf([ASTA, BRANN]));
  await snapshot([{ userId: ASTA, state: asta }]);
  const order = [player(ASTA, 1), player(BRANN, 2), NPC];
  const seen = [onTurn([ASTA, BRANN])];
  for (const current of [0, 1, 2]) {
    combatPush(current, order);
    seen.push(onTurn([ASTA, BRANN]));
  }
  combatPush(0, order);
  act(() => sdk.push({ type: "combat", channelId: VOICE, combat: null }));
  seen.push(onTurn([ASTA, BRANN]));

  expect(seen).toEqual([[], [ASTA], [BRANN], [], []]);
  expect(slot("card", BRANN).innerHTML).toBe("");
});

test("a user who takes part twice is on turn with either entry", async () => {
  render(tableOf([ASTA]));
  await snapshot([]);
  const order = [player(ASTA, 1), NPC, player(ASTA, 10)];
  const seen = [0, 1, 2].map((current) => {
    combatPush(current, order);
    return onTurn([ASTA]);
  });

  expect(seen).toEqual([[ASTA], [], [ASTA]]);
});

test("the turn stands beside the name without a line of its own, first in title and label, with a border; the sidebar row does not change", async () => {
  render(tableOf([ASTA]));
  await snapshot([{ userId: ASTA, state: asta }]);
  const badge = slot("card", ASTA).firstElementChild as HTMLElement;
  const row = slot("row", ASTA).innerHTML;
  const before = [badge.children.length, badge.style.boxShadow, badge.style.padding];
  combatPush(0, [player(ASTA, 1)]);

  expect(before).toEqual([3, "", "2px 6px 3px"]);
  expect([badge.children.length, badge.style.boxShadow, badge.style.padding]).toEqual([3, "inset 0 0 0 2px #fcd34d", "2px 6px 3px"]);
  expect([badge.firstElementChild!.textContent, badge.title, badge.getAttribute("aria-label")]).toEqual([
    "AstaOn turn",
    ...Array(2).fill("On turn, Asta, HP 9/14, WP 11/11, dazed, scared"),
  ]);
  expect([slot("row", ASTA).innerHTML === row, container.querySelectorAll("[class]").length]).toEqual([true, 0]);
});

test("in a channel without character values the card of the user on turn shows the turn alone, also to one who joins later", async () => {
  sdk.answers["combat.state"] = async () => ({ round: 2, current: 1, participants: [player(BRANN, 1), player(ASTA, 2)] });
  render(tableOf([ASTA, BRANN]));
  await snapshot([]);
  const badge = slot("card", ASTA).firstElementChild!;

  expect([badge.textContent, badge.getAttribute("aria-label"), badge.children.length]).toEqual(["On turn", "On turn", 1]);
  expect([slot("card", BRANN).innerHTML, slot("row", ASTA).innerHTML]).toEqual(["", ""]);
});

test("a card of a voice channel the viewer is not in does not say whose turn it is", async () => {
  render([...tableOf([ASTA]), { kind: "card", channelId: OTHER_VOICE, userId: ASTA }]);
  await snapshot([]);
  combatPush(0, [player(ASTA, 1)]);

  expect([slot("card", ASTA).textContent, slot("card", ASTA, OTHER_VOICE).innerHTML]).toEqual(["On turn", ""]);
});

/** Runs `check` with every card this high; `setHeight` gives the cards another height. */
async function onCard(height: number, check: (setHeight: (next: number) => void) => Promise<void>) {
  const { offsetParent, clientHeight } = Object.getOwnPropertyDescriptors(HTMLElement.prototype);
  const NoOpResizeObserver = globalThis.ResizeObserver;
  let resized = () => {};
  Object.defineProperty(HTMLElement.prototype, "offsetParent", { configurable: true, get() { return (this as HTMLElement).parentElement; } });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => height });
  globalThis.ResizeObserver = class {
    constructor(report: () => void) { resized = report; }
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  try {
    await check((next) => {
      height = next;
      act(() => resized());
    });
  } finally {
    act(() => root!.unmount());
    root = undefined;
    if (offsetParent) Object.defineProperty(HTMLElement.prototype, "offsetParent", offsetParent);
    else delete (HTMLElement.prototype as { offsetParent?: unknown }).offsetParent;
    if (clientHeight) Object.defineProperty(HTMLElement.prototype, "clientHeight", clientHeight);
    else delete (HTMLElement.prototype as { clientHeight?: unknown }).clientHeight;
    globalThis.ResizeObserver = NoOpResizeObserver;
  }
}

test("a card below 140 px says down and the conditions in one line of words, and its label stays whole", () =>
  onCard(140, async (setHeight) => {
    render(tableOf([ASTA]));
    await snapshot([{ userId: ASTA, state: { ...asta, hp: { current: 0, max: 14 } } }]);
    expect(slot("card", ASTA).textContent).toBe("AstaHP 0/14 downWP 11/11dazedscared");

    setHeight(139);

    expect(slot("card", ASTA).textContent).toBe("AstaHP 0/14WP 11/11down, dazed, scared");
    expect(slot("card", ASTA).firstElementChild!.getAttribute("aria-label")).toBe("Asta, HP 0/14 down, WP 11/11, dazed, scared");
  }));

test.each([["large", 329], ["small", 96]])("on a %s card a character at 1 HP without conditions is not down and has no line for them", (_size, height) =>
  onCard(height, async () => {
    render(tableOf([ASTA]));
    await snapshot([{ userId: ASTA, state: { ...asta, hp: { current: 1, max: 14 }, conditions: [] } }]);
    const badge = slot("card", ASTA).firstElementChild!;

    expect([badge.textContent, badge.children.length]).toEqual(["AstaHP 1/14WP 11/11", 2]);
    expect(badge.getAttribute("aria-label")).toBe("Asta, HP 1/14, WP 11/11");
    expect(slot("row", ASTA).firstElementChild!.getAttribute("aria-label")).toBe("Asta, HP 1/14");
  }));

test("the sidebar row shows the HP alone and names the character in its title and label", async () => {
  render(tableOf([ASTA]));
  await snapshot([{ userId: ASTA, state: { ...asta, hp: { current: 0, max: 14 } } }]);
  const row = slot("row", ASTA).firstElementChild as HTMLElement;

  expect([row.textContent, row.title, row.getAttribute("aria-label")]).toEqual(["HP 0/14", "Asta, HP 0/14 down", "Asta, HP 0/14 down"]);
});

test("a changed or cleared active character changes or removes the badge", async () => {
  render(tableOf([ASTA]));
  await snapshot([{ userId: ASTA, state: asta }]);

  push(ASTA, { ...brann, characterId: "7:c", name: "Ylva" });
  expect(slot("card", ASTA).firstElementChild!.getAttribute("aria-label")).toStartWith("Ylva, HP 12/12");

  push(ASTA, null);
  expect(slot("card", ASTA).innerHTML).toBe("");
  expect(slot("row", ASTA).innerHTML).toBe("");
});

test("pushes other than voice states leave the badges as they are", async () => {
  render(tableOf([ASTA]));
  await snapshot([{ userId: ASTA, state: asta }]);

  const card = slot("card", ASTA).textContent;
  act(() => sdk.push({ type: "activeCharacter", userId: ASTA, characterId: null }));
  act(() => sdk.push({ type: "secretRoll", userId: ASTA, name: "Asta", text: "d20 = 4", lang: "en" }));

  expect(slot("row", ASTA).textContent).toBe("HP 9/14");
  expect(slot("card", ASTA).textContent).toBe(card);
  expect(card).toContain("HP 9/14");
});

test("a snapshot that fails leaves the badges empty and the pushes still show", async () => {
  const warn = console.warn;
  const warnings: unknown[][] = [];
  console.warn = (...args: unknown[]) => void warnings.push(args);
  try {
    sdk.answers["char.voiceState"] = () => Promise.reject(new Error("no snapshot"));
    render(tableOf([ASTA]));
    await act(async () => {});

    expect(slot("row", ASTA).innerHTML).toBe("");
    expect(warnings).toHaveLength(1);

    push(ASTA, asta);
    expect(slot("row", ASTA).textContent).toBe("HP 9/14");
  } finally {
    console.warn = warn;
  }
});

test("the states stay for the one badge that remains after the others unmount", async () => {
  // the remaining badge keeps its position, so it stays mounted instead of mounting anew
  const astaRow: Slot = { kind: "row", channelId: VOICE, userId: ASTA };
  render([astaRow, ...tableOf([BRANN])]);
  await snapshot([{ userId: ASTA, state: asta }]);

  render([astaRow]);
  await act(async () => {});
  // a render of the remaining badge reads the store again, whether or not it still listens
  render([astaRow]);

  expect(slot("row", ASTA).textContent).toBe("HP 9/14");
  expect(snapshotRequests).toHaveLength(1);
});

test("a push that arrives while the snapshot loads wins over its entry", async () => {
  render(tableOf([ASTA, BRANN]));
  push(ASTA, { ...asta, hp: { current: 1, max: 14 } });
  push(BRANN, null);

  await snapshot([
    { userId: ASTA, state: asta },
    { userId: BRANN, state: brann },
  ]);

  expect(slot("row", ASTA).textContent).toBe("HP 1/14");
  expect(slot("row", BRANN).innerHTML).toBe("");
});

test("moving to another voice channel drops the old states and loads the new channel's", async () => {
  render(tableOf([ASTA]));
  await snapshot([{ userId: ASTA, state: asta }]);

  sdk.currentVoiceChannelId = OTHER_VOICE;
  render([{ kind: "row", channelId: OTHER_VOICE, userId: ASTA }, { kind: "row", channelId: OTHER_VOICE, userId: BRANN }]);
  expect(slot("row", ASTA, OTHER_VOICE).innerHTML).toBe("");
  await snapshot([{ userId: BRANN, state: brann }]);

  expect(snapshotRequests).toEqual([{ channelId: VOICE }, { channelId: OTHER_VOICE }]);
  expect(slot("row", ASTA, OTHER_VOICE).innerHTML).toBe("");
  expect(slot("row", BRANN, OTHER_VOICE).textContent).toBe("HP 12/12");
});

test("leaving voice shows nothing and requests nothing", async () => {
  render(tableOf([ASTA]));
  await snapshot([{ userId: ASTA, state: asta }]);

  sdk.currentVoiceChannelId = undefined;
  render([{ kind: "row", channelId: VOICE, userId: ASTA }]);

  expect(slot("row", ASTA).innerHTML).toBe("");
  expect(snapshotRequests).toHaveLength(1);
});

test("unmounting and mounting again in the same task keeps the states without a second request", async () => {
  render(tableOf([ASTA]));
  await snapshot([{ userId: ASTA, state: asta }]);

  act(() => {
    root!.unmount();
    root = createRoot(container);
    root.render(<VoiceRowHp channelId={VOICE} userId={ASTA} />);
  });
  await act(async () => {});

  expect(container.textContent).toBe("HP 9/14");
  expect(snapshotRequests).toHaveLength(1);
});

test("after the last badge unmounts, the next mount loads afresh and shows nothing from before", async () => {
  render(tableOf([ASTA]));
  const settleFirst = settleSnapshot;
  act(() => root!.unmount());
  root = undefined;
  await act(async () => {});
  await act(async () => settleFirst([{ userId: ASTA, state: asta }]));

  render(tableOf([ASTA]));
  expect(slot("row", ASTA).innerHTML).toBe("");
  await snapshot([{ userId: ASTA, state: { ...asta, hp: { current: 5, max: 14 } } }]);

  expect(snapshotRequests).toHaveLength(2);
  expect(slot("row", ASTA).textContent).toBe("HP 5/14");
});

test("a push that arrives while a failing snapshot loads still shows", async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    let failSnapshot: (error: Error) => void = () => {};
    sdk.answers["char.voiceState"] = () => new Promise((_resolve, reject) => (failSnapshot = reject));
    render(tableOf([ASTA]));
    push(ASTA, asta);

    await act(async () => failSnapshot(new Error("no snapshot")));

    expect(slot("row", ASTA).textContent).toBe("HP 9/14");
  } finally {
    console.warn = warn;
  }
});
