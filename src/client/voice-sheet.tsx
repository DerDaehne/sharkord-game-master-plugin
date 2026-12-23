// Deep imports, as on the pages: the ui barrel breaks the type check.
import { actions, useHotkey, useHotkeyBinding, useStoreSelector } from "@sharkord/plugin-sdk/client";
import { Button } from "@sharkord/ui/src/components/button";
import { HotkeyInput } from "@sharkord/ui/src/components/hotkey-input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@sharkord/ui/src/components/sheet";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import manifest from "../../manifest.json";
import type { CharacterPatch, CharacterView } from "../contract";
import { valuesUnder } from "./character-list";
import { characterActions, useCharacters, type CharactersState } from "./characters-store";
import { useLanguage, useTexts } from "./language";
import { LanguageSwitch } from "./language-choice";
import { useActionErrors } from "./patch-editor";
import { CardLayer, useEscapeOf, useOpenCard, type EscapeRef, type OpenCard } from "./sheet/card";
import { INPUT_CLASS, LABEL_CLASS, nativeDarkStyle } from "./sheet/fields";
import { setVoiceSheetOpen, VOICE_SHEET_WIDTH } from "./voice-sheet-open";
import { VoiceSheetRoom } from "./voice-sheet-room";
import { useKeptFocus } from "./voice/kept-focus";
import { useNotesDraft } from "./voice/notes-draft";
import { CardOpener, errorStyle, lineStyle, mutedStyle, nameRefused, SaveError, SHEET_PADDING, type ActiveProps } from "./voice/parts";
import { useGearChanges } from "./voice/gear-tab";
import { RestButton, RestCard } from "./voice/rest-card";
import { RollSetup, useSkillRolls } from "./voice/rolls";
import { CardAction } from "./voice/skills-tab";
import { TabFrame, useVoiceTab, VOICE_TABS, type TabEntry, type VoiceTab } from "./voice/tabs";
import { DRAFT_ATTRIBUTE, ValueField } from "./voice/value-field";
import { NumberSent, useWaitingClick } from "./voice/waiting-click";

export const HOTKEY_ID = "toggle-character-sheet";
const NOT_TYPED_INTO = ["checkbox", "radio", "range", "color", "file", "button", "submit", "reset", "image"].map((type) => `:not([type="${type}"])`).join("");
const TEXT_FIELD = `input${NOT_TYPED_INTO}, textarea, [contenteditable="true"]`;

// Wide enough for the sheet's left column; the voice and user bars in the sidebar stay free at 1280 px.
const sheetStyle: CSSProperties = { width: `min(${VOICE_SHEET_WIDTH}px, 100vw)`, maxWidth: "none", overflowY: "auto", padding: SHEET_PADDING, outlineStyle: "none" };
// The close button sits in the top right corner.
const headerStyle: CSSProperties = { padding: 0, paddingRight: 24 };
// Beside its label, or below it where that leaves too little for a name.
const choiceStyle: CSSProperties = { flex: "1 1 8rem", width: "auto" };
const headerLineStyle: CSSProperties = { ...headerStyle, ...lineStyle, flexDirection: "row" };
// A long name breaks here instead of pushing the language switch down.
const titleStyle: CSSProperties = { flex: 1, minWidth: 0, overflowWrap: "anywhere" };

