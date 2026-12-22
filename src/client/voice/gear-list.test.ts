import { expect, test } from "bun:test";
import { gearRows, withAdded, withoutItem, withQuantity, withRestored, type GearList } from "./gear-list";

const listOf = (...names: string[]): GearList => ({ gear: names.map((name, index) => ({ name, quantity: index + 1 })), removed: [] });
/** the rows as shown, a removed one in brackets */
const shown = (list: GearList) => gearRows(list).map((row) => ("undo" in row ? `(${row.item.name})` : row.item.name)).join(" ");
const undoOf = (list: GearList, name: string) => list.removed.findIndex(({ item }) => item.name === name);

test("removed entries keep their places among the others, whatever the order they went in", () => {
  let list = listOf("A", "B", "C", "D");
  const seen: string[] = [];
  for (const index of [1, 2, 0, 0]) seen.push(shown((list = withoutItem(list, index))));
  expect(seen).toEqual(["A (B) C D", "A (B) C (D)", "(A) (B) C (D)", "(A) (B) (C) (D)"]);
  expect(list.gear).toEqual([]);
});

test.each([["A B C D"], ["D C B A"], ["B D A C"], ["C A D B"]])("removed entries come back to their old places with their quantity when undone in the order %s", (order) => {
  const before = listOf("A", "B", "C", "D");
  let list = before;
  while (list.gear.length > 0) list = withoutItem(list, 0);
  for (const name of order.split(" ")) list = withRestored(list, undoOf(list, name));
  expect(list).toEqual(before);
});

test("a removed entry still comes back once the list was shortened elsewhere, then at its end", () => {
  const { removed } = withoutItem(listOf("A", "B", "C"), 2);
  const shortened = { gear: [{ name: "A", quantity: 1 }], removed };
  expect([shown(shortened), withRestored(shortened, 0)]).toEqual(["A (C)", { gear: [{ name: "A", quantity: 1 }, { name: "C", quantity: 3 }], removed: [] }]);
});

test("a change of quantity and an added entry leave a removed one's place alone", () => {
  const list = withoutItem(listOf("A", "B", "C"), 1);
  expect([shown(withQuantity(list, 1, 9)), shown(withAdded(list, "D"))]).toEqual(["A (B) C", "A (B) C D"]);
  expect(withQuantity(list, 1, 9).gear[1]).toEqual({ name: "C", quantity: 9 });
});

test.each(["Rope & hook", "  rope AND  hook ", "Rope und Hook"])("%p counts one up on the entry of that name, which keeps its spelling", (name) => {
  const list: GearList = { gear: [{ name: "Torch", quantity: 2 }, { name: "Rope and Hook", quantity: 4 }], removed: [] };
  expect(withAdded(list, name).gear).toEqual([{ name: "Torch", quantity: 2 }, { name: "Rope and Hook", quantity: 5 }]);
});

test("a new name goes to the end once, without the spaces around it", () => {
  expect(withAdded(listOf("A"), "  Beer mug ").gear).toEqual([{ name: "A", quantity: 1 }, { name: "Beer mug", quantity: 1 }]);
});
