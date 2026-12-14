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

type Scope = { idBase: string; errors: FieldErrors; readOnly: boolean };
const ScopeContext = createContext<Scope>({ idBase: "", errors: {}, readOnly: true });

const sectionStyle: CSSProperties = {
  border: "1px solid var(--border)",
  borderRadius: 8,
  padding: 12,
  display: "flex",
  flexDirection: "column",
  gap: 8,
};
export const rowStyle: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" };
const fieldStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 2, fontSize: 13 };
const inputStyle: CSSProperties = {
  background: "var(--background)",
  color: "var(--foreground)",
  border: "1px solid var(--input)",
  borderRadius: 6,
  padding: "4px 6px",
  font: "inherit",
};
const errorStyle: CSSProperties = { color: "var(--destructive)", fontSize: 12, margin: 0 };
export const buttonStyle: CSSProperties = { ...inputStyle, cursor: "pointer", alignSelf: "flex-start" };

/** One block's frame; its fields get ids unique to this block. */
export function Section({ title, props, children }: { title: string; props: SheetBlockProps; children: ReactNode }) {
  const idBase = useId();
  const headingId = `${idBase}heading`;
  const scope = { idBase, errors: props.errors ?? {}, readOnly: props.readOnly ?? false };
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

/** Label, control and the field's error, linked by id. */
function Field({ path, label, children }: { path: string; label: string; children: (control: ControlProps) => ReactNode }) {
  const { idBase, errors, readOnly } = useContext(ScopeContext);
  const id = `${idBase}${path}`;
  const error = errors[path];
  const errorId = `${id}-error`;
  const control: ControlProps = {
    id,
    "aria-invalid": error === undefined ? undefined : true,
    "aria-describedby": error === undefined ? undefined : errorId,
    readOnly,
  };
  return (
    <div style={fieldStyle}>
      <label htmlFor={id}>{label}</label>
      {children(control)}
      {error !== undefined && (
        <p id={errorId} style={errorStyle}>
          {error}
        </p>
      )}
    </div>
  );
}

type ControlProps = { id: string; "aria-invalid"?: true; "aria-describedby"?: string; readOnly: boolean };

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
          style={{ ...inputStyle, width }}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      )}
    </Field>
  );
}

export function TextAreaField({ path, label, value, maxLength, onChange }: TextFieldProps) {
  return (
    <Field path={path} label={label}>
      {(control) => (
        <textarea
          {...control}
          value={value}
          maxLength={maxLength}
          rows={8}
          style={{ ...inputStyle, width: "100%", resize: "vertical" }}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      )}
    </Field>
  );
}

type NumberFieldProps = { path: string; label: string; value: number; min: number; max: number; readOnly?: boolean; onChange: (value: number) => void };

// An empty field sends NaN, which the server rejects at the field like any other bad number.
export function NumberField({ path, label, value, min, max, readOnly, onChange }: NumberFieldProps) {
  return (
    <Field path={path} label={label}>
      {(control) => (
        <input
          {...control}
          readOnly={control.readOnly || readOnly}
          type="number"
          value={Number.isNaN(value) ? "" : value}
          min={min}
          max={max}
          step={1}
          style={{ ...inputStyle, width: 72 }}
          onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        />
      )}
    </Field>
  );
}

// Checkboxes and selects have no readOnly state, so they are disabled instead.
export function CheckField({ path, label, checked, onChange }: { path: string; label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Field path={path} label={label}>
      {({ readOnly, ...control }) => (
        <input
          {...control}
          type="checkbox"
          checked={checked}
          disabled={readOnly}
          style={{ width: 18, height: 18 }}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
      )}
    </Field>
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
          style={inputStyle}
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

/** A plain button that disappears on a read-only sheet. */
export function SheetButton({ label, onClick }: { label: string; onClick: () => void }) {
  if (useReadOnly()) return null;
  return (
    <button type="button" style={buttonStyle} onClick={onClick}>
      {label}
    </button>
  );
}
