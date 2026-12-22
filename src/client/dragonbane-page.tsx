// Deep imports: the barrel makes tsc check every ui file, and two of them use
// the ui package's own "@/" path alias, which our tsconfig does not know.
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@sharkord/ui/src/components/alert-dialog";
import { Badge } from "@sharkord/ui/src/components/badge";
import { Button, buttonVariants } from "@sharkord/ui/src/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@sharkord/ui/src/components/dropdown-menu";
import { Input } from "@sharkord/ui/src/components/input";
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { CharacterView } from "../contract";
import type { Texts } from "../texts";
import { characterActions, useCharacters } from "./characters-store";
import { HelpPanel } from "./help-area";
import { useLanguage, useTexts } from "./language";
import { LanguageSwitch } from "./language-choice";
import { PatchEditor, useActionErrors } from "./patch-editor";
import { INPUT_CLASS, nativeDarkStyle } from "./sheet/fields";
import { IdentityLine } from "./sheet/view";

// Each state of the page fills the host's content area and scrolls itself.
const pageStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignContent: "flex-start",
  gap: 16,
  padding: 16,
  height: "100%",
  overflowY: "auto",
  color: "var(--foreground)",
};
// No padding on top: a sticky bar stops at the scroll container's padding edge, so it would leave a gap above itself.
// What stands first in it brings that padding.
const workspaceStyle: CSSProperties = {
  // Holds the absolutely placed sr-only texts, which would otherwise make the host's container around the page scroll too.
  position: "relative",
  display: "flex",
  flexDirection: "column",
  gap: 12,
  padding: "0 16px 16px",
  height: "100%",
  overflowY: "auto",
  // Without it a card switches between column and layer forever: each makes the scrollbar, and with it the width, that brings the other.
  scrollbarGutter: "stable",
  color: "var(--foreground)",
};
// The empty page: the first-character panel with the introduction below it.
const firstColumnStyle: CSSProperties = { width: "100%", maxWidth: 420, margin: "32px auto 0", display: "flex", flexDirection: "column", gap: 16 };
const languageRowStyle: CSSProperties = { flexBasis: "100%", display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, textAlign: "right" };
// Name on the left, actions on the right; on a narrow page the actions wrap below the name.
const headerStyle: CSSProperties = { paddingTop: 16, display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 };
const identityStyle: CSSProperties = { flex: "1 1 16rem", minWidth: 0, display: "flex", flexDirection: "column", gap: 4 };
const actionsStyle: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 };
const chooseOrCreateStyle: CSSProperties = { paddingTop: 16, display: "flex", flexDirection: "column", gap: 12 };
const rowStyle: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 };
const errorStyle: CSSProperties = { color: "var(--destructive)", margin: 0 };
const mutedStyle: CSSProperties = { color: "var(--muted-foreground)", fontSize: 14, margin: 0 };
// One line kept free, so a message appearing moves nothing below it.
const noticeStyle: CSSProperties = { margin: 0, minHeight: "1.5em", fontWeight: 600 };

/** A notice in whatever language is chosen when it shows. */
type Notice = (t: Texts) => string;

