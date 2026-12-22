import { createContext, Fragment, useContext, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Character, CharacterPatch } from "../../contract";
import { useTexts } from "../language";

/** Messages by field path, as in "hp.max" or "skills[2].name". */
export type FieldErrors = Record<string, string>;

/** Props every sheet block takes; a block renders from them alone and calls no action. */
export type SheetBlockProps = {
  character: Character;
  /** gets a patch in the server's merge rules; lists come whole */
  onChange: (patch: CharacterPatch) => void;
  errors?: FieldErrors;
};

type Scope = { idBase: string; headingId: string; errors: FieldErrors };
const ScopeContext = createContext<Scope>({ idBase: "", headingId: "", errors: {} });

/** Where fields sit: in a wrapping row, stacked in a tile, or in a table cell under a column header. */
type FieldLayout = "row" | "tile" | "table";
const LayoutContext = createContext<FieldLayout>("row");

// Taken from the host's Label, Input, Textarea and Button (@sharkord/ui): the host's CSS has
// only the classes that occur in its ui sources, and a focus ring needs a class.
export const LABEL_CLASS = "text-sm leading-none font-medium";
const SR_ONLY_CLASS = "sr-only";
const CONTROL_CLASS =
  "placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 border-input w-full min-w-0 rounded-md border bg-transparent px-3 text-base shadow-xs transition-[color,box-shadow] outline-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive";
export const INPUT_CLASS = `${CONTROL_CLASS} h-9 py-1`;
export const TEXTAREA_CLASS = `${CONTROL_CLASS} min-h-16 py-2`;
const ERROR_CLASS = "text-sm text-destructive";
const BUTTON_CLASS =
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 shrink-0 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] h-8 px-3";
const OUTLINE_BUTTON_CLASS = `${BUTTON_CLASS} border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50`;
const GHOST_BUTTON_CLASS = `${BUTTON_CLASS} hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50`;

const LABEL_HEIGHT = 14;
const LABEL_GAP = 6;
const CONTROL_HEIGHT = 36;

const sectionStyle: CSSProperties = {
  border: "1px solid var(--border)",
  borderRadius: 8,
  padding: 12,
  display: "flex",
  flexDirection: "column",
  gap: 8,
};
// Top-aligned, so an error line below one field moves no other field of the row.
export const rowStyle: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-start" };
const fieldStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: LABEL_GAP, maxWidth: "100%" };
/** Puts something without a label above it level with the controls of a row. */
export const controlLineStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  height: CONTROL_HEIGHT,
  marginTop: LABEL_HEIGHT + LABEL_GAP,
};
// Width 0 with a minimum of 100%: the message wraps within the field instead of widening it.
const errorStyle: CSSProperties = { margin: 0, width: 0, minWidth: "100%" };
const lockedStyle: CSSProperties = { opacity: 0.5 };
export const buttonStyle: CSSProperties = { alignSelf: "flex-start" };

/** Only a row has labels above its controls for a control line to be level with. */
function useControlLineStyle(): CSSProperties {
  return useContext(LayoutContext) === "row" ? controlLineStyle : { ...controlLineStyle, marginTop: 0 };
}

/** In a table the column header names the field visibly; its own label stays for screen readers. */
const useLabelClass = () => (useContext(LayoutContext) === "table" ? SR_ONLY_CLASS : LABEL_CLASS);

/** One block's frame; its fields get ids unique to this block. */
export function Section({ title, props, children }: { title: string; props: SheetBlockProps; children: ReactNode }) {
  const idBase = useId();
  const headingId = `${idBase}heading`;
  const scope = { idBase, headingId, errors: props.errors ?? {} };
  return (
    <ScopeContext value={scope}>
      <section aria-labelledby={headingId} style={sectionStyle}>
        <h2 id={headingId} style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>
          {title}
        </h2>
        {children}
      </section>
    </ScopeContext>
  );
}

type ControlProps = {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
  "aria-readonly"?: true;
  readOnly: boolean;
  /** dims a locked control */
  style?: CSSProperties;
};

/** The control's id and state, and its error message linked to it by id. */
function useControl(path: string, locked = false): { control: ControlProps; message: ReactNode } {
  const { idBase, errors } = useContext(ScopeContext);
  const id = `${idBase}${path}`;
  const error = errors[path];
  const errorId = `${id}-error`;
  const control: ControlProps = {
    id,
    "aria-invalid": error === undefined ? undefined : true,
    "aria-describedby": error === undefined ? undefined : errorId,
    "aria-readonly": locked ? true : undefined,
    readOnly: locked,
    style: locked ? lockedStyle : undefined,
  };
  const message =
    error === undefined ? null : (
      <p id={errorId} className={ERROR_CLASS} style={errorStyle}>
        {error}
      </p>
    );
  return { control, message };
}

type FieldProps = { path: string; label: string; locked?: boolean; grow?: boolean; children: (control: ControlProps) => ReactNode };

