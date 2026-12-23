import { expect, test } from "bun:test";
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import { roll } from "../dice/dice";
import { de } from "../texts/de";
import { fakeContext } from "./fake-context";
import { HELP_LINES, HELP_SHORT, registerHelp, ROLL_EXAMPLES } from "./help";
import { languagesOf } from "./language";

const invoker: TInvokerContext = { userId: 4, source: "chat", locale: "en", channelId: 3 };
const SHORT_LIMIT = 160;

function setup() {
  const fake = fakeContext({ users: [{ id: 4, roleIds: [2] }], gmRole: 5 });
  registerHelp(fake.ctx, languagesOf(fake.ctx, () => fake.settings.language));
  const help = fake.commands.get("help-gamemaster")!;
  return { fake, help, run: () => help.executes(invoker, undefined) };
}

test("help-gamemaster is ephemeral and takes no arguments", () => {
  const { help } = setup();

  expect(help.ephemeral).toBe(true);
  expect((help as { args?: unknown }).args).toBeUndefined();
});

test("help-gamemaster describes itself so the composer shows what it does", () => {
  const { help } = setup();

  expect((help as { description?: string }).description).toMatch(/plugin/);
});

test("help-gamemaster answers any plugin user with the short text and posts nothing", async () => {
  const { fake, run } = setup();

  const answer = await run();

  expect(answer).toBe(HELP_SHORT.en);
  expect(fake.messages.size).toBe(0);
  expect(fake.pushes).toEqual([]);
  expect(fake.stored.size).toBe(0);
});

test("help-gamemaster answers a caller who chose German in German, and one who chose English on a German server in English", async () => {
  const { fake, run } = setup();
  fake.userData.set(4, { language: "de" });
  const german = await run();
  fake.settings.language = "de";
  fake.userData.set(4, { language: "en" });

  expect([german, await run()]).toEqual([HELP_SHORT.de, HELP_SHORT.en]);
});

test("the short answer fits the host's four-second toast and names the page, roll with term and combat with sub, in each language", () => {
  expect(HELP_SHORT).toEqual({
    en: 'Characters and help: "Dragonbane" page in the sidebar. Dice: /roll, term = 2d6+1. Game master: join voice with the players, then /combat, sub = start.',
    de: "Charaktere und Hilfe: Seite „Dragonbane“ in der Seitenleiste. Würfel: /roll, term = 2d6+1. Spielleitung: mit Spielern in Voice, dann /combat, sub = start.",
  });
  expect([HELP_SHORT.en.length <= SHORT_LIMIT, HELP_SHORT.de.length <= SHORT_LIMIT]).toEqual([true, true]);
});

