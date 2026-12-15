// Deep imports, as on the Dragonbane page: the ui barrel breaks the type check.
import { useStoreSelector } from "@sharkord/plugin-sdk/client";
import { Button } from "@sharkord/ui/src/components/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@sharkord/ui/src/components/sheet";
import { useId, useState, type CSSProperties } from "react";
import { CONDITION_ATTRIBUTE, type CharacterPatch, type CharacterView, type ConditionKey, type Pool } from "../contract";
import { withPatch } from "./character-list";
import { ACTIVE_MARK, useActionErrors } from "./dragonbane-page";
import { partyActions, useParty, type PartyState } from "./party-store";
import { CharacterSheet } from "./sheet/blocks";

const CONDITIONS = Object.keys(CONDITION_ATTRIBUTE) as ConditionKey[];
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
const sheetStyle: CSSProperties = { width: "min(760px, 100vw)", maxWidth: "none", overflowY: "auto", padding: 16 };

type Users = { id: number; name: string }[];

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function playerName(users: Users, userId: number): string {
  return users.find((user) => user.id === userId)?.name ?? `Unknown user (#${userId})`;
}

export function GmPage() {
  const party = useParty();
  const users = useStoreSelector((store) => store.users);
  const [openId, setOpenId] = useState<string>();
  const headingId = useId();
  if (party.status === "noAccess") return <NoAccess />;
  const opened = party.characters.find((character) => character.id === openId);
  const close = () => setOpenId(undefined);
  return (
    <div style={pageStyle}>
      <div style={toolbarStyle}>
        <h1 id={headingId} style={{ fontSize: 20, fontWeight: 600, margin: 0 }}>
          Party
        </h1>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input
            type="checkbox"
            checked={party.voiceOnly}
            onChange={(event) => partyActions.showVoiceOnly(event.currentTarget.checked)}
          />
          Only my voice channel
        </label>
        <Button variant="outline" onClick={partyActions.refresh}>
          Refresh
        </Button>
      </div>
      <PartyStatus party={party} />
      {party.characters.length > 0 && (
        <PartyTable labelledBy={headingId} characters={party.characters} users={users} onOpen={setOpenId} />
      )}
      <Sheet open={openId !== undefined} onOpenChange={(isOpen) => isOpen || close()}>
        <SheetContent close={close} style={sheetStyle}>
          {opened ? <PartyEditor key={opened.id} character={opened} player={playerName(users, opened.ownerUserId)} /> : <Deleted />}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function NoAccess() {
  return (
    <div style={pageStyle}>
      <h1 style={{ fontSize: 20, fontWeight: 600, margin: 0 }}>No access</h1>
      <p>This page is for the game master. Ask the server owner for the game master role.</p>
    </div>
  );
}

function PartyStatus({ party }: { party: PartyState }) {
  const inVoice = useStoreSelector((store) => store.currentVoiceChannelId) !== undefined;
  if (party.status === "loading") return <p>Loading the party…</p>;
  if (party.status === "failed") return <p style={errorStyle}>Could not load the party: {party.error}</p>;
  if (party.characters.length > 0) return null;
  if (!party.voiceOnly) return <p>No characters yet. Players create theirs on the Dragonbane page.</p>;
  if (!inVoice) return <p>You are not in a voice channel. Join one, then refresh, to see the characters at your table.</p>;
  return <p>No one in your voice channel has an active character. Refresh after players join or pick one.</p>;
}

type TableProps = { labelledBy: string; characters: CharacterView[]; users: Users; onOpen: (id: string) => void };

function PartyTable({ labelledBy, characters, users, onOpen }: TableProps) {
  const headers = ["Character", "Player", "HP", "WP", "Conditions", "Movement", "Damage bonus"];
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
          <PartyRow key={character.id} character={character} player={playerName(users, character.ownerUserId)} onOpen={onOpen} />
        ))}
      </tbody>
    </table>
  );
}

function PartyRow({ character, player, onOpen }: { character: CharacterView; player: string; onOpen: (id: string) => void }) {
  return (
    <tr>
      <th scope="row" style={{ ...cellStyle, fontWeight: 600 }}>
        <Button variant="link" style={{ padding: 0, height: "auto" }} onClick={() => onOpen(character.id)}>
          {character.name}
        </Button>
        {character.active && <span style={mutedStyle}> {ACTIVE_MARK} active</span>}
      </th>
      <td style={cellStyle}>{player}</td>
      <td style={numberStyle}>
        <PoolReading pool={character.hp} />
      </td>
      <td style={numberStyle}>
        <PoolReading pool={character.wp} />
      </td>
      <td style={cellStyle}>{conditionsText(character)}</td>
      <td style={numberStyle}>{character.movement}</td>
      <td style={cellStyle}>{damageBonusText(character)}</td>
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

function conditionsText(character: CharacterView): string {
  const active = CONDITIONS.filter((condition) => character.conditions[condition]).map(capitalize);
  return active.length > 0 ? active.join(", ") : "None";
}

function damageBonusText(character: CharacterView): string {
  const bonuses = Object.entries(character.damageBonus).filter(([, bonus]) => bonus !== "none");
  return bonuses.length > 0 ? bonuses.map(([attribute, bonus]) => `${attribute} ${bonus}`).join(", ") : "None";
}

function Deleted() {
  return (
    <SheetHeader>
      <SheetTitle>Character deleted</SheetTitle>
      <SheetDescription role="status">It no longer exists; close this panel and pick another one.</SheetDescription>
    </SheetHeader>
  );
}

// Edits collect in a patch over the live character, as on the Dragonbane
// page, so a player's change to another field shows at once.
function PartyEditor({ character, player }: { character: CharacterView; player: string }) {
  const [pending, setPending] = useState<CharacterPatch>({});
  const draft = withPatch(character, pending);
  const { run, reset, busy, errors, formError } = useActionErrors(draft);
  const unsaved = Object.keys(pending).length > 0;
  const save = async () => {
    if (await run(() => partyActions.update(character.id, pending))) setPending({});
  };
  const discard = () => {
    setPending({});
    reset();
  };
  return (
    <>
      <SheetHeader style={{ padding: 0 }}>
        <SheetTitle>{character.name}</SheetTitle>
        <SheetDescription>Played by {player}</SheetDescription>
      </SheetHeader>
      <div style={toolbarStyle}>
        <Button disabled={!unsaved || busy} onClick={save}>
          Save
        </Button>
        <Button variant="outline" disabled={!unsaved || busy} onClick={discard}>
          Discard changes
        </Button>
        {unsaved && <span>Unsaved changes</span>}
      </div>
      {formError && (
        <p role="alert" style={errorStyle}>
          {formError}
        </p>
      )}
      <CharacterSheet character={draft} errors={errors} onChange={(patch) => setPending((current) => withPatch(current, patch))} />
    </>
  );
}
