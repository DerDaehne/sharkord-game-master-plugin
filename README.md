# Sharkord Game Master Plugin

A [Sharkord](https://github.com/Sharkord/sharkord) plugin for running pen & paper
role-playing sessions on your own server: character sheets you can pop up during
a voice session, dice rolls straight from the sheet, live party status on the
voice cards, and a game master view with initiative tracking.

The first rule set it targets is the Dragonbane RPG.

## Status

Exploration. So far the plugin has a character sheet page, a game master page
with the party, `/roll` and the character actions behind them. Sharkord and its plugin SDK are in
alpha, and a plugin only loads on a server whose SDK version matches exactly, so
expect breakage between Sharkord releases.

Planned for the first playable version:

- character sheet page and a pop-up sheet in the voice controls
- `/roll` with dice notation and roll-under checks (boons and banes)
- hit point, willpower and condition badges on voice cards
- game master page with the whole party, live
- card-based initiative tracker in chat

## Development

The Sharkord plugin SDK, its UI kit and the plugin builder are not on npm.
`bun run setup` fetches them at pinned commits into `.repos/` (ignored by git)
and links them into `node_modules/`:

| Package | Source | Pinned commit |
| --- | --- | --- |
| `@sharkord/plugin-sdk`, `@sharkord/ui` | [Sharkord/sharkord](https://github.com/Sharkord/sharkord) (`packages/plugin-sdk`, `packages/ui`) | `f794ac026f570b2c064ddfd92a6e977083e58c76` |
| `@sharkord/plugin-builder` | [Sharkord/plugin-builder](https://github.com/Sharkord/plugin-builder) | `01ecf2936298aeffdc0af368b741e39e091149d4` |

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

Then, in the client at http://localhost:5173:

1. Enter any identity and password on the login page; this creates your
   account.
2. Run `useToken("dev")` in the browser console. On a dev server this token
   makes you the server owner; skip the setup wizard that opens, or fill it in.
3. Open Server Settings, turn on Plugins under General and save, then enable
   Game Master under Plugins.

A Dragonbane page appears in the sidebar. Create a character there by name,
fill in its sheet and save; "Set as active" picks the character the voice
features will use. Other players need a role with "Use plugins" to see the
page. Load errors show up under Server Settings, Plugins, Logs, and in the
server output.

To roll dice for everyone in a channel, type `/roll 2d6+1` (or `d20`, `3d6-2+1d4`).
The composer shows one field per part of `/roll`: fill in `term` and click send,
or press Enter through the remaining fields.

After every `bun run install-plugin`, restart `bun run dev` to load the new build.

### Game master role

Players see and edit only their own characters. A game master sees and edits
every character. The server owner is always game master; to make others game
master, pick a role under Server Settings, Plugins, Game Master, Settings,
"Game master role". With no role picked, only the server owner is game master.
The server checks this on every character action, so hiding a page from a
player is only cosmetic.

The GM page lists the party: every character with its player, hit points,
willpower, conditions, movement and damage bonus, updated live as players
change their sheets. Click a name to open and edit the full sheet. "Only my
voice channel" narrows the list to the active characters of the people in your
voice channel; someone joining or leaving shows after Refresh. Players who open
the page see "No access".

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
Publishing.

The repository contains no rules text, artwork, logos or other material from
the Dragonbane books. Players enter the content of their own characters.

## License

[MIT](LICENSE)
