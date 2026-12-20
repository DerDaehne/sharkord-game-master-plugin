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
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import type { CharacterView } from "../contract";
import type { Texts } from "../texts";
import { characterActions, useCharacters } from "./characters-store";
import { HelpPanel, HelpToggle } from "./help-area";
import { useLanguage, useTexts } from "./language";
import { LanguageChoice } from "./language-choice";
import { PatchEditor, useActionErrors } from "./patch-editor";

// The list sits beside the sheet while both fit (240 + 16 + 440 px) and above it
// otherwise: flex wrapping needs no media query, which inline styles cannot have.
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
const listColumnStyle: CSSProperties = { flex: "1 1 240px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 };
const sheetColumnStyle: CSSProperties = { flex: "999 1 440px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 };
// The empty page: the first-character panel with the introduction below it.
const firstColumnStyle: CSSProperties = { width: "100%", maxWidth: 420, margin: "32px auto 0", display: "flex", flexDirection: "column", gap: 16 };
const rowStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 8 };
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
  const deletedElsewhere = selectedId !== undefined && !selected;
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
  const deleted = (name: string) => {
    setSelectedId(undefined);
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
        <LanguageChoice />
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
      handlers={{ select, created, announce, deleted }}
    />
  );
}

type Handlers = {
  select: (id: string) => void;
  created: (character: CharacterView) => void;
  announce: (notice: Notice) => void;
  deleted: (name: string) => void;
};

type WorkspaceProps = { lang: string; characters: CharacterView[]; selected?: CharacterView; noticeLine: ReactNode; handlers: Handlers };

/** The list beside the sheet of the shown character. */
function Workspace({ lang, characters, selected, noticeLine, handlers }: WorkspaceProps) {
  const t = useTexts();
  const editor = selected ? (
    <CharacterEditor key={selected.id} character={selected} notice={noticeLine} announce={handlers.announce} onDeleted={handlers.deleted} />
  ) : (
    noticeLine
  );
  return (
    <div lang={lang} style={pageStyle}>
      <LanguageChoice />
      <HelpToggle />
      <div style={listColumnStyle}>
        <CharacterList characters={characters} selectedId={selected?.id} onSelect={handlers.select} />
        {!characters.some((character) => character.active) && <p style={mutedStyle}>{t.page.noActive}</p>}
        <NewCharacterForm primary={false} onCreated={handlers.created} />
      </div>
      <div style={sheetColumnStyle}>{editor}</div>
    </div>
  );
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
  // Deleting a character or creating the first one removes the control that had the focus.
  useEffect(() => {
    if (notice && document.activeElement === document.body) noticeRef.current?.focus();
  }, [notice]);

  const gone = anyCharacters ? t.page.deletedElsewherePickAnother : t.page.deletedElsewhere;
  const noticeText = deletedElsewhere ? gone : notice?.text(t);
  const noticeLine = (
    <p ref={noticeRef} role="status" tabIndex={-1} style={noticeStyle}>
      {noticeText}
    </p>
  );
  return { noticeText, noticeLine, announce: (text: Notice) => setNotice({ text }), clearNotice: () => setNotice(undefined) };
}

// The language choice sits on every state of the page, so it is reachable before the characters load.
function Page({ lang, children }: { lang: string; children: ReactNode }) {
  return (
    <div lang={lang} style={pageStyle}>
      <LanguageChoice />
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

type ListProps = { characters: CharacterView[]; selectedId: string | undefined; onSelect: (id: string) => void };

function CharacterList({ characters, selectedId, onSelect }: ListProps) {
  const t = useTexts();
  return (
    <nav aria-label={t.page.yourCharacters}>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        {characters.map((character) => (
          <li key={character.id}>
            {/* the ui button keeps its text on one line, so a long name ends in an ellipsis and shows whole as a tooltip */}
            <Button
              variant={character.id === selectedId ? "secondary" : "ghost"}
              aria-current={character.id === selectedId ? "true" : undefined}
              title={character.name}
              style={{ width: "100%", justifyContent: "flex-start" }}
              onClick={() => onSelect(character.id)}
            >
              <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{character.name}</span>
              {character.active && (
                <>
                  {" "}
                  <Badge variant="outline">{t.common.active}</Badge>
                </>
              )}
            </Button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function NewCharacterForm({ primary, onCreated }: { primary: boolean; onCreated: (character: CharacterView) => void }) {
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
  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <label htmlFor={id}>{t.newName}</label>
      {/* the ui Input swallows Enter and reports it through onEnter instead */}
      <Input
        id={id}
        value={name}
        maxLength={60}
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
  /** the page's status line, below the actions it reports on */
  notice: ReactNode;
  announce: (notice: Notice) => void;
  onDeleted: (name: string) => void;
};

function CharacterEditor({ character, notice, announce, onDeleted }: EditorProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { run, busy, formError } = useActionErrors({});
  const t = useTexts();
  // The button is gone once the character is active, so the focus moves on to the heading.
  const activate = async () => {
    if (busy) return;
    if (!(await run(() => characterActions.setActive(character.id).then(() => true)))) return;
    headingRef.current?.focus();
    announce((texts) => texts.page.activated(character.name));
  };
  const remove = async () => {
    if (await run(() => characterActions.remove(character.id).then(() => true))) onDeleted(character.name);
  };
  // Name, actions, help, the sheet's controls and status each keep their own line, and all that
  // can appear or grow sits below the controls or after them on their line, so no button moves.
  const header = (controls: ReactNode) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h2 ref={headingRef} tabIndex={-1} style={{ fontSize: 18, fontWeight: 600, margin: 0, overflowWrap: "anywhere" }}>
        {character.name}
      </h2>
      {/* the badge takes the button's place; the menu keeps the row's height */}
      <div style={rowStyle}>
        {character.active ? (
          <Badge variant="outline">{t.common.active}</Badge>
        ) : (
          <Button variant="outline" aria-disabled={busy || undefined} onClick={activate}>
            {t.page.setActive}
          </Button>
        )}
        <DeleteMenu character={character} onConfirm={remove} />
      </div>
      <p style={mutedStyle}>{t.page.activeInCombat}</p>
      {controls}
      {notice}
      {formError && (
        <p role="alert" style={errorStyle}>
          {formError}
        </p>
      )}
    </div>
  );
  return <PatchEditor character={character} save={(patch) => characterActions.update(character.id, patch)} header={header} />;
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
          <Button ref={triggerRef} variant="ghost" size="icon" aria-label={t.moreActions(character.name)} style={{ marginLeft: "auto" }}>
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