/** The button beside camera and screen share and the sheet it opens; mounted only while the user is in voice. */
export function VoiceSheet() {
  const characters = useCharacters();
  const { language, texts: t } = useLanguage();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const focusWasInside = useRef(false);
  const cardEscape = useRef<OpenCard["onEscape"]>(undefined);
  // Leaving voice unmounts this with the sheet still open.
  useEffect(() => {
    setVoiceSheetOpen(open);
    return () => setVoiceSheetOpen(false);
  }, [open]);
  const toggle = (next: boolean) => {
    if (!next) focusWasInside.current = contentRef.current?.contains(document.activeElement) ?? false;
    setOpen(next);
  };
  useHotkey({ id: HOTKEY_ID, label: t.voice.hotkeyLabel }, () => toggle(!open));
  // Radix closes the sheet on Escape before a field sees the key; over something typed the key only takes that back, else it closes an open card first.
  const onEscape = (event: Event) => {
    if (document.activeElement?.closest(`[${DRAFT_ATTRIBUTE}]`)) event.preventDefault();
    else cardEscape.current?.(event);
  };
  // Radix would focus the first control, the language switch, where an arrow key meant to scroll changes the language.
  // Someone typing in the chat opened it with the hotkey and types on.
  const focusSheet = (event: Event) => {
    event.preventDefault();
    if (!document.activeElement?.closest(TEXT_FIELD)) contentRef.current?.focus();
  };
  // Without a SheetTrigger Radix hands the focus back to nothing. It goes to the button only from
  // inside the sheet, so a hotkey pressed while typing in the chat leaves the focus there.
  const returnFocus = (event: Event) => {
    event.preventDefault();
    if (focusWasInside.current) buttonRef.current?.focus();
  };
  return (
    <>
      <Button
        ref={buttonRef}
        lang={language}
        variant="ghost"
        size="icon"
        className="h-8 w-8 bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground"
        aria-label={t.common.characterSheet}
        title={t.common.characterSheet}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <SheetIcon />
      </Button>
      {open && <VoiceSheetRoom />}
      {/* Not modal: no overlay, and the voice controls, the user bar and the chat stay usable; a click there keeps it open.
          The host draws it outside the button's place, so it carries the language itself. */}
      <Sheet open={open} onOpenChange={toggle} modal={false}>
        <SheetContent
          ref={contentRef}
          lang={language}
          side="right"
          close={() => toggle(false)}
          style={sheetStyle}
          onInteractOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={onEscape}
          onOpenAutoFocus={focusSheet}
          onCloseAutoFocus={returnFocus}
        >
          <SheetBody {...characters} content={contentRef} cardEscape={cardEscape} onClose={() => toggle(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}

const SheetIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
    <rect x="3" y="1.75" width="10" height="12.5" rx="1.5" />
    <path d="M5.75 5.5h4.5M5.75 8h4.5M5.75 10.5h2.5" />
  </svg>
);

type SheetBodyProps = CharactersState & { content: RefObject<HTMLElement | null>; cardEscape: EscapeRef; onClose: () => void };

function SheetBody({ status, characters, error: loadError, content, cardEscape, onClose }: SheetBodyProps) {
  const t = useTexts();
  const active = characters.find((character) => character.active);
  const cards = useOpenCard(active, content, true);
  useEscapeOf(cardEscape, cards.onEscape);
  useKeptFocus(content);
  const [tab, setTab] = useVoiceTab();
  // The sheet has one place for errors, not one per field, so each keeps the name of its field.
  const { run, fail, reset, busy, formError } = useActionErrors({});
  const notes = useNotesDraft(active?.id);
  // Also in the Notes tab: its own line is out of view in a low window, and the text would wait unnoticed.
  const notesWait = notes?.error !== undefined || notes?.conflict;
  const inNotes = tab === "notes" && !cards.open;
  const error = formError ?? (notesWait ? (inNotes ? t.voice.notesWaitBelow : t.voice.notesWait) : undefined);
  // An error is about the character it was made for.
  useEffect(reset, [active?.id]);
  // One action at a time: a second click before the answer would send the same value again. One right after a typed number waits, see useWaitingClick.
  const send = (work: () => Promise<unknown>) => {
    if (!busy) void run(work);
  };
  // Every value sent is a fixed one, counted from what the sheet shows. A rest, a roll or the game master may have changed that
  // since; saved over it, the value would take their change back. So each names what it was counted from, and is refused with a message.
  const change = (id: string, patch: CharacterPatch, expected: CharacterPatch) =>
    characterActions.update(id, patch, expected).catch((error: unknown) => nameRefused(error, patch));
  const footer = (
    <>
      <PageButton onClose={onClose} />
      <HotkeySetting />
    </>
  );
  return (
    <>
      <Head active={active} />
      {status === "loading" && <p style={mutedStyle}>{t.common.loadingCharacters}</p>}
      {status === "failed" && <p style={errorStyle}>{t.common.loadFailed(loadError ?? "")}</p>}
      {status === "ready" && (
        <CharacterChoice characters={characters} active={active} busy={busy} onPick={(id) => send(() => characterActions.setActive(id))}>
          {active && <RestButton characterId={active.id} cards={cards} />}
        </CharacterChoice>
      )}
      {/* A new key per character: its typed values, rolls, error and status are about the one shown. */}
      {active && (
        <ActiveCharacter
          key={active.id}
          character={active}
          cards={cards}
          tab={tab}
          onTab={setTab}
          footer={footer}
          busy={busy}
          saveError={error}
          onChange={(patch) => send(() => change(active.id, patch, valuesUnder(active, patch)))}
          onSet={(patch, expected) => run(() => change(active.id, patch, expected))}
          onClickLost={(name) => fail(t.voice.clickTooLate(name))}
        />
      )}
      {!active && <SaveError error={error} />}
      {!active && footer}
    </>
  );
}

// The sheet closes because it would cover the page, on a phone all of it.
function PageButton({ onClose }: { onClose: () => void }) {
  const t = useTexts().voice;
  const openPage = () => {
    // The page does not read `opened`: only a changed value makes the host close its phone drawer over a page already open.
    actions.openPluginPage(manifest.id, "dragonbane", { opened: String(Date.now()) });
    onClose();
  };
  return (
    <Button variant="outline" size="sm" style={{ width: "100%" }} onClick={openPage}>
      {t.openPage}
    </Button>
  );
}

/** With an active character one line, its introduction left to screen readers; without one the introduction is what the user needs to read. */
function Head({ active }: { active: CharacterView | undefined }) {
  const t = useTexts();
  return (
    <SheetHeader style={active ? headerLineStyle : headerStyle}>
      <SheetTitle style={active && titleStyle}>{active?.name ?? t.common.characterSheet}</SheetTitle>
      <SheetDescription className={active && "sr-only"}>{active ? t.voice.activeIntro : t.voice.noActiveIntro}</SheetDescription>
      {/* In the one line this box steps aside, so the reason of a failed save gets the header's whole width below. */}
      <div style={active ? { display: "contents" } : lineStyle}>
        <LanguageSwitch />
      </div>
    </SheetHeader>
  );
}

type ActiveCharacterProps = ActiveProps & { onClickLost: (name: string) => void; cards: OpenCard; tab: VoiceTab; onTab: (tab: VoiceTab) => void; /** below the tab's content, but not below a card */ footer: ReactNode };

function ActiveCharacter({ character, cards, tab, onTab, footer, onClickLost, ...changes }: ActiveCharacterProps) {
  const rolls = useSkillRolls(character.id);
  const gear = useGearChanges(character, changes.busy, changes.onSet);
  const { numberSent, onClickCapture } = useWaitingClick(onClickLost);
  const targetId = useId();
  const { Content, hasRolls }: TabEntry = VOICE_TABS[tab];
  const resting = cards.open?.kind === "rest";
  const pickTab = (next: VoiceTab) => {
    if (cards.open) cards.toggle(cards.open);
    if (next !== tab) gear.forget();
    onTab(next);
  };
  return (
    <NumberSent value={numberSent}>
      <TabFrame tab={tab} onTab={pickTab} head={<ValueField character={character} rolls={rolls} {...changes} />} footer={!cards.open && footer} onClickCapture={onClickCapture}>
        {hasRolls && !resting && <RollSetup character={character} rolls={rolls} targetId={targetId} />}
        {resting && <RestCard cards={cards} character={character} rolls={rolls} />}
        {!resting && (cards.open ? (
          <CardLayer
            cards={cards}
            character={character}
            action={<CardAction character={character} card={cards.open} rolls={rolls} targetId={targetId} busy={changes.busy} onChange={changes.onChange} />}
          />
        ) : (
          <CardOpener value={(kind, index, name) => cards.toggle({ characterId: character.id, kind, index, name })}>
            <Content character={character} rolls={rolls} gear={gear} targetId={targetId} busy={changes.busy} onChange={changes.onChange} />
          </CardOpener>
        ))}
      </TabFrame>
    </NumberSent>
  );
}

type ChoiceProps = { characters: CharacterView[]; active: CharacterView | undefined; busy: boolean; onPick: (id: string | null) => void; /** at the end of the line */ children?: ReactNode };

// Shown for a single character too, as it is also the way to play none. No active character is chosen
// for the user: after the active one is deleted, none is.
function CharacterChoice({ characters, active, busy, onPick, children }: ChoiceProps) {
  const id = useId();
  const t = useTexts().voice;
  if (characters.length === 0) return <p style={{ margin: 0 }}>{t.noCharacter}</p>;
  return (
    <div style={lineStyle}>
      <label htmlFor={id} className={LABEL_CLASS}>
        {t.activeCharacter}
      </label>
      <select
        id={id}
        value={active?.id ?? ""}
        aria-disabled={busy || undefined}
        className={INPUT_CLASS}
        style={{ ...nativeDarkStyle, ...choiceStyle }}
        onChange={(event) => onPick(event.currentTarget.value || null)}
      >
        <option value="">{t.noneActive}</option>
        {characters.map((character) => (
          <option key={character.id} value={character.id}>
            {character.name}
          </option>
        ))}
      </select>
      {children}
    </div>
  );
}

// A bound key does nothing while hotkeys are off, so the picker shows only when they are on.
function HotkeySetting() {
  const enabled = useStoreSelector((store) => store.hotkeysEnabled);
  const t = useTexts().voice;
  if (!enabled) return <p style={mutedStyle}>{t.hotkeysOff}</p>;
  return <HotkeyField />;
}

// The picker's own texts come from the host, which has no German.
function HotkeyField() {
  const labelId = useId();
  const binding = useHotkeyBinding(HOTKEY_ID);
  const t = useTexts().voice;
  return (
    <div role="group" aria-labelledby={labelId} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span id={labelId} className={LABEL_CLASS}>
        {t.hotkey(t.hotkeyLabel)}
      </span>
      <HotkeyInput {...binding} />
    </div>
  );
}