export function DragonbanePage() {
  const { status, characters, error } = useCharacters();
  const { language, texts: t } = useLanguage();
  const { selectedId, setSelectedId, selected } = useSelection(characters);
  // The push about a delete made here can arrive before the delete's own answer.
  const [deletingId, setDeletingId] = useState<string>();
  const deletedElsewhere = selectedId !== undefined && !selected && selectedId !== deletingId;
  const { noticeText, noticeLine, announce, clearNotice } = useNotice(deletedElsewhere, characters.length > 0);

  // A notice reports on the character it was made for.
  const select = (id: string) => {
    clearNotice();
    setSelectedId(id);
  };
  const created = (character: CharacterView) => {
    setSelectedId(character.id);
    announce((texts) => texts.page.created(character.name));
  };
  const deleting = (id: string) => {
    clearNotice();
    setDeletingId(id);
  };
  // Until the answer the user may have chosen another character, or started to delete that one too.
  const deleteAnswered = (id: string) => setDeletingId((current) => (current === id ? undefined : current));
  const deleted = ({ id, name }: CharacterView) => {
    setSelectedId((current) => (current === id ? undefined : current));
    announce((texts) => texts.page.deleted(name));
  };

  if (status === "loading") return <Page lang={language}>{t.common.loadingCharacters}</Page>;
  if (status === "failed") {
    return (
      <Page lang={language}>
        <span style={errorStyle}>{t.common.loadFailed(error ?? "")}</span>
      </Page>
    );
  }
  if (characters.length === 0) {
    return (
      <div lang={language} style={pageStyle}>
        <LanguageRow />
        <div style={firstColumnStyle}>
          <FirstCharacter notice={noticeText && noticeLine} onCreated={created} />
          <HelpPanel heading={t.page.gettingStarted} />
        </div>
      </div>
    );
  }
  return (
    <Workspace
      lang={language}
      characters={characters}
      selected={selected}
      noticeLine={noticeLine}
      handlers={{ select, created, announce, deleting, deleteAnswered, deleted }}
    />
  );
}

type Handlers = {
  select: (id: string) => void;
  created: (character: CharacterView) => void;
  announce: (notice: Notice) => void;
  /** a delete made here starts, and is answered with success or not */
  deleting: (id: string) => void;
  deleteAnswered: (id: string) => void;
  deleted: (character: CharacterView) => void;
};

type WorkspaceProps = { lang: string; characters: CharacterView[]; selected?: CharacterView; noticeLine: ReactNode; handlers: Handlers };

/** The shown character's sheet under a header with the choice of character; without a shown one, the choice and what needs no character. */
function Workspace({ lang, characters, selected, noticeLine, handlers }: WorkspaceProps) {
  const t = useTexts();
  const pageRef = useRef<HTMLDivElement>(null);
  const { selectRef, choose } = useFocusFollowsChoice(selected?.id, handlers.select);
  const choice = <CharacterChoice characters={characters} selectedId={selected?.id} selectRef={selectRef} onChoose={choose} />;
  const hint = !characters.some((character) => character.active) && <p style={mutedStyle}>{t.page.noActive}</p>;
  return (
    <div ref={pageRef} lang={lang} style={workspaceStyle}>
      {selected ? (
        <CharacterEditor
          key={selected.id}
          character={selected}
          choice={characters.length > 1 && choice}
          notice={noticeLine}
          hint={hint}
          page={pageRef}
          handlers={handlers}
        />
      ) : (
        <ChooseOrCreate choice={choice} notice={noticeLine} hint={hint} onCreated={handlers.created} />
      )}
    </div>
  );
}

type ChooseOrCreateProps = { choice: ReactNode; notice: ReactNode; hint: ReactNode; onCreated: (character: CharacterView) => void };

/** After the shown character was deleted elsewhere: that message, then the choice, New character, Help and the language as in the header, so Tab leads on to them. */
function ChooseOrCreate({ choice, notice, hint, onCreated }: ChooseOrCreateProps) {
  const newCharacter = useDisclosure();
  const help = useDisclosure();
  return (
    <div style={chooseOrCreateStyle}>
      {notice}
      <div style={actionsStyle}>
        {choice}
        <NewCharacterButton disclosure={newCharacter} />
        <HelpButton disclosure={help} />
        <LanguageSwitch />
      </div>
      <OpenedParts newCharacter={newCharacter} help={help} onCreated={onCreated} />
      {hint}
    </div>
  );
}

type Disclosure = ReturnType<typeof useDisclosure>;

function NewCharacterButton({ disclosure }: { disclosure: Disclosure }) {
  const t = useTexts().page;
  return (
    <Button variant="outline" size="sm" {...disclosure.buttonProps}>
      {t.newCharacter}
    </Button>
  );
}

