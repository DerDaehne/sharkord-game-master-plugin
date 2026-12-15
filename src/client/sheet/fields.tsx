import { createContext, useContext, useId, type CSSProperties, type ReactNode } from "react";
import type { Character, CharacterPatch } from "../../contract";

/** Messages by field path, as in "hp.max" or "skills[2].name". */
export type FieldErrors = Record<string, string>;

/** Props every sheet block takes; a block renders from them alone and calls no action. */
export type SheetBlockProps = {
  character: Character;
  /** gets a patch in the server's merge rules; lists come whole */
  onChange: (patch: CharacterPatch) => void;
  readOnly?: boolean;
  errors?: FieldErrors;
};

type Scope = { idBase: string; headingId: string; errors: FieldErrors; readOnly: boolean };
const ScopeContext = createContext<Scope>({ idBase: "", headingId: "", errors: {}, readOnly: true });

// Taken from the host's Label, Input, Textarea and Button (@sharkord/ui): the host's CSS has
// only the classes that occur in its ui sources, and a focus ring needs a class.
const LABEL_CLASS = "text-sm leading-none font-medium";
const CONTROL_CLASS =
  "placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 border-input w-full min-w-0 rounded-md border bg-transparent px-3 text-base shadow-xs transition-[color,box-shadow] outline-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive";
const INPUT_CLASS = `${CONTROL_CLASS} h-9 py-1`;
const TEXTAREA_CLASS = `${CONTROL_CLASS} min-h-16 py-2`;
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

/** One block's frame; its fields get ids unique to this block. */
export function Section({ title, props, children }: { title: string; props: SheetBlockProps; children: ReactNode }) {
  const idBase = useId();
  const headingId = `${idBase}heading`;
  const scope = { idBase, headingId, errors: props.errors ?? {}, readOnly: props.readOnly ?? false };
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

export const useReadOnly = () => useContext(ScopeContext).readOnly;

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
  const { idBase, errors, readOnly } = useContext(ScopeContext);
  const id = `${idBase}${path}`;
  const error = errors[path];
  const errorId = `${id}-error`;
  const isLocked = readOnly || locked;
  const control: ControlProps = {
    id,
    "aria-invalid": error === undefined ? undefined : true,
    "aria-describedby": error === undefined ? undefined : errorId,
    "aria-readonly": isLocked ? true : undefined,
    readOnly: isLocked,
    style: isLocked ? lockedStyle : undefined,
  };
  const message =
    error === undefined ? null : (
      <p id={errorId} className={ERROR_CLASS} style={errorStyle}>
        {error}
      </p>
    );
  return { control, message };
}

type FieldProps = { path: string; label: string; locked?: boolean; children: (control: ControlProps) => ReactNode };

/** Label above the control, the field's error below it. */
function Field({ path, label, locked, children }: FieldProps) {
  const { control, message } = useControl(path, locked);
  return (
    <div style={fieldStyle}>
      <label htmlFor={control.id} className={LABEL_CLASS}>
        {label}
      </label>
      {children(control)}
      {message}
    </div>
  );
}

type TextFieldProps = { path: string; label: string; value: string; maxLength: number; onChange: (value: string) => void };

export function TextField({ path, label, value, maxLength, onChange, width = 160 }: TextFieldProps & { width?: number }) {
  return (
    <Field path={path} label={label}>
      {(control) => (
        <input
          {...control}
          type="text"
          value={value}
          maxLength={maxLength}
          className={INPUT_CLASS}
          style={{ ...control.style, width, maxWidth: "100%" }}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      )}
    </Field>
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
const nativeDarkStyle: CSSProperties = { colorScheme: "dark", accentColor: "var(--primary)" };

// Checkboxes and selects have no readOnly state, so they are disabled instead.
export function CheckField({ path, label, checked, onChange }: { path: string; label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  const { control, message } = useControl(path);
  const { readOnly, ...attributes } = control;
  return (
    <div style={fieldStyle}>
      <div style={controlLineStyle}>
        <input
          {...attributes}
          type="checkbox"
          checked={checked}
          disabled={readOnly}
          style={{ ...nativeDarkStyle, ...control.style, width: 16, height: 16, margin: 0 }}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
        <label htmlFor={control.id} className={LABEL_CLASS}>
          {label}
        </label>
      </div>
      {message}
    </div>
  );
}

type SelectFieldProps<T extends string> = { path: string; label: string; value: T; options: readonly T[]; onChange: (value: T) => void };

export function SelectField<T extends string>({ path, label, value, options, onChange }: SelectFieldProps<T>) {
  return (
    <Field path={path} label={label}>
      {({ readOnly, ...control }) => (
        <select
          {...control}
          value={value}
          disabled={readOnly}
          className={INPUT_CLASS}
          style={{ ...nativeDarkStyle, ...control.style, width: "auto" }}
          onChange={(event) => onChange(event.currentTarget.value as T)}
        >
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** A button in the host's outline look that disappears on a read-only sheet. */
export function SheetButton({ label, onClick }: { label: string; onClick: () => void }) {
  if (useReadOnly()) return null;
  return (
    <button type="button" className={OUTLINE_BUTTON_CLASS} style={buttonStyle} onClick={onClick}>
      {label}
    </button>
  );
}

/** A quiet "Remove" level with its row's controls; the label names the row for screen readers. */
export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  if (useReadOnly()) return null;
  return (
    <div style={controlLineStyle}>
      <button type="button" aria-label={label} className={GHOST_BUTTON_CLASS} onClick={onClick}>
        Remove
      </button>
    </div>
  );
}