test("the full text explains the form, the page, roll with term, check with value and mode, combat with sub, who and with, the help command, the game master role, notifications, the voice sheet, the voice card and its limits, the sheet's skill rolls, the advancement mark, the push, the tabs, the weapon rolls, the abilities, the cards, the rests, taking a roll back and the death rolls", () => {
  expect(HELP_LINES.en).toEqual([
    "Game master helper for pen and paper sessions.",
    "Commands open a small form: type the command, press Enter, fill in the fields and send.",
    'Page "Dragonbane": create a character, set it as active, edit or delete it; its name is used in the combat order.',
    "/roll: dice for the whole channel; in the field term type e.g. d20, 2d6+1 or 3d6 + 2.",
    "/check: a check for the whole channel; type the skill value in the field value and, if you have one, boon or bane in mode.",
    'Secret roll (/roll, /check): set secret = Yes; only you and the game master see the result, nothing is posted, and the game master finds it under "Secret rolls" in the top bar.',
    "/combat (game master only): join the voice channel with your players, then type /combat, set sub to start; everyone in it takes part, you do not.",
    "sub = add and who = Goblin_Chief adds an NPC after start (underscore for a space).",
    "sub = next, swap (who = 1, with = 3) and end do the rest.",
    "/help-gamemaster shows a short reminder; press Enter twice (choose, then send).",
    'Game master: the server owner, plus the role set in the plugin setting "Game master role".',
    'The "your turn" notification needs plugin notifications switched on in your client.',
    "In a voice channel, the character sheet button at the bottom of the left sidebar, beside camera and screen share, opens your active character: HP, WP and conditions change with one click and are saved at once.",
    "Your voice card shows everyone in the channel your active character's name, HP, WP and conditions; to show nothing, choose No character in the voice sheet or press Deselect on the Dragonbane page; the character stays as it is.",
    'Server owner: the plugin setting "Voice channels with character values" limits these values to the channels you play in.',
    'During a combat the voice card of the player whose turn it is says "On turn", in every voice channel and without a character too.',
    "In the sheet, a click on a skill rolls a check into the channel you have open; choose Boon or Bane first if one applies; a Dragon or Demon marks the skill for advancement; an active condition gives a bane to the skills and attacks of its attribute and Sickly to the death roll, shown on them before the click; a boon cancels it, a second bane adds a die.",
    "After a failed roll in the sheet, a condition button below the result rolls it once more and gives your character that condition.",
    "The voice sheet has tabs: Skills holds skills and abilities, Fight shows movement, damage bonus, armor, helmet and weapons, Gear holds coins and items, Notes your notes; the sheet opens on the tab you used last on this device.",
    "In the tab Fight and on a weapon's card, Attack rolls the weapon's skill and Damage its damage with your damage bonus, each button saying what it rolls; for a weapon of your own pick its skill first; extra damage from a Dragon is not added.",
    'During a combat Fight also shows the initiative order, and while it is your turn the tab itself says "Your turn", whichever tab is open.',
    "In the tab Gear, −1 and +1 change a coin or an item's quantity, a coin's number can be typed over, Add puts in a new item, and Undo brings back a removed one until you change the tab; everything is saved at once.",
    "In the tab Notes, write straight into the field: it saves by itself a second after you stop typing and when you leave it; if the game master changed the notes meanwhile, you choose which text stays.",
    "On the sheet, Abilities lists your innate and heroic abilities with their WP cost; Use beside one in the voice sheet spends its WP.",
    "On the Dragonbane page a click on an entry opens its card beside the sheet, or in its place on a narrow page; in the voice sheet the arrow at the end of a row opens it.",
    "In the voice sheet, Rest beside the choice of character opens the three rests: the button of one rolls its dice, adds the HP and WP, takes off the conditions it heals and says so in the open channel; the plugin does not count how often you rest in a shift.",
    "Take back beside the result in the voice sheet undoes your last roll, push or rest: your character gets back what it changed, and the message in the channel stays, marked as taken back.",
    "At 0 HP the voice sheet counts death rolls, up to three successes and three failures: Death roll in the tabs Skills and Fight rolls against your CON and counts it, a Dragon or Demon twice; a click on a circle corrects a count; damage at 0 HP counts as a failure, and HP above 0 resets them.",
    "Unofficial fan project: not affiliated with or endorsed by Free League Publishing; Dragonbane is a trademark of Free League Publishing, named here only to say which game this plugin supports.",
  ]);
});

