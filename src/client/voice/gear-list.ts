import { normalizeName } from "../../content";
import type { GearItem } from "../../contract";

/** An entry taken off the list whose place is kept: it stood before the entry now at `at`. */
export type Removed = { item: GearItem; at: number };
/** The saved list and the kept places, these in the order they are shown. */
export type GearList = { gear: GearItem[]; removed: Removed[] };
export type GearRow = { item: GearItem } & ({ index: number } | { undo: number });

/** Every row in the order shown: an entry with its index in the list, a kept place with its index among those. */
export function gearRows({ gear, removed }: GearList): GearRow[] {
  const kept = removed.map(({ item, at }, undo) => ({ row: { item, undo }, at }));
  const rows: GearRow[] = gear.flatMap((item, index) => [...kept.filter(({ at }) => at === index).map(({ row }) => row), { item, index }]);
  // A list shortened elsewhere leaves a place past its end.
  return [...rows, ...kept.filter(({ at }) => at >= gear.length).map(({ row }) => row)];
}

export function withQuantity({ gear, removed }: GearList, index: number, quantity: number): GearList {
  return { gear: gear.with(index, { ...gear[index]!, quantity }), removed };
}

export function withoutItem({ gear, removed }: GearList, index: number): GearList {
  const before = removed.filter(({ at }) => at <= index);
  const after = removed.filter(({ at }) => at > index).map((place) => ({ ...place, at: place.at - 1 }));
  return { gear: gear.toSpliced(index, 1), removed: [...before, { item: gear[index]!, at: index }, ...after] };
}

export function withRestored({ gear, removed }: GearList, undo: number): GearList {
  const { item, at } = removed[undo]!;
  const after = removed.slice(undo + 1).map((place) => ({ ...place, at: place.at + 1 }));
  return { gear: gear.toSpliced(at, 0, item), removed: [...removed.slice(0, undo), ...after] };
}

/** One more of the entry of that name in any spelling, else a new entry at the end. */
export function withAdded(list: GearList, name: string): GearList {
  const wanted = normalizeName(name);
  const index = list.gear.findIndex((item) => normalizeName(item.name) === wanted);
  if (index >= 0) return withQuantity(list, index, list.gear[index]!.quantity + 1);
  return { ...list, gear: [...list.gear, { name: name.trim(), quantity: 1 }] };
}

export const sameGear = (a: readonly GearItem[], b: readonly GearItem[]) =>
  a.length === b.length && a.every(({ name, quantity }, index) => name === b[index]!.name && quantity === b[index]!.quantity);
