// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { useId, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import { GEAR, findGear } from "../../content";
import type { CharacterPatch, CharacterView } from "../../contract";
import { useLanguage, useTexts } from "../language";
import { cardTitle } from "../sheet/card";
import { suggestedNames } from "../sheet/catalog-name";
import { saveLock } from "../sheet/controls";
import { LABEL_CLASS, TextField } from "../sheet/fields";
import { gearRows, sameGear, withAdded, withoutItem, withQuantity, withRestored, type GearList, type GearRow } from "./gear-list";
import { CardButton, entryKeys, lineStyle, ListSection, mutedStyle, type ActiveProps } from "./parts";
import { ignoreRepeat } from "./rolls";
import type { TabProps } from "./tabs";
import { DRAFT_ATTRIBUTE, PoolInput, StepButton } from "./value-field";

const COINS = ["gold", "silver", "copper"] as const;
const MAX_COINS = 99_999;
const MAX_QUANTITY = 999;
const MAX_NAME = 60;
const GEAR_CATALOG = { entries: GEAR, find: findGear };

const listStyle: CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 };
const coinLabelStyle: CSSProperties = { minWidth: 56 };
// On a narrow sheet the buttons take a line of their own, below the whole name.
const rowStyle: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 8, fontSize: 14 };
const nameStyle: CSSProperties = { position: "relative", flex: "1 1 8rem", minWidth: 0, overflowWrap: "anywhere" };
const controlsStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 4, marginLeft: "auto" };
const stepperStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 4 };
const quantityStyle: CSSProperties = { minWidth: 28, textAlign: "center", fontVariantNumeric: "tabular-nums" };
// Room for "Remove" and "Undo" in either language, so one taking the other's place moves nothing.
const removeStyle: CSSProperties = { width: 100 };
const cardPlaceStyle: CSSProperties = { width: 36 };
const hiddenStyle: CSSProperties = { visibility: "hidden" };
// Over the hidden name, which keeps the row as high as it was; a long name is cut, never the word after it.
const removedStyle: CSSProperties = { ...mutedStyle, position: "absolute", inset: 0, display: "flex", gap: 4, whiteSpace: "nowrap" };
const cutStyle: CSSProperties = { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" };
const addStyle: CSSProperties = { ...lineStyle, alignItems: "flex-end" };

export type GearChanges = ReturnType<typeof useGearChanges>;

/** The gear and coins with what changes them. It outlives the tab's content, which an open card takes away, so a removed entry can still come back after one. */
export function useGearChanges(character: CharacterView, busy: boolean, onSet: ActiveProps["onSet"]) {
  const [removed, setRemoved] = useState<GearList["removed"]>([]);
  /** a list on its way; its places show as soon as its entries do, whether the push or the answer brings them */
  const [sent, setSent] = useState<GearList>();
  const [said, setSaid] = useState("");
  const list = sent && sameGear(sent.gear, character.gear) ? sent : { gear: character.gear, removed };

  const save = async (patch: CharacterPatch, expected: CharacterPatch, news: string) => {
    const saved = Boolean(await onSet(patch, expected));
    if (saved) setSaid(news);
    return saved;
  };
  /** Says whether it was saved; one list at a time, as the next one builds on its answer. */
  const change = async (next: GearList, news: string) => {
    if (busy) return false;
    setSent(next);
    const saved = await save({ gear: next.gear }, { gear: character.gear }, news);
    if (saved) setRemoved(next.removed);
    setSent(undefined);
    return saved;
  };
  /** Lets go of the removed entries. */
  const forget = () => {
    setRemoved([]);
    setSaid("");
  };
  return { list, said, save, change, forget };
}

/** Coins, then what the character carries, each changed and saved with one click. */
export function GearTab({ character, gear, busy }: TabProps) {
  const t = useTexts();
  const rows = gearRows(gear.list);
  const keys = entryKeys(rows.map(({ item }) => item));
  return (
    <>
      <ListSection title={t.sheet.coins} cards={[]}>
        {COINS.map((coin) => (
          <CoinRow key={coin} coin={coin} count={character.coins[coin]} busy={busy} save={gear.save} />
        ))}
      </ListSection>
      <ListSection title={t.voice.items} cards={["item"]}>
        {rows.length === 0 && <p style={{ margin: 0 }}>{t.voice.noGear}</p>}
        <ul style={listStyle}>
          {/* Entries and kept places in one count: a removed entry's row stays, and with it the focus on its button. */}
          {rows.map((row, place) => (
            <ItemRow key={keys[place]} row={row} gear={gear} busy={busy} />
          ))}
        </ul>
        <AddItem gear={gear} busy={busy} />
      </ListSection>
      <span aria-live="polite" className="sr-only">
        {gear.said}
      </span>
    </>
  );
}

type CoinRowProps = { coin: (typeof COINS)[number]; count: number; busy: boolean; save: GearChanges["save"] };

function CoinRow({ coin, count, busy, save }: CoinRowProps) {
  const id = useId();
  const label = useTexts().coins[coin];
  const set = (next: number, over = count) => save({ coins: { [coin]: next } }, { coins: { [coin]: over } }, `${label}: ${next}`);
  return (
    <div style={lineStyle}>
      <label htmlFor={id} className={LABEL_CLASS} style={coinLabelStyle}>
        {label}
      </label>
      <StepButton name={`${label} −1`} text="−1" blocked={count <= 0} busy={busy} onClick={() => busy || set(count - 1)} />
      <PoolInput id={id} pool={{ current: count, max: MAX_COINS }} onSet={set} />
      <StepButton name={`${label} +1`} text="+1" blocked={count >= MAX_COINS} busy={busy} onClick={() => busy || set(count + 1)} />
    </div>
  );
}

function ItemRow({ row, gear, busy }: { row: GearRow; gear: GearChanges; busy: boolean }) {
  const t = useTexts();
  const { quantity } = row.item;
  const name = cardTitle(t, "item", row.item.name);
  const counted = (count: number) => `${name}: ${count}`;
  const removed = "undo" in row;
  const step = (next: number) => removed || gear.change(withQuantity(gear.list, row.index, next), counted(next));
  const removeOrUndo = (event: MouseEvent) => {
    // The second click of a double click would take the first one back.
    if (event.detail > 1) return;
    if (removed) void gear.change(withRestored(gear.list, row.undo), counted(quantity));
    else void gear.change(withoutItem(gear.list, row.index), `${name} ${t.voice.removed}`);
  };
  return (
    <li style={rowStyle}>
      <span style={nameStyle}>
        <span style={removed ? hiddenStyle : undefined}>{name}</span>
        {removed && (
          <span style={removedStyle}>
            <span style={cutStyle}>{name}</span> <span>{t.voice.removed}</span>
          </span>
        )}
      </span>
      <span style={controlsStyle}>
        <span style={removed ? { ...stepperStyle, ...hiddenStyle } : stepperStyle}>
          <StepButton name={`${name} −1`} text="−1" blocked={quantity <= 1} busy={busy} onClick={() => step(quantity - 1)} />
          <span style={quantityStyle}>{quantity}</span>
          <StepButton name={`${name} +1`} text="+1" blocked={quantity >= MAX_QUANTITY} busy={busy} onClick={() => step(quantity + 1)} />
        </span>
        <Button
          variant="ghost"
          size="sm"
          aria-label={removed ? t.voice.undoRemoved(name) : t.voice.removeNamed(name)}
          {...saveLock(busy)}
          style={removeStyle}
          // Remove and Undo take turns on this button, so a held key would leave either.
          onKeyDown={ignoreRepeat}
          onClick={removeOrUndo}
        >
          {removed ? t.voice.undo : t.sheet.remove}
        </Button>
        {removed ? <span style={cardPlaceStyle} /> : <CardButton kind="item" index={row.index} name={row.item.name} />}
      </span>
    </li>
  );
}

/** A name to type or pick; the field empties once the server took it and keeps the focus for the next one. */
function AddItem({ gear, busy }: { gear: GearChanges; busy: boolean }) {
  const { language, texts: t } = useLanguage();
  const [text, setText] = useState("");
  const path = useId();
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const [form, focused] = [event.currentTarget, document.activeElement];
    // A click that waited for a typed number comes late: whoever went on to another control stays there.
    if (!focused || focused.contains(form) || form.contains(focused)) form.querySelector("input")!.focus();
    if (text.trim() === "") return;
    const next = withAdded(gear.list, text);
    const added = next.gear.find((item, index) => item !== gear.list.gear[index])!;
    // What was typed since then stays.
    if (await gear.change(next, `${added.name}: ${added.quantity}`)) setText((current) => (current === text ? "" : current));
  };
  // Escape takes a typed name back before it closes the sheet, as over a number.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") setText("");
  };
  return (
    <form style={addStyle} onSubmit={submit} onKeyDown={onKeyDown} {...(text !== "" && { [DRAFT_ATTRIBUTE]: "" })}>
      <TextField
        path={path}
        label={t.sheet.addItem}
        value={text}
        maxLength={MAX_NAME}
        width={220}
        suggestions={suggestedNames(GEAR_CATALOG, [{ name: text }], 0, language)}
        onChange={setText}
      />
      <Button type="submit" value={text} variant="outline" style={{ height: 36 }} {...saveLock(busy)}>
        {t.voice.add}
      </Button>
    </form>
  );
}
