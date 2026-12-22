// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { useRef, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { Pool } from "../../contract";

const trackStyle: CSSProperties = { height: 6, borderRadius: 999, overflow: "hidden", background: "var(--muted)" };

/** The filled share of a pool as a CSS width with at most two decimals, held to 0–100 %; max is at least 1 by the schema. */
export function meterWidth(pool: Pool): string {
  const percent = Math.round((pool.current / pool.max) * 10000) / 100;
  return `${Math.min(100, Math.max(0, percent))}%`;
}

/** A pool as a bar; the numbers beside it are what a reader sees, the bar says them again to a screen reader. */
export function Meter({ label, pool }: { label: string; pool: Pool }) {
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={pool.max} aria-valuenow={pool.current} style={trackStyle}>
      <span style={{ display: "block", height: "100%", width: meterWidth(pool), background: "var(--primary)" }} />
    </div>
  );
}

/** The value a typed pool text sets, held to 0…max; undefined when it is no whole number or already the saved value. */
export function commitPool(text: string, saved: number, max: number): number | undefined {
  if (!/^-?\d+$/.test(text.trim())) return undefined;
  const value = Math.min(max, Math.max(0, Number(text)));
  return value === saved ? undefined : value;
}

/** Marks a button that saves with one click; see useWaitingClick in ../voice/waiting-click. */
export const SAVES_ATTRIBUTE = "data-saves";

/** What every button that saves has: locked while `busy` with a save, or while its own value has no such step. Never disabled, so it keeps the focus. */
export const saveLock = (busy: boolean, blocked = false) => ({ "aria-disabled": blocked || busy || undefined, [SAVES_ATTRIBUTE]: "" });

type ToggleButtonProps = { pressed: boolean; busy: boolean; onClick: () => void; children: ReactNode };

/** A button that is on or off and fills its cell; locked with aria-disabled, so it keeps the focus. */
export function ToggleButton({ pressed, busy, onClick, children }: ToggleButtonProps) {
  return (
    <Button
      size="sm"
      variant={pressed ? "default" : "outline"}
      aria-pressed={pressed}
      {...saveLock(busy)}
      style={{ width: "100%" }}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

/** What an ability's WP cost text asks for: whole points from 1 to spend, "passive" for nothing or 0, else the trimmed text. */
export function wpCostOf(text: string): number | "passive" | string {
  const cost = text.trim();
  if (cost === "") return "passive";
  // ASCII digits only: a full-width digit or a sign is a word the table settles.
  const points = /^\d+$/.test(cost) ? Number(cost) : undefined;
  if (points === undefined || !Number.isSafeInteger(points)) return cost;
  return points === 0 ? "passive" : points;
}

// The host's TabsList and TabsTrigger classes; the trigger's height and svg rules are left out, as nothing here holds an icon.
const SEGMENTS_CLASS =
  "bg-muted text-muted-foreground inline-flex h-9 w-fit max-w-full items-center justify-center-safe overflow-x-auto rounded-lg [scrollbar-width:none] p-[3px]";
// The class above asks for the same, but the host's CSS does not carry it out: a classic scrollbar would cut into the buttons.
const segmentsStyle: CSSProperties = { scrollbarWidth: "none" };
const SEGMENT_CLASS =
  "data-[state=active]:bg-background dark:data-[state=active]:text-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-ring dark:data-[state=active]:border-input dark:data-[state=active]:bg-input/30 text-foreground dark:text-muted-foreground inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-sm font-medium whitespace-nowrap transition-[color,box-shadow] focus-visible:ring-[3px] focus-visible:outline-1 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:shadow-sm";
const STEP_OF_KEY: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export type SegmentOption<T extends string> = { value: T; label: string; ariaLabel?: string; lang?: string };
type SegmentedChoiceProps<T extends string> = {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** the group's name; or `labelledBy`, the id of a visible line that names it */
  label?: string;
  labelledBy?: string;
  /** nothing can be chosen for now, and Tab passes the group by */
  disabled?: boolean;
};

/** What each button in a row of options does: only the chosen one is in the tab order, arrows move and choose, Space chooses. */
function useOneOf<T extends string>(options: readonly SegmentOption<T>[], value: T, onChange: (value: T) => void, focus = (button: HTMLElement) => button.focus()) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const chosen = options.findIndex((option) => option.value === value);
  // With an unknown value nothing is chosen, and Tab still reaches the first option.
  const reachable = Math.max(0, chosen);
  const choose = (index: number) => {
    const next = (index + options.length) % options.length;
    onChange(options[next]!.value);
    const button = buttons.current[next];
    if (button) focus(button);
  };
  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const step = event.key === " " ? 0 : STEP_OF_KEY[event.key];
    if (step === undefined) return;
    event.preventDefault();
    choose(index + step);
  };
  const buttonProps = (index: number) => ({
    ref: (button: HTMLButtonElement | null) => {
      buttons.current[index] = button;
    },
    type: "button" as const,
    "data-state": index === chosen ? "active" : "inactive",
    tabIndex: index === reachable ? 0 : -1,
    className: SEGMENT_CLASS,
    onKeyDown: (event: KeyboardEvent) => onKeyDown(event, index),
  });
  return { chosen, buttonProps };
}