/** Label above the control, the field's error below it. */
function Field({ path, label, locked, grow, children }: FieldProps) {
  const { control, message } = useControl(path, locked);
  return (
    <div style={grow ? { ...fieldStyle, flexGrow: 1 } : fieldStyle}>
      <label htmlFor={control.id} className={useLabelClass()}>
        {label}
      </label>
      {children(control)}
      {message}
    </div>
  );
}

type TextFieldProps = { path: string; label: string; value: string; maxLength: number; onChange: (value: string) => void };

type SingleLineProps = TextFieldProps & {
  width?: number;
  /** offered by the browser while typing; any other text stays as good */
  suggestions?: readonly string[];
};

export function TextField({ path, label, value, maxLength, onChange, width = 160, suggestions }: SingleLineProps) {
  const fillsCell = useContext(LayoutContext) === "table";
  return (
    <Field path={path} label={label} grow={fillsCell}>
      {(control) => (
        <>
          <input
            {...control}
            type="text"
            value={value}
            maxLength={maxLength}
            list={suggestions && suggestionsId(control.id)}
            className={INPUT_CLASS}
            style={{ ...(suggestions && nativeDarkStyle), ...control.style, width: fillsCell ? "100%" : width, maxWidth: "100%" }}
            onChange={(event) => onChange(event.currentTarget.value)}
          />
          {suggestions && <Suggestions id={suggestionsId(control.id)} names={suggestions} />}
        </>
      )}
    </Field>
  );
}

const suggestionsId = (controlId: string) => `${controlId}-suggestions`;

// No label or text on an option: Firefox shows a label instead of the value.
function Suggestions({ id, names }: { id: string; names: readonly string[] }) {
  return (
    <datalist id={id}>
      {names.map((name) => (
        <option key={name} value={name} />
      ))}
    </datalist>
  );
}

/** A multi-line field named by its section's heading, for a block that holds nothing else. */
export function TextAreaField({ path, value, maxLength, onChange }: Omit<TextFieldProps, "label">) {
  const { headingId } = useContext(ScopeContext);
  const { control, message } = useControl(path);
  return (
    <div style={fieldStyle}>
      <textarea
        {...control}
        aria-labelledby={headingId}
        value={value}
        maxLength={maxLength}
        rows={8}
        className={TEXTAREA_CLASS}
        style={{ ...control.style, resize: "vertical" }}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      {message}
    </div>
  );
}

type NumberFieldProps = { path: string; label: string; value: number; min: number; max: number; readOnly?: boolean; onChange: (value: number) => void };

// An empty field sends NaN, which the server rejects at the field like any other bad number.
export function NumberField({ path, label, value, min, max, readOnly = false, onChange }: NumberFieldProps) {
  return (
    <Field path={path} label={label} locked={readOnly}>
      {(control) => (
        <input
          {...control}
          type="number"
          value={Number.isNaN(value) ? "" : value}
          min={min}
          max={max}
          step={1}
          className={INPUT_CLASS}
          style={{ ...control.style, width: 88 }}
          onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        />
      )}
    </Field>
  );
}

// Native controls draw in the page's color scheme, which the host leaves at light.
// Chromium paints a select's list in the background of the select, over white: the host's translucent one would leave light text on white.
export const nativeDarkStyle: CSSProperties = { colorScheme: "dark", accentColor: "var(--primary)", backgroundColor: "var(--background)" };