function HelpButton({ disclosure }: { disclosure: Disclosure }) {
  const t = useTexts().page;
  return (
    <Button variant="ghost" {...disclosure.buttonProps}>
      {t.help}
    </Button>
  );
}

type OpenedPartsProps = { newCharacter: Disclosure; help: Disclosure; onCreated: (character: CharacterView) => void };

/** The new character form and the help, each while its button has it open. */
function OpenedParts({ newCharacter, help, onCreated }: OpenedPartsProps) {
  const t = useTexts().page;
  return (
    <>
      {newCharacter.open && <NewCharacterForm primary={false} onCreated={onCreated} disclosure={newCharacter} />}
      {help.open && <HelpPanel id={help.id} heading={t.help} />}
    </>
  );
}

// Another character's sheet brings its own select, so a choice hands the focus over to the new one.
function useFocusFollowsChoice(selectedId: string | undefined, select: (id: string) => void) {
  const selectRef = useRef<HTMLSelectElement>(null);
  const chosen = useRef(false);
  useEffect(() => {
    if (chosen.current) selectRef.current?.focus();
    chosen.current = false;
  }, [selectedId]);
  const choose = (id: string) => {
    chosen.current = true;
    select(id);
  };
  return { selectRef, choose };
}

type ChoiceProps = { characters: CharacterView[]; selectedId: string | undefined; selectRef: RefObject<HTMLSelectElement | null>; onChoose: (id: string) => void };

/** A native select of the characters by name; a deleted shown character leaves it on an empty entry. */
function CharacterChoice({ characters, selectedId, selectRef, onChoose }: ChoiceProps) {
  const id = useId();
  const t = useTexts();
  return (
    <span>
      <label htmlFor={id} className="sr-only">
        {t.page.character}
      </label>
      <select
        ref={selectRef}
        id={id}
        value={selectedId ?? ""}
        className={INPUT_CLASS}
        style={{ ...nativeDarkStyle, width: "auto", maxWidth: "100%" }}
        onChange={(event) => onChoose(event.currentTarget.value)}
      >
        {selectedId === undefined && <option value="" disabled />}
        {characters.map((character) => (
          <option key={character.id} value={character.id}>
            {character.active ? `${character.name} · ${t.common.active}` : character.name}
          </option>
        ))}
      </select>
    </span>
  );
}

/** A button that shows and hides a part of the page: aria-expanded says which, aria-controls names the part while it is there. */
function useDisclosure() {
  const [open, setOpen] = useState(false);
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  const buttonProps = { ref: buttonRef, "aria-expanded": open, "aria-controls": open ? id : undefined, onClick: () => setOpen(!open) };
  return { open, id, close, buttonProps };
}

/** What is shown: the chosen character, or the active (else first) one until the user chooses. */
function useSelection(characters: CharacterView[]) {
  const [selectedId, setSelectedId] = useState<string>();
  const fallback = characters.find((character) => character.active) ?? characters[0];
  const selected = selectedId === undefined ? fallback : characters.find((character) => character.id === selectedId);

  // Pin what is shown, so a deletion elsewhere is reported instead of silently showing another character.
  useEffect(() => {
    if (selectedId === undefined && selected) setSelectedId(selected.id);
  }, [selectedId, selected]);
  return { selectedId, setSelectedId, selected };
}

/** The page's status line: what the user's last action did, or that the shown character is gone. */
function useNotice(deletedElsewhere: boolean, anyCharacters: boolean) {
  const [notice, setNotice] = useState<{ text: Notice }>();
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const t = useTexts();
  // Deleting a character, here or elsewhere, or creating the first one removes the control that had the focus;
  // the empty page brings a status line of its own.
  useEffect(() => {
    if ((notice || deletedElsewhere) && document.activeElement === document.body) noticeRef.current?.focus();
  }, [notice, deletedElsewhere, anyCharacters]);

  const gone = anyCharacters ? t.page.deletedElsewherePickAnother : t.page.deletedElsewhere;
  const noticeText = deletedElsewhere ? gone : notice?.text(t);
  const noticeLine = (
    <p ref={noticeRef} role="status" tabIndex={-1} style={noticeStyle}>
      {noticeText}
    </p>
  );
  return { noticeText, noticeLine, announce: (text: Notice) => setNotice({ text }), clearNotice: () => setNotice(undefined) };
}

