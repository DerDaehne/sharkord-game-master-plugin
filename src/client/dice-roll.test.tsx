import "./test-dom";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { roll } from "../dice/dice";

const { createRoot } = await import("react-dom/client");
const { DiceRoll } = await import("./dice-roll");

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