test("the German text says the same in as many lines, in the same order, with the game's German terms", () => {
  expect(HELP_LINES.de).toEqual([
    "Spielleitungs-Helfer für Pen-and-Paper-Runden.",
    "Befehle öffnen ein kleines Formular: den Befehl tippen, Enter drücken, die Felder ausfüllen und senden.",
    "Seite „Dragonbane“: einen Charakter anlegen, als aktiv setzen, bearbeiten oder löschen; sein Name steht in der Kampfreihenfolge.",
    "/roll: Würfel für den ganzen Kanal; ins Feld term z. B. d20, 2d6+1 oder 3d6 + 2 tippen.",
    "/check: eine Probe für den ganzen Kanal; den Fertigkeitswert ins Feld value tippen und, falls einer gilt, boon (Vorteil) oder bane (Nachteil) ins Feld mode.",
    "Geheimer Wurf (/roll, /check): secret = Yes setzen; nur du und die Spielleitung sehen das Ergebnis, nichts wird gepostet, und die Spielleitung findet es unter „Geheime Würfe“ in der oberen Leiste.",
    "/combat (nur Spielleitung): mit den Spielern in den Voice-Kanal gehen, dann „/combat“ wählen und sub auf start setzen; alle darin machen mit, du nicht.",
    "sub = add und who = Goblin_Chief fügen nach dem Start einen NSC hinzu (Unterstrich statt Leerzeichen).",
    "sub = next, swap (who = 1, with = 3) und end erledigen den Rest.",
    "/help-gamemaster zeigt eine kurze Erinnerung; zweimal Enter drücken (wählen, dann senden).",
    "Spielleitung: der Besitzer des Servers und dazu die Rolle aus der Plugin-Einstellung „Game master role“.",
    "Die Benachrichtigung „Du bist dran“ braucht eingeschaltete Plugin-Benachrichtigungen in deinem Client.",
    "Im Voice-Kanal öffnet der Knopf für den Charakterbogen unten in der linken Seitenleiste, neben Kamera und Bildschirmfreigabe, deinen aktiven Charakter: TP, WP und Zustände ändern sich mit einem Klick und werden sofort gespeichert.",
    "Deine Voice-Kachel zeigt allen im Kanal Name, TP, WP und Zustände deines aktiven Charakters; soll nichts erscheinen, wähle „Kein Charakter“ im Charakterbogen am Voice-Kanal oder „Abwählen“ auf der Seite Dragonbane; der Charakter bleibt unverändert.",
    "Besitzer des Servers: Die Plugin-Einstellung „Voice channels with character values“ beschränkt diese Werte auf die Kanäle, in denen ihr spielt.",
    "Im Kampf trägt die Voice-Kachel des Spielers, der an der Reihe ist, „Am Zug“, in jedem Voice-Kanal und auch ohne Charakter.",
    "Im Bogen würfelt ein Klick auf eine Fertigkeit eine Probe in den offenen Kanal; wähle vorher Vorteil oder Nachteil, falls einer gilt; ein Drache oder Dämon markiert die Fertigkeit für eine Steigerung; ein aktiver Zustand gibt den Fertigkeiten und Angriffen seines Attributs einen Nachteil, Kränkelnd auch dem Todeswurf, und er steht vor dem Klick dabei; ein Vorteil hebt ihn auf, ein zweiter Nachteil gibt einen Würfel mehr.",
    "Nach einem misslungenen Wurf im Bogen würfelt ein Zustandsknopf unter dem Ergebnis ihn einmal neu und gibt deinem Charakter diesen Zustand.",
    "Der Charakterbogen am Voice-Kanal hat Reiter: „Fertigkeiten“ mit Fertigkeiten und Fähigkeiten, „Kampf“ mit Bewegung, Schadensbonus, Rüstung, Helm und Waffen, „Gepäck“ mit Münzen und Gegenständen, „Notizen“ mit deinen Notizen; er öffnet sich mit dem Reiter, den du auf diesem Gerät zuletzt benutzt hast.",
    "Im Reiter „Kampf“ und auf der Karte einer Waffe würfelt „Angriff“ die Fertigkeit der Waffe und „Schaden“ ihren Schaden mit deinem Schadensbonus, und jeder Knopf sagt, was er würfelt; bei einer eigenen Waffe wähle zuerst ihre Fertigkeit; zusätzlicher Schaden durch einen Drachen kommt nicht dazu.",
    "Im Kampf zeigt „Kampf“ auch die Initiative-Reihenfolge, und solange du an der Reihe bist, steht „Du bist dran“ am Reiter selbst, egal welcher offen ist.",
    "Im Reiter „Gepäck“ ändern −1 und +1 eine Münzsorte oder die Anzahl eines Gegenstands, die Zahl der Münzen lässt sich überschreiben, „Hinzufügen“ legt einen neuen Gegenstand dazu, und „Rückgängig“ holt einen entfernten zurück, bis du den Reiter wechselst; alles wird sofort gespeichert.",
    "Im Reiter „Notizen“ schreibst du direkt ins Feld: Es speichert von selbst, eine Sekunde nach dem letzten Tastendruck und wenn du es verlässt; hat die Spielleitung die Notizen inzwischen geändert, wählst du, welcher Text bleibt.",
    "Im Bogen stehen unter „Fähigkeiten“ deine angeborenen Fähigkeiten und Heroischen Talente mit ihren WP-Kosten; „Einsetzen“ neben einer davon im Charakterbogen am Voice-Kanal zieht ihre WP-Kosten ab.",
    "Auf der Seite Dragonbane öffnet ein Klick auf einen Eintrag seine Karte neben dem Bogen, auf einer schmalen Seite an dessen Stelle; im Charakterbogen am Voice-Kanal öffnet sie der Pfeil am Ende einer Zeile.",
    "Im Charakterbogen am Voice-Kanal öffnet „Rasten“ neben der Charakterwahl die drei Rasten: der Knopf einer Rast würfelt, trägt TP und WP ein, nimmt die geheilten Zustände weg und meldet es im offenen Kanal; wie oft du je Tagesabschnitt rastest, zählt das Plugin nicht mit.",
    "„Zurücknehmen“ neben dem Ergebnis im Bogen am Voice-Kanal macht deinen letzten Wurf, dein letztes Strapazieren oder deine letzte Rast rückgängig: Dein Charakter bekommt zurück, was sich dadurch geändert hat, und die Nachricht im Kanal bleibt, als zurückgenommen markiert.",
    "Bei 0 TP zählt der Charakterbogen am Voice-Kanal Todeswürfe, bis zu drei Erfolge und drei Fehlschläge: „Todeswurf“ in den Reitern „Fertigkeiten“ und „Kampf“ würfelt gegen deine KON und zählt den Wurf, einen Drachen oder Dämon doppelt; ein Klick auf einen Kreis berichtigt den Stand; Schaden bei 0 TP zählt als Fehlschlag, und TP über 0 setzen sie zurück.",
    "Inoffizielles Fan-Projekt: nicht mit Free League Publishing verbunden und nicht von ihr unterstützt; Dragonbane ist eine Marke von Free League Publishing und wird hier nur genannt, um zu sagen, welches Spiel das Plugin unterstützt.",
  ]);
  expect(HELP_LINES.de.length).toBe(HELP_LINES.en.length);
});