export function CheckField({ path, label, checked, onChange }: { path: string; label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  const { control, message } = useControl(path);
  // A checkbox has no read-only state, and nothing locks one.
  const { readOnly: _, ...attributes } = control;
  return (
    <div style={fieldStyle}>
      <div style={useControlLineStyle()}>
        <input
          {...attributes}
          type="checkbox"
          checked={checked}
          style={{ ...nativeDarkStyle, ...control.style, width: 16, height: 16, margin: 0 }}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
        <label htmlFor={control.id} className={useLabelClass()}>
          {label}
        </label>
      </div>
      {message}
    </div>
  );
}

type SelectFieldProps<T extends string> = {
  path: string;
  label: string;
  value: T;
  options: readonly T[];
  /** what an option shows; the option's value is what is sent */
  textOf: (option: T) => string;
  onChange: (value: T) => void;
};

export function SelectField<T extends string>({ path, label, value, options, textOf, onChange }: SelectFieldProps<T>) {
  return (
    <Field path={path} label={label}>
      {({ readOnly: _, ...control }) => (
        <select
          {...control}
          value={value}
          className={INPUT_CLASS}
          style={{ ...nativeDarkStyle, ...control.style, width: "auto" }}
          onChange={(event) => onChange(event.currentTarget.value as T)}
        >
          {options.map((option) => (
            <option key={option} value={option}>
              {textOf(option)}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** A button in the host's outline look. */
export function SheetButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className={OUTLINE_BUTTON_CLASS} style={buttonStyle} onClick={onClick}>
      {label}
    </button>
  );
}

/** A quiet "Remove" level with its row's controls; the label names the row for screen readers. */
export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  const lineStyle = useControlLineStyle();
  const t = useTexts();
  return (
    <div style={lineStyle}>
      <button type="button" aria-label={label} className={GHOST_BUTTON_CLASS} onClick={onClick}>
        {t.sheet.remove}
      </button>
    </div>
  );
}

/** Text level with the controls beside it. */
export function ControlText({ children }: { children: ReactNode }) {
  return <span style={{ ...useControlLineStyle(), fontSize: 13 }}>{children}</span>;
}

const TILE_MIN_WIDTH = 120;
const TILE_GAP = 8;
// Three tiles to a line while three fit their minimum width, fewer below that.
const tilesStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, max(${TILE_MIN_WIDTH}px, (100% - ${2 * TILE_GAP}px) / 3)), 1fr))`,
  columnGap: TILE_GAP,
  rowGap: 12,
};
const tileStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, minWidth: 0 };

/** Each entry as a tile of fields stacked under their labels. */
export function SheetTiles({ tiles }: { tiles: ReactNode[] }) {
  return (
    <LayoutContext value="tile">
      <div style={tilesStyle}>
        {tiles.map((tile, index) => (
          <div key={index} style={tileStyle}>
            {tile}
          </div>
        ))}
      </div>
    </LayoutContext>
  );
}

type TableColumn = { header: string; width: number; grow?: boolean };
type TableRow = { cells: ReactNode[]; removeLabel: string; onRemove: () => void };

const CELL_GAP = 8;
const REMOVE_WIDTH = 80;
const tableStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 8 };
const cellStyle: CSSProperties = { display: "flex", gap: CELL_GAP, minWidth: 0 };
const cardStyle: CSSProperties = { ...rowStyle, border: "1px solid var(--border)", borderRadius: 6, padding: 8 };

/** The grid tracks of a table, its remove column included, and the width they need at least. */
function gridOf(columns: readonly TableColumn[]) {
  const tracks = columns.map(({ width, grow }) => (grow ? `minmax(${width}px, 1fr)` : `${width}px`));
  const widths = columns.map(({ width }) => width);
  tracks.push(`${REMOVE_WIDTH}px`);
  widths.push(REMOVE_WIDTH);
  const minWidth = widths.reduce((sum, width) => sum + width, CELL_GAP * (widths.length - 1));
  return { gridTemplateColumns: tracks.join(" "), minWidth };
}

/** Whether the element is at least minWidth wide, kept current as its container resizes. */
export function useFitsWidth(minWidth: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current!;
    // Measured before the first paint too, so a wide container never shows cards first. The box keeps
    // the fraction of a pixel that the observer reports; clientWidth would round it.
    setFits(element.getBoundingClientRect().width >= minWidth);
    const observer = new ResizeObserver(([entry]) => setFits(entry!.contentRect.width >= minWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, [minWidth]);
  return [ref, fits] as const;
}

type TableProps = { label: string; columns: readonly TableColumn[]; rows: readonly TableRow[] };

/** A header row and a row per entry while the table fits its container's width, a card per entry otherwise. */
export function SheetTable({ label, columns, rows }: TableProps) {
  const { gridTemplateColumns, minWidth } = gridOf(columns);
  const [ref, fits] = useFitsWidth(minWidth);
  const asTable = fits && rows.length > 0;
  return (
    <div ref={ref} role={asTable ? "table" : undefined} aria-label={asTable ? label : undefined} style={tableStyle}>
      {asTable ? <TableRows columns={columns} rows={rows} gridTemplateColumns={gridTemplateColumns} /> : <Cards rows={rows} />}
    </div>
  );
}

function TableRows({ columns, rows, gridTemplateColumns }: Omit<TableProps, "label"> & { gridTemplateColumns: string }) {
  const lineStyle: CSSProperties = { display: "grid", gridTemplateColumns, columnGap: CELL_GAP, alignItems: "start" };
  const t = useTexts();
  return (
    <LayoutContext value="table">
      <div role="row" style={lineStyle}>
        {columns.map(({ header }) => (
          <span key={header} role="columnheader" className={LABEL_CLASS}>
            {header}
          </span>
        ))}
        <span role="columnheader" className={SR_ONLY_CLASS}>
          {t.sheet.remove}
        </span>
      </div>
      {rows.map((row, index) => (
        <div key={index} role="row" style={lineStyle}>
          {row.cells.map((cell, cellIndex) => (
            <div key={cellIndex} role="cell" style={cellStyle}>
              {cell}
            </div>
          ))}
          <div role="cell">
            <RemoveButton label={row.removeLabel} onClick={row.onRemove} />
          </div>
        </div>
      ))}
    </LayoutContext>
  );
}

function Cards({ rows }: { rows: readonly TableRow[] }) {
  return rows.map((row, index) => (
    <div key={index} style={cardStyle}>
      {row.cells.map((cell, cellIndex) => (
        <Fragment key={cellIndex}>{cell}</Fragment>
      ))}
      <RemoveButton label={row.removeLabel} onClick={row.onRemove} />
    </div>
  ));
}
