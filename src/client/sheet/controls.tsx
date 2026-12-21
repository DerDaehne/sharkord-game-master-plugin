import type { CSSProperties } from "react";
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