/** One of a few options in the host's tab look, keyed as a radio group. */
export function SegmentedChoice<T extends string>({ options, value, onChange, label, labelledBy, disabled }: SegmentedChoiceProps<T>) {
  const { chosen, buttonProps } = useOneOf(options, value, onChange);
  return (
    <div role="radiogroup" aria-label={label} aria-labelledby={labelledBy} className={SEGMENTS_CLASS} style={segmentsStyle}>
      {options.map((option, index) => (
        <button
          key={option.value}
          {...buttonProps(index)}
          role="radio"
          disabled={disabled}
          aria-checked={index === chosen}
          aria-label={option.ariaLabel}
          lang={option.lang}
          style={{ height: "100%" }}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Focuses a tab without moving what scrolls around its list; a list too narrow for all its tabs scrolls sideways to it. */
function focusTab(tab: HTMLElement) {
  tab.focus({ preventScroll: true });
  const list = tab.parentElement!;
  const [inner, outer] = [tab.getBoundingClientRect(), list.getBoundingClientRect()];
  if (inner.left < outer.left) list.scrollLeft -= outer.left - inner.left;
  if (inner.right > outer.right) list.scrollLeft += inner.right - outer.right;
}

export const tabId = (panelId: string, value: string) => `${panelId}-${value}`;

// Both lines fit the tab's height, and the mark reaches into the padding, so the row stays as high and as wide as without it.
const markedTabStyle: CSSProperties = { flexDirection: "column", gap: 0, paddingTop: 0, paddingBottom: 0, lineHeight: "14px" };
const markStyle: CSSProperties = { margin: "0 -10px", padding: "0 4px", borderRadius: 999, background: "var(--primary)", color: "var(--primary-foreground)", fontSize: 11, lineHeight: "13px", fontWeight: 600 };

type TabOption<T extends string> = SegmentOption<T> & { /** a word below the label */ mark?: string };
type TabListProps<T extends string> = { tabs: readonly TabOption<T>[]; value: T; onChange: (value: T) => void; label: string; /** the one panel all tabs fill */ panelId: string };

/** Tabs over the whole width in the look and with the keys of SegmentedChoice. A click on the chosen tab counts too. */
export function TabList<T extends string>({ tabs, value, onChange, label, panelId }: TabListProps<T>) {
  const { chosen, buttonProps } = useOneOf(tabs, value, onChange, focusTab);
  // Safari does not focus a clicked button by itself.
  const onClick = (event: MouseEvent<HTMLElement>, tab: T) => {
    focusTab(event.currentTarget);
    onChange(tab);
  };
  return (
    <div role="tablist" aria-label={label} className={SEGMENTS_CLASS} style={{ ...segmentsStyle, width: "100%" }}>
      {tabs.map((tab, index) => (
        <button
          key={tab.value}
          {...buttonProps(index)}
          id={tabId(panelId, tab.value)}
          role="tab"
          aria-selected={index === chosen}
          aria-controls={panelId}
          style={{ height: "100%", ...(tab.mark && markedTabStyle) }}
          onClick={(event) => onClick(event, tab.value)}
        >
          {tab.label}
          {tab.mark && (
            <>
              {" "}
              <span style={markStyle}>{tab.mark}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}