/** The language switch at the top right of a state without a header, so it is reachable before the characters load. */
const LanguageRow = () => (
  <div style={languageRowStyle}>
    <LanguageSwitch />
  </div>
);

function Page({ lang, children }: { lang: string; children: ReactNode }) {
  return (
    <div lang={lang} style={pageStyle}>
      <LanguageRow />
      <p style={{ margin: 0 }}>{children}</p>
    </div>
  );
}

function FirstCharacter({ notice, onCreated }: { notice: ReactNode; onCreated: (character: CharacterView) => void }) {
  const headingId = useId();
  const t = useTexts().page;
  return (
    <section
      aria-labelledby={headingId}
      className="rounded-xl border bg-card"
      style={{ padding: 24, display: "flex", flexDirection: "column", gap: 12 }}
    >
      {notice}
      <h2 id={headingId} style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>
        {t.firstCharacter}
      </h2>
      <p style={{ margin: 0 }}>{t.firstCharacterIntro}</p>
      <NewCharacterForm primary onCreated={onCreated} />
    </section>
  );
}

type FormProps = {
  primary: boolean;
  onCreated: (character: CharacterView) => void;
  /** opened by a button: the form has this id, takes the focus in its name field and closes on Escape */
  disclosure?: { id: string; close: () => void };
};

function NewCharacterForm({ primary, onCreated, disclosure }: FormProps) {
  const [name, setName] = useState("");
  const { run, busy, errors, formError } = useActionErrors({ name });
  const id = useId();
  const t = useTexts().page;
  const create = async () => {
    if (busy) return;
    const created = await run(() => characterActions.create(name));
    if (!created) return;
    setName("");
    onCreated(created);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create();
  };
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape") disclosure?.close();
  };
  return (
    <form
      id={disclosure?.id}
      onSubmit={submit}
      onKeyDown={closeOnEscape}
      style={{ display: "flex", flexDirection: "column", gap: 6, maxWidth: 420 }}
    >
      <label htmlFor={id}>{t.newName}</label>
      {/* the ui Input swallows Enter and reports it through onEnter instead */}
      <Input
        id={id}
        value={name}
        maxLength={60}
        autoFocus={disclosure !== undefined}
        onEnter={create}
        aria-invalid={errors.name ? true : undefined}
        aria-describedby={errors.name ? `${id}-error` : undefined}
        onChange={(event) => setName(event.currentTarget.value)}
      />
      {errors.name && (
        <p id={`${id}-error`} role="alert" style={errorStyle}>
          {errors.name}
        </p>
      )}
      {formError && (
        <p role="alert" style={errorStyle}>
          {formError}
        </p>
      )}
      <Button type="submit" variant={primary ? "default" : "outline"} aria-disabled={busy || undefined}>
        {t.create}
      </Button>
    </form>
  );
}

type EditorProps = {
  character: CharacterView;
  /** the choice of character, or nothing while there is only this one */
  choice: ReactNode;
  /** the page's status line, below the header whose actions it reports on */
  notice: ReactNode;
  /** that no character is active, or nothing */
  hint: ReactNode;
  /** the page's scroll container */
  page: RefObject<HTMLDivElement | null>;
  handlers: Handlers;
};

