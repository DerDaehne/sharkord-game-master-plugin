import "./test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { InitiativeProps } from "../contract";
import { installSdkMock, sdk } from "./sdk-mock";

installSdkMock();
const { createRoot } = await import("react-dom/client");
const { InitiativeTracker } = await import("./initiative-tracker");

const VIEWER = 7;
const OTHER_PLAYER = 8;
const order: InitiativeProps["participants"] = [
  { name: "Asta", card: 3, userId: VIEWER },
  { name: "Brann", card: 6, userId: OTHER_PLAYER },
  { name: "Goblin Chief", card: 9 },
];

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  sdk.ownUserId = VIEWER;
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => act(() => root.unmount()));

function render(current: number) {
  const props: InitiativeProps = { round: 2, current, participants: order };
  act(() => root.render(<InitiativeTracker props={props} messageId={1} channelId={1} />));
  return Array.from(container.querySelectorAll("li"));
}

test("the current row says On turn when it is someone else's turn, and no other row has a badge", () => {
  const rows = render(1);

  expect(rows[1]!.textContent).toContain("BrannOn turn");
  expect(rows[0]!.textContent).not.toContain("turn");
  expect(rows[2]!.textContent).not.toContain("turn");
});

test("the current row says Your turn to the player whose turn it is", () => {
  const rows = render(0);

  expect(rows[0]!.textContent).toContain("AstaYour turn");
  expect(rows[1]!.textContent).not.toContain("turn");
});

test("a row without the turn reads its position, name and card", () => {
  const rows = render(0);

  expect(rows[2]!.textContent).toBe("3Goblin Chiefcard 9");
});

test("only the current row is marked as the current step", () => {
  const rows = render(2);

  expect(rows.map((row) => row.getAttribute("aria-current"))).toEqual([null, null, "step"]);
});

test("the turn marker is plain text, not an emoji", () => {
  const [row] = render(0);

  const marker = row!.querySelector("[aria-hidden]")!.textContent!;
  expect(marker).not.toBe("");
  expect(marker).not.toMatch(/\p{Extended_Pictographic}/u);
});

test("the card shows the round above the order", () => {
  render(0);

  expect(container.textContent).toStartWith("Round 2Card");
});
