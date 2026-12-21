// Deep import, as on the pages: the ui barrel breaks the type check.
import { Button } from "@sharkord/ui/src/components/button";
import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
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

type ToggleButtonProps = { pressed: boolean; busy: boolean; onClick: () => void; children: ReactNode };

/** A button that is on or off and fills its cell; locked with aria-disabled, so it keeps the focus. */
export function ToggleButton({ pressed, busy, onClick, children }: ToggleButtonProps) {
  return (
    <Button
      size="sm"
      variant={pressed ? "default" : "outline"}
      aria-pressed={pressed}
      aria-disabled={busy || undefined}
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

/** One of a few options in the host's tab look, keyed as a radio group: only the chosen one is in the tab order, arrows move and choose, Space chooses. */
export function SegmentedChoice<T extends string>({ options, value, onChange, label, labelledBy, disabled }: SegmentedChoiceProps<T>) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const chosen = options.findIndex((option) => option.value === value);
  // With an unknown value nothing is chosen, and Tab still reaches the first option.
  const reachable = Math.max(0, chosen);
  const choose = (index: number) => {
    const next = (index + options.length) % options.length;
    onChange(options[next]!.value);
    buttons.current[next]?.focus();
  };
  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const step = event.key === " " ? 0 : STEP_OF_KEY[event.key];
    if (step === undefined) return;
    event.preventDefault();
    choose(index + step);
  };
  return (
    <div role="radiogroup" aria-label={label} aria-labelledby={labelledBy} className={SEGMENTS_CLASS}>
      {options.map((option, index) => (
        <button
          key={option.value}
          ref={(button) => {
            buttons.current[index] = button;
          }}
          type="button"
          role="radio"
          disabled={disabled}
          aria-checked={index === chosen}
          data-state={index === chosen ? "active" : "inactive"}
          tabIndex={index === reachable ? 0 : -1}
          aria-label={option.ariaLabel}
          lang={option.lang}
          className={SEGMENT_CLASS}
          style={{ height: "100%" }}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => onKeyDown(event, index)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