function CharacterEditor({ character, choice, notice, hint, page, handlers }: EditorProps) {
  const { headingRef, busy, formError, activate, deactivate, remove } = useCharacterActions(character, handlers);
  const newCharacter = useDisclosure();
  const help = useDisclosure();
  // The actions in reading order; what opens or reports sits below the header, so no action moves.
  const header = (controls: ReactNode) => (
    <>
      <div style={headerStyle}>
        <Identity character={character} headingRef={headingRef} busy={busy} onActivate={activate} onDeactivate={deactivate} />
        <div style={{ ...actionsStyle, textAlign: "right" }}>
          {choice}
          <NewCharacterButton disclosure={newCharacter} />
          {controls}
          <HelpButton disclosure={help} />
          <LanguageSwitch />
          <DeleteMenu character={character} onConfirm={remove} />
        </div>
      </div>
      <OpenedParts newCharacter={newCharacter} help={help} onCreated={handlers.created} />
      {notice}
      {formError && (
        <p role="alert" style={errorStyle}>
          {formError}
        </p>
      )}
      {hint}
    </>
  );
  return <PatchEditor character={character} save={(patch) => characterActions.update(character.id, patch)} header={header} sectionBar={page} avoidVoiceSheet />;
}

/** Set as active, Deselect and delete, with the heading that takes the focus once the pressed one of the first two is gone. */
function useCharacterActions(character: CharacterView, handlers: Handlers) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { run, busy, formError } = useActionErrors({});
  const setActive = async (id: string | null, notice: Notice) => {
    if (busy) return;
    if (!(await run(() => characterActions.setActive(id).then(() => true)))) return;
    headingRef.current?.focus();
    handlers.announce(notice);
  };
  const activate = () => setActive(character.id, (texts) => texts.page.activated(character.name));
  const deactivate = () => setActive(null, (texts) => texts.page.deactivated(character.name));
  const remove = async () => {
    handlers.deleting(character.id);
    if (await run(() => characterActions.remove(character.id).then(() => true))) handlers.deleted(character);
    handlers.deleteAnswered(character.id);
  };
  return { headingRef, busy, formError, activate, deactivate, remove };
}

type IdentityProps = { character: CharacterView; headingRef: RefObject<HTMLHeadingElement | null>; busy: boolean; onActivate: () => void; onDeactivate: () => void };

function Identity({ character, headingRef, busy, onActivate, onDeactivate }: IdentityProps) {
  const t = useTexts();
  return (
    <div style={identityStyle}>
      <div style={rowStyle}>
        <h2 ref={headingRef} tabIndex={-1} style={{ fontSize: 24, fontWeight: 600, lineHeight: 1.25, margin: 0, overflowWrap: "anywhere" }}>
          {character.name}
        </h2>
        {character.active ? (
          <>
            <Badge variant="outline">{t.common.active}</Badge>
            <Button variant="ghost" size="sm" aria-disabled={busy || undefined} onClick={onDeactivate}>
              {t.page.deactivate}
            </Button>
          </>
        ) : (
          <Button variant="outline" aria-disabled={busy || undefined} onClick={onActivate}>
            {t.page.setActive}
          </Button>
        )}
      </div>
      <IdentityLine character={character} />
      <p style={mutedStyle}>{t.page.activeInCombat}</p>
    </div>
  );
}

// The dialog sits beside the menu, not in it: the menu closes when an item is chosen.
// Both are drawn outside the page, so each carries the language itself.
function DeleteMenu({ character, onConfirm }: { character: CharacterView; onConfirm: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { language, texts } = useLanguage();
  const t = texts.page;
  // Opened from the menu, the dialog has no trigger of its own to hand the focus back to.
  // Once a delete went through, the button is gone and the page's status line takes the focus.
  const returnFocus = (event: Event) => {
    event.preventDefault();
    triggerRef.current?.focus();
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={triggerRef} variant="ghost" size="icon" aria-label={t.moreActions(character.name)}>
            …
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" lang={language}>
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
            {t.deleteCharacter}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent lang={language} onCloseAutoFocus={returnFocus}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.deleteQuestion(character.name)}</AlertDialogTitle>
            <AlertDialogDescription>{t.deleteWarning}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: "destructive" })} onClick={onConfirm}>
              {t.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