test("the German help quotes the voice sheet's buttons, the top bar's list and the turn notification as they show", () => {
  const text = HELP_LINES.de.join(" ");

  for (const label of [de.voice.use, de.voice.noneActive, de.voice.tabs.skills, de.voice.tabs.fight, de.voice.attack("", 0).split(" ")[0]!, de.sheet.damage, de.page.deactivate, de.secret.title, de.common.yourTurn, de.rest.open]) {
    expect({ label, quoted: text.includes(`„${label}“`) }).toEqual({ label, quoted: true });
  }
});

test("the fan notice stays the last line in each language, so later help sentences go in front of it", () => {
  expect(HELP_LINES.en.at(-1)).toBe(
    "Unofficial fan project: not affiliated with or endorsed by Free League Publishing; Dragonbane is a trademark of Free League Publishing, named here only to say which game this plugin supports.",
  );
  expect(HELP_LINES.de.at(-1)).toBe(
    "Inoffizielles Fan-Projekt: nicht mit Free League Publishing verbunden und nicht von ihr unterstützt; Dragonbane ist eine Marke von Free League Publishing und wird hier nur genannt, um zu sagen, welches Spiel das Plugin unterstützt.",
  );
});

test.each(["en", "de"] as const)("every roll example is in the %s roll line and rolls once typed into the term field", (language) => {
  const rollLine = HELP_LINES[language].find((line) => line.startsWith("/roll:"))!;

  expect(ROLL_EXAMPLES).toContain("3d6 + 2");
  for (const example of ROLL_EXAMPLES) {
    expect(rollLine).toContain(example);
    expect(() => roll(example, () => 1)).not.toThrow();
  }
});

test("the server's help lines are the shared module's, which imports nothing", async () => {
  const shared = await import("../help-text");

  expect(HELP_LINES === shared.HELP_LINES && ROLL_EXAMPLES === shared.ROLL_EXAMPLES).toBe(true);
  expect(await Bun.file(new URL("../help-text.ts", import.meta.url)).text()).not.toMatch(/^\s*import\b|\bfrom\s*["']/m);
});

test("the short answer points to the Help area of the page in each language", () => {
  expect(HELP_SHORT.en).toMatch(/help.*"Dragonbane" page/);
  expect(HELP_SHORT.de).toMatch(/Hilfe.*Seite „Dragonbane“/);
});

test.each(["en", "de"] as const)("the short roll example in %s is valid dice notation", (language) => {
  expect(() => roll(HELP_SHORT[language].match(/term = (\S+?)\./)![1]!, () => 1)).not.toThrow();
});
