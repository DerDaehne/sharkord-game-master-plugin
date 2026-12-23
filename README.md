# Sharkord Game Master Plugin

A [Sharkord](https://github.com/Sharkord/sharkord) plugin for running pen & paper
role-playing sessions on your own server: character sheets, dice rolls in the chat,
live party status on the voice cards, a game master page with the whole party,
and initiative tracking in the chat.

The first rule set it targets is the Dragonbane RPG.
It is an unofficial fan project, not affiliated with or endorsed by Free League Publishing;
see [Content and trademarks](#content-and-trademarks).

## Status

Early, and not yet a finished first release. Sharkord and its plugin SDK are in
alpha, and a plugin only loads on a server whose SDK version matches exactly, so
expect breakage between Sharkord releases.

What works:

- a "Dragonbane" page with your characters and their sheets, and a Help area
- abilities on the sheet, apart from the skills: innate and heroic ones, each
  with its kind and WP cost as the book gives it (a number, nothing, or a word
  such as "variable"); "Use" beside one in the character sheet beside the voice
  controls takes its WP off
- a card for every skill, ability, weapon, armor and item on the sheet: its
  values and, for the skills, heroic abilities, weapons, armor and gear of the
  game, a short text in this project's own words with the page in the German
  rulebook; what a thing costs, and where an ability or a weapon asks for
  something, whether the character has it
- death rolls: at 0 HP "Death roll" in the character sheet beside the voice
  controls rolls against CON into the open channel and counts the outcome, a
  Dragon or Demon twice; successes and failures show as circles, up to three each,
  which a click corrects; what follows is up to the table
- rests: "Rest" in the character sheet beside the voice controls rolls a round,
  stretch or shift rest, adds the hit points and willpower, takes off the
  conditions it heals and says so in the channel
- `/roll` for dice, shown as a card in the channel
- `/check` for a Dragonbane skill or attribute check with an optional boon or
  bane, shown as a card in the channel
- secret rolls: `secret` = Yes on `/roll` or `/check` shows the result only
  to you and the game master, who finds it under "Secret rolls" in the top bar
- `/combat` for the game master: an initiative order as a card in the channel,
  and a "your turn" notification
- a "GM" page with the live party
- the character's name, hit points, willpower and conditions on the voice cards,
  in every voice channel or only in the ones the server owner picks; during a
  combat the card of the player whose turn it is says "On turn"
- a character sheet beside the voice controls: hit points, willpower and
  conditions change with one click, a click on a skill rolls a check into the
  open channel and says its result, an active condition gives a bane to the
  skills, attacks and death roll it belongs to and shows on them before the click,
  a Dragon or Demon marks the skill for advancement, a failed check can be pushed
  once for a condition you choose, "Take back" undoes your last roll, and "Use" beside an ability spends its WP; the
  tab "Fight" shows movement, damage bonus, armor, helmet and weapons, each weapon
  with a button for its attack and one for its damage, and during a combat the
  initiative order, and says "Your turn" when it is; in "Gear" coins and items
  change with one click, with an undo for a removed one, and "Notes" saves what
  you type by itself; the whole sheet is edited on the page
- `/help-gamemaster` for a short reminder
- English and German: each user picks their own, an admin picks the one for the channel (see [Language](#language))

## Language

The plugin's pages, sheets, badges, notifications and chat cards come in
English and German. Each user picks one with the switch DE | EN, which sits in
two places: in the header of the "Dragonbane" page after "Help" (at the top
right while there is no character), and in the voice sheet under its title and
description. The choice is stored with the user on the server, so it holds after
a reload and on every device, and it switches every open part of
the plugin at once; a session that was already open elsewhere follows after a
reload. Without a choice the plugin follows the browser: the first of its
languages that is German or English, else English. The first time the plugin
opens in a browser for a user without a choice, it stores that browser language
as the choice, so the server answers in the language the user reads; from then
on it holds like a choice. A choice already stored is never replaced this way,
not even from an older session that was open elsewhere.

The user's language also holds for what only they read: the answers and errors
of the commands (the short message after `/roll`, `/check`, `/combat`
and `/help-gamemaster`) and the errors in the sheets. The code in front of an
error (`CHECK_BAD_VALUE: …`) and the field it names (`hp.max: …`) stay the same
in every language, so an error can be reported either way.

What everyone reads comes in one language for the whole server, set by an admin
under Server Settings, Game Master, Settings, "Language for chat and commands"
(English by default, so an update changes nothing):

- the text of the roll, check, push and initiative messages in the channel, and
  of a secret roll in the game master's list. It is read as each message is
  sent, so a change shows from the next one; a running initiative tracker
  changes its text at the next turn or round;
- the descriptions of the commands and their fields in the chat box. These
  change only after the plugin is switched off and on (see
  [Install or update by hand](#install-or-update-by-hand)), since registering a
  command again writes an error line to the plugin log.

The cards under a message (dice, check, initiative) are drawn by each reader in
their own language. So a German player on a server set to English reads the
English sentence of a roll and then the German card below it; that is intended,
the channel reads in one language. Screen readers read the sentences in the
channel with Sharkord's language, English, since Sharkord removes the language
mark from message text; the game master's list of secret rolls marks each roll
with its language. An error of the plugin is written to the plugin log in the
language of the user who got it, with its code in front.

Sharkord itself has no German, so its own menus and settings (the plugin's
settings form included) stay English, as do the page names "Dragonbane" and
"GM" in the sidebar, the command names, their form fields and the words typed
into them (`term`, `value`, `mode`, `boon`, `bane`, `sub`, `start`, `add` …).
Game terms follow the German rulebook (TP, WP, STÄ, Vorteil, Drache,
Strapazieren). What is stored is the same in both languages, so two players
with different languages see the same character.

## Requirements

- A Sharkord server v0.0.35 (plugin SDK v3). The server must have the same
  plugin SDK version as the build (`sdkVersion`
  in `dist/game-master/manifest.json`; the upload refuses another one with a
  message naming both), so this build does not load on v0.0.34 or older. Plugins
  must be switched on: Server Settings, General,
  "Plugins" switch, then "Save Changes". You need the "Manage plugins"
  permission to install the plugin (the server owner has it).
- **Players need the "Use plugins" permission.** The server owner always has it,
  but the default "Member" role does not. Without it a player sees neither the
  "Dragonbane" nor the "GM" page in the sidebar, `/roll` and `/check` are not
  offered, typing one is refused with "This command is not available.", dice, check and
  initiative cards show only as plain text, and there are no voice badges. On a new server, open Server
  Settings, Roles, pick "Member" (or the role your players have), switch on "Use
  plugins" and press "Save Changes". The pages appear for the players without a
  reload.
- **Who may roll and run a combat** is set under Server Settings, Game Master,
  Permissions: "Roll dice" covers `/roll`, `/check` and rolling and resting from the
  character sheet, "Run combat" covers `/combat` (the game master role is
  needed as well). Both are open to everyone with "Use plugins" until you pick
  "Specific roles"; the server owner always has both. The commands stay offered to
  everyone with "Use plugins"; a player without "Roll dice" gets "This command is
  not available." for `/roll` and `/check`, in English only, as it comes from
  Sharkord. The character sheet says in its own language that the player may not
  roll and has to ask an admin for "Roll dice".
- **Rolls and combat need a channel.** In a direct message `/roll` and
  `/check` answer with `ROLL_IN_DM` and `/combat` with `COMBAT_IN_DM`, and
  nothing is posted; a roll with `secret` and `/help-gamemaster` work there too.
- **Game master:** the server owner is always game master. To make others game
  master, pick a role under Server Settings, Game Master (shown below Plugins once
  the plugin is switched on), Settings, "Game master role". With no role picked,
  only the server owner is game master. Players see and edit only their own
  characters; a game master sees and edits all of them. The server checks this on
  every action, so hiding a page from a player is only cosmetic.
- **Where the voice cards show values** is set under Server Settings, Game Master,
  Settings, "Voice channels with character values". With none picked, every voice
  channel shows them. With some picked, the server sends no name, hit points,
  willpower or conditions to the people in any other voice channel, neither on
  the voice cards nor in the voice list; the character sheet beside the voice
  controls works everywhere, and during a combat the voice cards still say whose
  turn it is. A saved change applies at once. Pick voice channels:
  the list offers text channels too, which show no values. A picked channel that
  is deleted later stays in the list as an unknown one and does no harm, but
  remove it before you save another choice (Sharkord refuses the list
  otherwise); while only deleted ones are picked, no channel shows values.
- **A voice channel** for starting a combat (`/combat`, `sub` = `start`): the
  game master and the players join the same one. The game master does not take
  part in the initiative order.
- **The "your turn" notification** is optional; without it the turn still shows
  on the initiative card. A player gets it when all of these hold:
  - "Plugin Notifications" is switched on in their client under User Settings
    (the gear next to your name), Notifications, and saved with "Save Changes".
    It is off by default in the browser and on by default in the desktop app.
  - In the browser, the site is allowed to show notifications (the desktop app
    uses its own notifier).
  - The plugin may send notifications: by default it may, unless the server owner
    limited the "Notifications" capability in the plugin's permissions.
  - The player has "Use plugins".

## Install and update

The server keeps everything in its data folder: `./data` in Sharkord's Docker
example, `~/.config/sharkord` for the Linux binary (`$XDG_CONFIG_HOME/sharkord` if
set; `~/Library/Application Support/sharkord` on macOS, `%APPDATA%\sharkord` on
Windows), `.repos/sharkord/apps/server/data` for the dev server. The environment
variable `SHARKORD_DATA_PATH` overrides it. Below, `plugins/` and `db.sqlite` mean
the ones inside that folder.

**Read this first.** The plugin keeps its characters in the server's database,
but the server ties them to the plugin folder. If the folder `plugins/game-master`
disappears (deleted, renamed or moved), or you choose "Remove Plugin" in Server
Settings, Plugins, the server treats the plugin as uninstalled and deletes it
together with its data: **all characters are lost**, the settings "Game master
role", "Language for chat and commands" and "Voice channels with character
values" and the plugin's permissions are reset. This happens within seconds of the change, and at the next server start. The plugin has no export; back up the
server's data folder. Stop the server, then copy the whole data folder, or at
least `db.sqlite` together with the `db.sqlite-wal` and `db.sqlite-shm` files
next to it: the server keeps recent changes in `db.sqlite-wal`, so a copy of
`db.sqlite` alone can miss them. Back up before you rename, move or remove
anything.

### Build

Needs Bun and git, or prefix each command with `nix develop -c` (see
Development).

```bash
bun run setup   # once per clone: fetches the pinned Sharkord checkouts, see Development
bun run build
```

This writes `dist/game-master/` and the archive `dist/game-master-<version>.tar.gz`.
The version comes from `version` in `package.json`. [CHANGELOG.md](CHANGELOG.md) lists what
each version brings; how to number a new one is in [CONTRIBUTING.md](CONTRIBUTING.md#versions).

### Install by upload (recommended)

1. Server Settings, Plugins: drop the `.tar.gz` archive on the "Drop a plugin
   archive" area, or click it to pick the file. The size limit is 20 MB.
2. A dialog warns that plugins can run arbitrary code. After a few seconds
   "Install Plugin" becomes active; press it.
3. "Game Master" appears under Installed, switched off. A first upload does not
   switch it on: use the switch next to it.

To update, upload the archive of the newer build the same way. The server replaces
the files and reloads the plugin, which stays switched on, and the characters are
kept. The list shows the new version. Open windows take the new client code on
their own, without a reload, as long as the version number is a different one; a
build with the same number reaches a window only when the page is reloaded.
Either way the update closes an open character sheet and discards what is typed
into a form and not saved yet, so let the players save first.

### Install or update by hand

1. Copy the folder `game-master/` from `dist/` into the `plugins` folder inside
   the data folder. "Game Master" then appears under Installed in Server
   Settings, Plugins, switched off; switch it on.
2. To update, replace the files **inside** `plugins/game-master/` with the
   new build. Never delete, rename or move the folder itself (see the warning
   above). The list keeps showing the old version until you switch "Game Master"
   off and on again; that loads the new code and shows the new version, so a
   server restart is not needed. For open windows the same holds as after an upload.

### Upgrading the server from Sharkord v0.0.34

The upgrade changes the server's database and there is no way back to v0.0.34
with it, so back up the data folder first (see "Read this first" above). Leave
the folder `plugins/game-master` where it is the whole time.

1. Stop the server, back up the data folder, then update and start the server.
2. The plugin's older build does not load on v0.0.35: the server says it "was built
   for SDK v2, but this server runs SDK v3". Install this build as an update, by
   upload or by hand.
3. If "Game Master" is switched off under Server Settings, Plugins, switch it on.
   The upgrade switches a plugin off when an access rule was once saved for one of
   its commands or actions.
4. Open Server Settings, Game Master, Permissions. The upgrade removes those
   rules. Until you restrict "Roll dice" and "Run combat" there, both are open to
   everyone with "Use plugins" (`/combat` still needs the game master role).
5. Players reload the page.

The upgrade does not touch the characters, each user's language, the plugin's
settings and the rules for its pages and components.

### Going back to an older version

The version that added abilities to the sheet changed how a character is
stored, and so did the later one that added death rolls. A character from before
opens as it was, with no abilities or no death rolls yet, and is
stored the new way the next time it is saved: on a page, or by a quick change,
a roll that marks a skill for advancement or a push in the character sheet
beside the voice controls. A build from before such a change cannot read a
character saved since. If you install an older build again:

- the character is missing from its player's list on the "Dragonbane" page and
  from the party on the "GM" page; a page that still shows it from before
  cannot save it and says "This character was saved by a newer plugin version.
  Update the plugin.";
- if it is a player's active character, the older build quietly treats the
  player as having none: no hit points on the voice card, the character sheet
  beside the voice controls does not show it, a skill roll answers "You have no
  active character", and `/combat` names the player by their user name.

Nothing is deleted: install the newer build again and every character is back.
A character not saved since the update still works in the older build.
Players reload the page afterwards: a tab that still runs
the newer client code expects abilities and death rolls on every character and
does not work with what the older build sends.

### Renamed commands

From this version on the commands have their short names again: `/roll`, `/check` and
`/combat`. For a few versions they were called `/db-roll`, `/db-check` and `/db-combat`,
because older hosts ran any chat line whose first word was a command name, even without a
slash. Sharkord v0.0.35, which this version needs, posts a line without a slash as an
ordinary message.

- The old names are gone. A line like "/db-roll 2d6" now shows in the channel as an
  ordinary message that everyone can read; nothing is rolled.
- The permissions "Roll dice" and "Run combat" stay as the admin set them; nothing has to
  be set again.
- The activity log keeps the old entries under the old names.
- If the plugin's log shows a line ending in "is already registered by plugin '...' and
  will not be reachable from chat.", another plugin holds a command of the same name, and
  in chat the command reaches only one of the two: the plugin that was loaded first. The
  line stands in the log of the plugin that was loaded later, so look at both.

## Try it

You need two logins, each in its own browser session: a player and a game master
(the server owner, or someone with the "Game master role"). The server must be set
up as described under Requirements, and the plugin switched on.

### As a player

1. Open the "Dragonbane" page in the sidebar. With no character yet it shows
   "Your first character", a field "New character's name" and a "Getting started"
   help text.
2. Enter a name and press "Create character". Its sheet opens under a header with
   its name, "Active" (the first character you create is the active one) and its
   kin, profession and age once you fill them in. A bar with the sections stays at
   the top while you scroll, shows where you are and jumps to a section. You can
   have at most 10 characters.
3. The sheet shows as text and numbers under "Stats", "Skills", "Abilities",
   "Gear" and "Notes". Press "Edit sheet" to fill it in: the sheet becomes a
   form, and a bar "You have unsaved changes" with "Discard" and "Save" appears
   once you change something; press "Save". Save and Discard lead back to the
   read view, where "Saved" or "Changes discarded" shows beside "Edit sheet";
   what you type while a save is still running stays in the form as unsaved
   changes. "Done", in place of "Edit sheet" while nothing is changed, leads back
   without saving.
   Click a skill, an ability, a weapon's name, the armor, the helmet or an item to
   open its card in a column beside the sheet; a second click or Esc closes it. On
   a narrow page the card takes the sheet's place, and "Back" or Esc leads back.
4. Press "New character" in the header, enter a name and press "Create character"
   to make a second one; it opens at once. From two characters on, the header has
   a select to switch between them, the active one marked "Active". "Set as active"
   beside the name makes the shown character the active one. The active character
   is the one used for the voice badges and the initiative order.
5. To delete a character, open the "…" menu ("More actions") at the end of the
   header, choose "Delete character" and confirm with "Delete". The character and
   its sheet are gone for good.
6. Press "Help" in the header to show the introduction again.
   `/help-gamemaster` in a text channel answers with a short version in a
   pop-up that only you see.
7. In a text channel type `/roll` and press Enter. A small form opens; type the
   dice in the `term` field, for example `2d6+1` (also `d20` or `3d6-2+1d4`), and
   press the send button. A card with the dice and the total appears in the
   channel for everyone. A longer roll can be split over the optional
   `part2` to `part4` fields.
8. For a check, type `/check` and press Enter. In the form, type the skill or
   attribute value (0 to 20) in the `value` field, for example `12`, and `boon` or
   `bane` in the `mode` field if you have one (leave it empty otherwise, also when
   you have both), then send. A card appears in the channel for everyone: the d20
   (two with a boon or bane, the one that does not count dimmed), the value and
   the outcome as a word: Success, Failure, Dragon (a kept 1, always a success) or
   Demon (a kept 20, always a failure).
   For a secret roll or check, choose Yes in the last field, `secret`, of either
   form. Nothing appears in the channel; the result shows in a pop-up only you
   see, and goes to the game master (see "As the game master").
9. Join a voice channel. Your voice card shows your active character's name, hit
   points with a bar, willpower and conditions, once it has some; at 0 hit points
   it adds "down". The voice list shows hit points only, with the name when you
   point at them. Both follow your sheet when you save it. The server owner can
   limit this to some voice channels (see [Requirements](#requirements)).
10. In the voice channel, press the "Character sheet" button at the bottom of the
   left sidebar, beside camera and screen share (not in the bar in the middle of
   the voice channel). A panel opens on the right with your active character. In
   a window of at least 1024 px the chat and Sharkord's settings move over for it,
   so you can type and send beside it. Until you close the panel, the member list
   is hidden below 1536 px, and an open thread or voice chat sits below the channel
   where there is too little room beside it: below 1920 px, or below 2304 px with
   both open. Its top part stays in place while the rest scrolls: "HP" and "WP" each with a
   bar, the six conditions and the last roll's result. Type a number into "HP"
   or "WP" and press Enter or leave the field to set it (it is held to 0 and the
   maximum; Esc takes a typed number back), or press "−1" and "+1"; each
   condition is a button that is on or off. At 0 HP a line "Death rolls" appears
   below "HP", with three circles each for "Successes" and "Failures", and in the
   tabs "Skills" and "Fight" a button "Death roll" above the list. Press it once a
   round: it rolls against your CON into the open channel, with "Boon" or "Bane" if
   you chose one, and fills the next circle; a Dragon fills two successes, a Demon
   two failures. A death roll cannot be pushed. To correct a count click a circle
   yourself; a click on the last filled one takes it back. The plugin does not see
   damage taken at 0 HP, so click a failure for it. With HP above 0 the line and
   the button go and both counts start again at 0. After three successes or
   failures the button says "decided" and rolls no more; nothing else happens by
   itself: type the HP you regain into "HP". Every change is saved at once and
   shown on your voice card and the "GM" page. The tabs "Skills", "Fight", "Gear" and "Notes" end
   the top part and stay in view with it (the arrow keys move between them); the
   panel opens on the tab you used last on this device. "Skills" and "Fight" begin with "No boon
   or bane", "Boon" and "Bane" for the next roll (arrow keys here too); choose
   one first if it applies, it goes back to "No boon or bane" after each roll.
   An active condition adds a bane of its own to the skills based on its attribute,
   to attacks with them and, for Sickly, to the death roll; damage has none. It
   says so before you click, e.g. "bane from Dazed" in the row of "Sneaking", and
   the message in the channel names it too. It cancels a boon you chose, so one die
   falls; with a bane you chose, three fall and the highest counts. The row shows
   the condition's bane whatever you chose. The attribute of a skill on the
   "Dragonbane" page decides which condition gives it a bane; a skill you add there
   starts with STR, so set it.
   In the tab "Skills", grouped into core, weapon and secondary skills, a click on a
   skill rolls a check against its value: each row shows a dot if the skill is
   trained, its name, a bane from a condition, "◆" if it is marked for
   advancement, and its value. The card appears for everyone in
   the channel you have open, which the line "Rolls
   go to" names: the text channel you last opened, or the voice channel's chat if
   you opened that one, not necessarily the voice channel you are in. Rolls need
   an open text channel; in direct messages, the thread list or a plugin page the
   rows are locked. The result stands in the top part, e.g. "Rolled Sneaking
   (14): 17 · Failure": the skill, its value, the die and the outcome. A Dragon
   or a Demon marks the skill for advancement: the result adds "· ◆ marked for
   advancement", and the skill's row and the "Dragonbane" page show "◆"; on that
   page "Edit sheet" and its "Advancement" box clear it again. After a failure,
   "Push the roll and take a condition:" appears below the result with one button
   for each condition your character does not have yet: press the one to take.
   Your character takes the condition at once (your voice card and the "GM" page
   show it), and a second card, "… pushed Sneaking, taking Dazed, …", rolls the
   same check again with as many dice; the condition you just took counts from the
   next roll on. Only a failure can be pushed, not a Demon, and only once;
   the next roll ends the offer. Clicked the wrong thing? "Take back" beside the
   result undoes your last roll, whether skill, attack, damage, death roll, push or
   rest: what it changed on your character goes back, and its message stays in the
   channel, marked "Taken back". A value that changed since the roll stays as it is,
   and the result names it. A push taken back leaves the failed roll, which you can
   push again. It works until your next roll and while the sheet stays open, not
   after a change of character or a restart of the server, and not for `/roll` and
   `/check`. Under "Abilities", an ability with a WP cost has
   "Use · 3 WP": press it to take the cost off your WP (no card, no channel
   needed); with too few WP it is locked and says how many are missing. "passive"
   marks one without a cost. The arrow at the end of a skill's or an ability's row
   opens its card in place of the list, with the same roll or "Use" as the row;
   "Back" or Esc leads back to the list, a click on a tab does too. The tab
   "Fight" shows your movement, damage bonuses and the ratings of armor and
   helmet, and below them each weapon with its damage, range, durability and
   grip; the arrow beside armor, helmet or a weapon opens its card. Each weapon,
   and its card, has two buttons that say what they roll. "Attack · Swords 14"
   rolls the weapon's skill like a click on the skill, with the boon or bane you
   chose, the mark and the offer to push; a shield uses your best STR-based melee
   skill. "Damage 2d8 + d4" rolls the weapon's damage plus the damage bonus of the
   attribute that skill is based on, for ranged weapons too; a weapon with the
   feature "No damage bonus" (or "Kein Schadensbonus"), such as a crossbow, gets
   none. The result reads "Damage Broadsword: 11 (2d8 + d4)", and the card in the
   channel names the weapon. For a weapon the plugin does not know, pick its skill
   under "Skill" first: until then it has no attack and its damage no bonus; the
   choice is remembered on this device for this character. A damage such as "2d8",
   "2W8" or "D8+1" can be rolled; any other text shows "Damage not readable as a
   roll". Not included: the extra damage a Dragon on the attack can bring, a
   weapon's STR requirement, its durability and a change of grip; roll or note
   those yourself. During a combat the initiative order stands above all this, and
   while it is your turn the tab "Fight" itself says "Your turn", whichever tab
   you have open. In the tab
   "Gear", "−1" and "+1" change each coin and each item's quantity (1 to 999); a
   coin's number can also be typed over, as "HP" can. "Remove" takes an item out
   and leaves "Undo" in its row until you change the tab or close the panel. "Add
   item" suggests names while you type; Enter or "Add" puts the item in, or counts
   one up if you have it already. If a rest, a roll or the game master
   changed the same value just before you, in any tab, your change is not saved over
   it: the panel says, for example, "Not saved: HP changed in the meantime – please
   try again." and shows the new state. In the tab "Notes" you write straight into
   the field, up to 4000 characters. It saves by itself a second after the last
   key and at once when you leave the field, change the tab or close the panel; the
   line below says "Saved", "Saving…" or why it was not saved; the
   part above the tabs then says so too. Ten seconds without
   an answer from the server count as not saved. A text that could not be saved
   waits there until you reload the page, even while the panel is closed, and goes
   along with the next save. If the game master changed the notes while you were
   writing, nothing is overwritten: both texts show, and "Save my text" or "Take
   the other one" decides. The whole sheet is edited on the
   "Dragonbane" page: "Open the Dragonbane page" closes the panel and takes you
   there.
   "Rest", beside "Active character", opens a card with the three rests in place of
   the tab; each button says what it rolls. "Round rest · d6 WP" gives back WP only.
   "Stretch rest · d6 HP, d6 WP" also heals one condition: with one active it is
   picked already, with several choose it first. Tick "Someone tends to me" if
   another player succeeded at a Healing roll for you, and it rolls 2d6 for the HP.
   "Shift rest · everything" brings back all HP and WP and takes off every
   condition. The rest is saved at once, never above the maximum, and the result
   reads what you really gained, e.g. "Stretch rest: +4 HP, +2 WP, no longer
   scared"; the channel you have open gets a message with the dice. Like a roll, a
   rest needs an open text channel and the "Roll dice" permission, and it ends an
   offer to push. If the message cannot be posted, the rest still counts and the
   result says so. At 0 HP there is no rest: death rolls come first, in the tab
   "Skills" or "Fight". The plugin knows no shifts, so it does not stop you from
   resting twice in one; if a rest was interrupted, "Take back" undoes it until your
   next roll.
   "Active character" switches between your characters. "No character" there, or
   "Deselect" beside "Active" on the "Dragonbane" page, takes the values off your
   voice card for everyone at once; the character itself stays as it is, and
   choosing it again brings them back. The button,
   Esc (with no card open) or the close button closes the panel; a click elsewhere
   leaves it open, so you can still talk and type. With hotkeys turned on in your settings you can
   bind a key to "Toggle character sheet", in the panel or in Sharkord's hotkey
   settings.

### As the game master

1. Join the same voice channel as the players, who have an active character each.
2. In a text channel type `/combat` and press Enter. A form with the fields `sub`,
   `who`, `with` opens: type `start` in `sub` and send. Everyone in your voice
   channel except you takes part, named after their active character (or their
   user name). An initiative card appears in the channel: a round number, and
   every participant with a card from 1 to 10, lowest first; "On turn" marks
   whose turn it is. At most 10 can take part.
3. Run the other subcommands the same way:
   - `sub` = `add`, `who` = `Goblin_Chief` adds a non-player character after the
     start (an underscore stands for a space);
   - `sub` = `next` moves to the next turn; after the last one a new round begins
     and everyone draws a new card;
   - `sub` = `swap`, `who` = `1`, `with` = `2` swaps the cards of two positions;
   - `sub` = `end` ends the combat.

   After `start` and each `next`, the player whose turn it is gets a "your turn"
   notification (see Requirements); turns of non-player characters show only in
   the order, on the card and in the voice sheet, where your own row reads "Your
   turn".
   Anyone but the game master gets an error when using `/combat`.
4. Open the "GM" page: the party table lists every character with its player, hit
   points, willpower, conditions, movement and damage bonus, live as players
   change their sheets. At 0 HP the "HP" column also shows the death rolls, e.g.
   "Death rolls: 1/3 successes, 0/3 failures"; "Edit sheet" has a field for each
   count then. Click a
   name to open the whole sheet in a panel, to read; "Edit sheet" below "Played
   by" makes it a form to edit and save, and a click on an entry opens its card,
   as on the "Dragonbane" page. "Only my voice channel" narrows the list
   to the active characters of the people in your voice channel; after someone
   joins or leaves, press "Refresh". Players who open the page see "No access".
5. When someone rolls with `secret` = Yes (you too), a "Secret rolls" button
   appears in the top bar, with the number of rolls you have not looked at yet.
   It opens the latest 20 secret rolls of this session, newest first: time, who
   rolled, the roll and its result. With plugin notifications switched on (see
   Requirements) you also get a notification that says who rolled, but not the
   result, since it can show over a shared screen. The limits:
   - Only game masters who are online at that moment get the roll; there is no
     history, and reloading the page empties the list.
   - The button needs "Use plugins", like the rest of the plugin.
   - The server's activity log records that a command ran with `secret`, but not
     its result; whoever may read the log sees that someone rolled in secret.

## Development

The Sharkord plugin SDK, its UI kit and the plugin builder are not on npm.
`bun run setup` fetches them at pinned commits into `.repos/` (ignored by git)
and links them into `node_modules/`:

| Package | Source | Pinned commit |
| --- | --- | --- |
| `@sharkord/plugin-sdk`, `@sharkord/ui` | [Sharkord/sharkord](https://github.com/Sharkord/sharkord) (`packages/plugin-sdk`, `packages/ui`) | `0ab00eb30cfe7087b6c63fd7f96773974acac931` |
| `@sharkord/plugin-builder` | [Sharkord/plugin-builder](https://github.com/Sharkord/plugin-builder) | `d89aff8b0865994e17f13f056e80c81733c49f44` |

A plugin only loads on a server with the same SDK version, so the dev server
runs from the same Sharkord checkout. Bump both pins in `scripts/setup.ts`
together.

Each command runs from the repository root in any terminal; `nix develop -c`
provides Bun and git (with your own Bun, leave the prefix out):

```bash
nix develop -c bun run setup            # pinned checkouts, links, and a .env pointing at the dev server
nix develop -c bun run install-plugin   # builds dist/game-master/ and copies it into the dev server
nix develop -c bun run dev              # dev server on port 4991, client on http://localhost:5173
```

`bun run dev` keeps running; one Ctrl-C stops the server and the client.

To run several checkouts side by side, give each one its own `DEV_SLOT` from 0
to 9. It moves all three ports by that number:

| `DEV_SLOT` | Server | Client | Voice (TCP and UDP) |
|---|---|---|---|
| unset or 0 | 4991 | 5173 | 40000 |
| 1 | 4992 | 5174 | 40001 |
| 2 | 4993 | 5175 | 40002 |

```bash
DEV_SLOT=1 nix develop -c bun run dev   # client on http://localhost:5174
```

Each checkout keeps its own data and plugin folder, so `bun run install-plugin`
needs no slot. Two slots in one checkout would share that data; do not do that.
If the server log says `address already in use` for the voice port, any program's
outgoing connection may be holding it: start again with another slot.

Then, in the client at http://localhost:5173:

1. Enter any identity and password on the login page; this creates your
   account.
2. Run `useToken("dev")` in the browser console. On a dev server this token
   makes you the server owner; skip the setup wizard that opens, or fill it in.
3. Open Server Settings, turn on Plugins under General and press "Save
   Changes", then enable Game Master under Plugins.

The Dragonbane page appears in the sidebar; "Try it" above walks through it.
Other players need a role with "Use plugins" (see Requirements). Load errors show
up under Server Settings, Game Master, Logs, and in the server output.

Stop `bun run dev` (Ctrl-C) before every `bun run install-plugin` and start it
again afterwards. The dev server restarts itself whenever a file of a loaded
plugin in its `data/plugins` folder changes, and a restart in the middle of
replacing the plugin folder makes the host drop the plugin and its characters
(see the warning under Install and update). For the same reason, do not upload an
update to the dev server. To try the upload and update paths described above,
start the server without the file watcher instead of `bun run dev`, from the
repository root:

```bash
nix develop -c bun --cwd .repos/sharkord/apps/server ./src/index.ts      # server
nix develop -c bun run --cwd .repos/sharkord/apps/client dev             # client
```

Other scripts: `bun run build` builds without installing, `bun run check-types`
type-checks, `bun test` runs the tests. Client component tests render into a
happy-dom document that each client test file loads with `import "../test-dom"`.

### Mock data

For a server with users, channels and messages (every mock user logs in with
the password printed by the script), stop `bun run dev` and run:

```bash
nix develop -c bun run --cwd .repos/sharkord/apps/server seed:mock
```

It wipes `apps/server/data`, plugins included: run `bun run install-plugin`
again and re-enable the plugin afterwards.

## Content and trademarks

This is an unofficial fan project. It is not affiliated with, endorsed by or
sponsored by Free League Publishing. Dragonbane is a trademark of Free League
Publishing; this project uses the name only to say which game the plugin supports.

The repository contains no rules text, artwork or logos from the Dragonbane
books. Its content catalog holds short descriptions written for this project,
game values (numbers and game terms) and page references to the German edition.
Players enter the content of their own characters.

## License

[MIT](LICENSE)
