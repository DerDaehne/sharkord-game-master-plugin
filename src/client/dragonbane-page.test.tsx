import "./test-dom";
import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { act, type ComponentProps, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { CharacterView } from "../contract";
import { sampleCharacter } from "./sample-character";
import { installSdkMock, sdk } from "./sdk-mock";

// The page runs on the real store with a stand-in SDK, and on ui components of plain
// elements: the real ones need the host (the ui components bring their own React copy).
installSdkMock();
mock.module("@sharkord/ui/src/components/button", () => ({
  Button: ({ variant: _variant, ...props }: ComponentProps<"button"> & { variant?: string }) => <button {...props} />,
}));
mock.module("@sharkord/ui/src/components/input", () => ({
  Input: ({ onEnter: _onEnter, ...props }: ComponentProps<"input"> & { onEnter?: () => void }) => <input {...props} />,
}));
const passThrough = ({ children }: { children?: ReactNode }) => <>{children}</>;
mock.module("@sharkord/ui/src/components/alert-dialog", () => ({
  AlertDialog: passThrough,
  AlertDialogTrigger: passThrough,
  AlertDialogContent: passThrough,
  AlertDialogHeader: passThrough,
  AlertDialogFooter: passThrough,
  AlertDialogTitle: passThrough,
  AlertDialogDescription: passThrough,
  AlertDialogCancel: (props: ComponentProps<"button">) => <button {...props} />,
  AlertDialogAction: (props: ComponentProps<"button">) => <button data-confirm {...props} />,
}));

const { createRoot } = await import("react-dom/client");
const { DragonbanePage } = await import("./dragonbane-page");

const asta = sampleCharacter({ active: true });
const brann = sampleCharacter({ id: "7:00000000-0000-4000-8000-000000000002", name: "Brann", active: false });

let root: Root | undefined;
let container: HTMLElement;

beforeEach(() => {
  sdk.calls = [];
  sdk.answers = {};
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

async function mount(characters: CharacterView[]) {
  root = createRoot(container);
  act(() => root!.render(<DragonbanePage />));
  await act(async () => sdk.resolveList(characters));
}
const reject = (action: string, message: string) => (sdk.answers[action] = () => Promise.reject(new Error(message)));

const button = (text: string) => Array.from(container.querySelectorAll("button")).find((candidate) => candidate.textContent === text)!;
const field = (text: string) => {
  const label = Array.from(container.querySelectorAll("label")).find((candidate) => candidate.textContent === text);
  return document.getElementById(label!.htmlFor) as HTMLInputElement;
};
const click = (target: HTMLElement) => act(async () => target.click());

function typeInto(input: HTMLInputElement, value: string) {
  // React tracks the value it set; the prototype's setter bypasses that, as typing does.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  act(() => input.dispatchEvent(new Event("input", { bubbles: true })));
}

test("a character deleted elsewhere is reported instead of silently showing another one", async () => {
  await mount([asta, brann]);
  expect(container.querySelector("h2")?.textContent).toBe("Asta");
  act(() => sdk.push({ type: "characterDeleted", characterId: asta.id }));
  expect(container.textContent).toContain("Character deleted");
  expect(container.querySelector("h2")).toBeNull();
});

test("a rejected save shows the message without its prefix at the field and not above the sheet", async () => {
  reject("char.update", "hp.max: must be a whole number from 1 to 30");
  await mount([asta]);
  typeInto(field("HP max"), "99");
  await click(button("Save"));
  const max = field("HP max");
  expect(max.getAttribute("aria-invalid")).toBe("true");
  expect(document.getElementById(max.getAttribute("aria-describedby")!)?.textContent).toBe("must be a whole number from 1 to 30");
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

test("a rejection of a skill that is not saved yet lands at that skill's field", async () => {
  reject("char.update", "skills[1].name: must not be empty");
  await mount([asta]);
  await click(button("Add skill"));
  await click(button("Save"));
  const names = Array.from(container.querySelectorAll("label"))
    .filter((label) => label.textContent === "Skill")
    .map((label) => document.getElementById(label.htmlFor)!);
  expect(names).toHaveLength(2);
  expect(names[1]!.getAttribute("aria-invalid")).toBe("true");
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

test("a rejection that names no field shows above the sheet", async () => {
  reject("char.update", "access: not your character");
  await mount([asta]);
  typeInto(field("HP max"), "12");
  await click(button("Save"));
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("access: not your character");
});

test("after setting a character active the focus is on its heading, not lost", async () => {
  await mount([brann]);
  const trigger = button("Set as active");
  trigger.focus();
  expect(document.activeElement).toBe(trigger);
  await click(trigger);
  expect(sdk.calls).toContain("char.setActive");
  expect(document.activeElement).toBe(container.querySelector("h2"));
});

test("after deleting a character the focus is on the page heading, not lost", async () => {
  await mount([asta, brann]);
  const confirm = container.querySelector<HTMLButtonElement>("button[data-confirm]")!;
  confirm.focus();
  await click(confirm);
  expect(sdk.calls).toContain("char.delete");
  expect(document.activeElement).toBe(container.querySelector("h1"));
});
