import "./test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { CheckResult } from "../dice/check";
import { roll } from "../dice/dice";
import { installSdkMock, resetUserData, setUserData } from "./sdk-mock";

// The cards read the user's language through the SDK, which only exists in the running client.
installSdkMock();
const { createRoot } = await import("react-dom/client");
const { CheckRoll, DiceRoll } = await import("./dice-roll");

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => act(() => root.unmount()));

/** Faces 3, 4, 3, 4, ... whatever the sides. */
function alternating() {
  let next = 3;
  return () => {
    const face = next;
    next = next === 3 ? 4 : 3;
    return face;
  };
}

function render(notation: string) {
  act(() => root.render(<DiceRoll props={roll(notation, alternating())} messageId={1} channelId={1} />));
  return container.firstElementChild as HTMLElement;
}

test("the dice card draws every die and the total, hidden from screen readers", () => {
  const card = render("2d6+1");

  expect(card.getAttribute("aria-hidden")).toBe("true");
  expect(Array.from(card.querySelectorAll("[title=d6]")).map((die) => die.textContent)).toEqual(["3", "4"]);
  expect(card.textContent).toBe("34+1=8");
});

test("a subtracted term shows as subtracted on the dice card", () => {
  const card = render("3d6-2+1d4");

  expect(card.textContent).toBe("343−2+4=12");
});

function renderCheck(result: CheckResult) {
  act(() => root.render(<CheckRoll props={result} messageId={1} channelId={1} />));
  const card = container.firstElementChild as HTMLElement;
  const dice = Array.from(card.querySelectorAll<HTMLElement>("span[title]"), (die) => ({
    face: die.textContent,
    title: die.title,
    opacity: die.style.opacity,
  }));
  const outcome = card.querySelector("strong") as HTMLElement;
  return { card, dice, word: outcome.textContent, border: outcome.style.borderColor };
}

test("the check card with a boon shows both dice, dims the one not kept and names a dragon by word and colour", () => {
  const { card, dice, word, border } = renderCheck({ value: 12, mode: "boon", rolls: [15, 1], keptIndex: 1, outcome: "dragon" });

  expect(card.getAttribute("aria-hidden")).toBe("true");
  expect(dice).toEqual([
    { face: "15", title: "not kept", opacity: "0.5" },
    { face: "1", title: "kept", opacity: "" },
  ]);
  expect(card.textContent).toBe("151≤ 12Dragon");
  expect({ word, border }).toEqual({ word: "Dragon", border: "var(--primary)" });
});

test("the check card with a bane marks the higher die as kept and names a demon by word and colour", () => {
  const { dice, word, border } = renderCheck({ value: 20, mode: "bane", rolls: [3, 20], keptIndex: 1, outcome: "demon" });

  expect(dice.map(({ title }) => title)).toEqual(["not kept", "kept"]);
  expect({ word, border }).toEqual({ word: "Demon", border: "var(--destructive)" });
});

test("the check card with three dice draws them all and dims the two that do not count", () => {
  const { dice, card } = renderCheck({ value: 14, mode: "bane", rolls: [15, 3, 7], keptIndex: 0, outcome: "failure" });

  expect(dice).toEqual([
    { face: "15", title: "kept", opacity: "" },
    { face: "3", title: "not kept", opacity: "0.5" },
    { face: "7", title: "not kept", opacity: "0.5" },
  ]);
  expect(card.textContent).toBe("1537≤ 14Failure");
});

test("the check card without a mode shows one d20, and success and failure only as a word", () => {
  const success = renderCheck({ value: 12, rolls: [7], keptIndex: 0, outcome: "success" });

  expect(success.dice).toEqual([{ face: "7", title: "d20", opacity: "" }]);
  expect(success.card.textContent).toBe("7≤ 12Success");
  expect(success.border).toBe("transparent");

  const failure = renderCheck({ value: 12, rolls: [13], keptIndex: 0, outcome: "failure" });

  expect({ word: failure.word, border: failure.border }).toEqual({ word: "Failure", border: "transparent" });
});

test("the dice card of a rest says in the reader's language which points it gives back", () => {
  const draw = () => {
    act(() => root.render(<DiceRoll props={{ ...roll("d6", alternating()), pool: "hp" }} messageId={1} channelId={1} />));
    return container.textContent;
  };
  const english = draw();
  act(() => setUserData({ language: "de" }));
  const german = draw();
  resetUserData();
  expect([english, german]).toEqual(["HP3=3", "TP3=3"]);
});

test("a card taken back says so in the reader's language and still shows the roll", () => {
  const check = { value: 14, rolls: [7], keptIndex: 0, outcome: "success" };
  const texts = (props: object) => {
    act(() => root.render(<CheckRoll props={{ ...check, ...props }} messageId={1} channelId={1} />));
    const checkText = container.textContent;
    act(() => root.render(<DiceRoll props={{ ...roll("2d6+1", alternating()), ...props }} messageId={1} channelId={1} />));
    return [checkText, container.textContent];
  };
  const plain = texts({});
  expect(texts({ takenBack: true })).toEqual(plain.map((text) => `Taken back${text}`));
  act(() => setUserData({ language: "de" }));
  expect(texts({ takenBack: true })[1]).toStartWith("Zurückgenommen");
  act(() => resetUserData());
});
