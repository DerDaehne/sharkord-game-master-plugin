// Deep imports, as on the Dragonbane page: the ui barrel breaks the type check.
import { useStoreSelector } from "@sharkord/plugin-sdk/client";
import { Badge } from "@sharkord/ui/src/components/badge";
import { Button } from "@sharkord/ui/src/components/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@sharkord/ui/src/components/sheet";
import { useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CONDITION_ATTRIBUTE, type CharacterPatch, type CharacterView, type ConditionKey, type DamageBonus, type DamageBonusKey, type Pool } from "../contract";
import type { Texts } from "../texts";
import { useLanguage, useTexts } from "./language";
import { partyActions, useParty, type PartyState } from "./party-store";
import { PatchEditor } from "./patch-editor";
import type { EscapeRef, OpenCard } from "./sheet/card";
import { DeathRollsLine, IdentityLine } from "./sheet/view";

const CONDITIONS = Object.keys(CONDITION_ATTRIBUTE) as ConditionKey[];
// As wide as the column already is, so the line never widens the table; small enough that its longest word stays clear of the next column.
const deathRollsStyle: CSSProperties = { width: 0, minWidth: "100%", fontSize: 12, lineHeight: 1.35 };
const pageStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 12,
  padding: 16,
  height: "100%",
  overflowY: "auto",
  color: "var(--foreground)",
};
const toolbarStyle: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" };
const errorStyle: CSSProperties = { color: "var(--destructive)", margin: 0 };
const mutedStyle: CSSProperties = { color: "var(--muted-foreground)" };
const cellStyle: CSSProperties = { padding: "6px 12px", borderBottom: "1px solid var(--border)", textAlign: "left" };
const numberStyle: CSSProperties = { ...cellStyle, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
const nameStyle: CSSProperties = { padding: 0, height: "auto", whiteSpace: "normal", overflowWrap: "anywhere", textAlign: "left" };
// The gutter keeps the width the same with and without a scrollbar, see the Dragonbane page.
const sheetStyle: CSSProperties = { width: "min(760px, 100vw)", maxWidth: "none", overflowY: "auto", scrollbarGutter: "stable", padding: 16 };

type Users = { id: number; name: string }[];

function playerName(t: Texts, users: Users, userId: number): string {
  return users.find((user) => user.id === userId)?.name ?? t.gm.unknownUser(userId);
}

export function GmPage() {
  const party = useParty();
  const { language, texts: t } = useLanguage();
  const users = useStoreSelector((store) => store.users);
  // the character as last listed: a reload of the voice party can drop it while it still exists
  const [opened, setOpened] = useState<CharacterView>();
  const listed = party.characters.find((character) => character.id === opened?.id);
  if (listed && listed !== opened) setOpened(listed);
  const headingId = useId();
  const cardEscape = useRef<OpenCard["onEscape"]>(undefined);
  if (party.status === "noAccess") return <NoAccess lang={language} />;
  const openId = (id: string) => setOpened(party.characters.find((character) => character.id === id));
  const close = () => setOpened(undefined);
  return (
    <div lang={language} style={pageStyle}>
      <div style={toolbarStyle}>
        <h1 id={headingId} style={{ fontSize: 20, fontWeight: 600, margin: 0 }}>
          {t.gm.party}
        </h1>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input
            type="checkbox"
            checked={party.voiceOnly}
            onChange={(event) => partyActions.showVoiceOnly(event.currentTarget.checked)}
          />
          {t.gm.voiceOnly}
        </label>
        <Button variant="outline" onClick={partyActions.refresh}>
          {t.gm.refresh}
        </Button>
      </div>
      <PartyStatus party={party} />
      {party.characters.length > 0 && (
        <PartyTable labelledBy={headingId} characters={party.characters} users={users} onOpen={openId} />
      )}
      {/* The host draws the panel outside the page, so it carries the language itself. */}
      <Sheet open={opened !== undefined} onOpenChange={(isOpen) => isOpen || close()}>
        <SheetContent lang={language} close={close} style={sheetStyle} onEscapeKeyDown={(event) => cardEscape.current?.(event)}>
          {opened && party.deletedIds.includes(opened.id) && <Deleted />}
          {opened && !party.deletedIds.includes(opened.id) && (
            <PartyEditor
              key={opened.id}
              character={opened}
              player={playerName(t, users, opened.ownerUserId)}
              listed={listed !== undefined}
              cardEscape={cardEscape}
              onSaved={setOpened}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function NoAccess({ lang }: { lang: string }) {
  const t = useTexts().gm;
  return (
    <div lang={lang} style={pageStyle}>
      <h1 style={{ fontSize: 20, fontWeight: 600, margin: 0 }}>{t.noAccess}</h1>
      <p>{t.noAccessText}</p>
    </div>
  );
}

function PartyStatus({ party }: { party: PartyState }) {
  const t = useTexts().gm;
  const inVoice = useStoreSelector((store) => store.currentVoiceChannelId) !== undefined;
  if (party.status === "loading") return <p>{t.loading}</p>;
  if (party.status === "failed") return <p style={errorStyle}>{t.loadFailed(party.error ?? "")}</p>;
  if (party.characters.length > 0) return null;
  if (!party.voiceOnly) return <p>{t.noCharacters}</p>;
  if (!inVoice) return <p>{t.notInVoice}</p>;
  return <p>{t.noneActive}</p>;
}

type TableProps = { labelledBy: string; characters: CharacterView[]; users: Users; onOpen: (id: string) => void };

function PartyTable({ labelledBy, characters, users, onOpen }: TableProps) {
  const t = useTexts();
  const headers = [t.gm.character, t.gm.player, t.pools.hp, t.pools.wp, t.gm.conditions, t.gm.movement, t.gm.damageBonus];
  return (
    <table aria-labelledby={labelledBy} style={{ borderCollapse: "collapse", width: "100%", fontSize: 14 }}>
      <thead>
        <tr>
          {headers.map((header) => (
            <th key={header} scope="col" style={{ ...cellStyle, ...mutedStyle, fontWeight: 500 }}>
              {header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {characters.map((character) => (
          <PartyRow key={character.id} character={character} player={playerName(t, users, character.ownerUserId)} onOpen={onOpen} />
        ))}
      </tbody>
    </table>
  );
}

function PartyRow({ character, player, onOpen }: { character: CharacterView; player: string; onOpen: (id: string) => void }) {
  const t = useTexts();
  return (
    <tr>
      <th scope="row" style={{ ...cellStyle, fontWeight: 600 }}>
        {/* the ui button keeps its text on one line, which would push the table past the page for a long name */}
        <Button variant="link" style={nameStyle} onClick={() => onOpen(character.id)}>
          {character.name}
        </Button>
        {character.active && (
          <>
            {" "}
            <Badge variant="outline">{t.common.active}</Badge>
          </>
        )}
      </th>
      <td style={cellStyle}>{player}</td>
      <td style={numberStyle}>
        <PoolReading pool={character.hp} />
        <DeathRollsLine character={character} style={deathRollsStyle} />
      </td>
      <td style={numberStyle}>
        <PoolReading pool={character.wp} />
      </td>
      <td style={cellStyle}>{conditionsText(t, character)}</td>
      <td style={numberStyle}>{character.movement}</td>
      <td style={cellStyle}>{damageBonusText(t, character)}</td>
    </tr>
  );
}

// The bar only repeats the numbers next to it.
function PoolReading({ pool }: { pool: Pool }) {
  const share = pool.max > 0 ? Math.min(1, pool.current / pool.max) : 0;
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", gap: 3, minWidth: 56 }}>
      <span>
        {pool.current} / {pool.max}
      </span>
      <span aria-hidden style={{ height: 3, borderRadius: 2, background: "var(--muted)" }}>
        <span style={{ display: "block", height: "100%", width: `${share * 100}%`, borderRadius: 2, background: "var(--foreground)" }} />
      </span>
    </span>
  );
}

function conditionsText(t: Texts, character: CharacterView): string {
  const active = CONDITIONS.filter((condition) => character.conditions[condition]).map((condition) => t.conditions[condition]);
  return active.length > 0 ? active.join(", ") : t.gm.noConditions;
}

function damageBonusText(t: Texts, character: CharacterView): string {
  const bonuses = (Object.entries(character.damageBonus) as [DamageBonusKey, DamageBonus][]).filter(([, bonus]) => bonus !== "none");
  return bonuses.length > 0 ? bonuses.map(([attribute, bonus]) => `${t.attributes[attribute]} ${t.damageBonuses[bonus]}`).join(", ") : t.gm.noDamageBonus;
}

function Deleted() {
  const t = useTexts().gm;
  return (
    <SheetHeader>
      <SheetTitle>{t.deleted}</SheetTitle>
      <SheetDescription role="status">{t.deletedText}</SheetDescription>
    </SheetHeader>
  );
}

type EditorProps = { character: CharacterView; player: string; listed: boolean; cardEscape: EscapeRef; onSaved: (view: CharacterView) => void };

// An unlisted character gets no pushes here, so the sheet says its values may be out of date.
function PartyEditor({ character, player, listed, cardEscape, onSaved }: EditorProps) {
  const t = useTexts().gm;
  const save = async (patch: CharacterPatch) => onSaved(await partyActions.update(character.id, patch));
  const header = (controls: ReactNode) => (
    <>
      <SheetHeader style={{ padding: 0 }}>
        <SheetTitle>{character.name}</SheetTitle>
        <IdentityLine character={character} />
        <SheetDescription>{t.playedBy(player)}</SheetDescription>
      </SheetHeader>
      {controls}
      {!listed && (
        <p role="status" style={{ margin: 0, fontWeight: 600 }}>
          {t.unlisted}
        </p>
      )}
    </>
  );
  return <PatchEditor character={character} save={save} header={header} escape={cardEscape} />;
}
