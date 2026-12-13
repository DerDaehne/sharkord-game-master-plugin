# Sharkord Game Master Plugin

A [Sharkord](https://github.com/Sharkord/sharkord) plugin for running pen & paper
role-playing sessions on your own server: character sheets you can pop up during
a voice session, dice rolls straight from the sheet, live party status on the
voice cards, and a game master view with initiative tracking.

The first rule set it targets is the Dragonbane RPG.

## Status

Exploration. So far the plugin only proves the toolchain: one page and one
server action. Sharkord and its plugin SDK are in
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

```bash
nix develop               # Bun and git; or bring your own Bun
bun run setup             # pinned checkouts, links, and a .env pointing at the dev server
bun run install-plugin    # builds dist/game-master/ and copies it into the dev server
```

Then start Sharkord's dev server and client in two terminals:

```bash
cd .repos/sharkord/apps/server && bun dev   # port 4991
cd .repos/sharkord/apps/client && bun dev   # http://localhost:5173
```

In the client, open Server Settings, turn on Plugins under General and save,
then enable Game Master under Plugins. A Dragonbane page appears in the
sidebar and shows the server's answer to the `ping` action. Load errors show up
under Server Settings, Plugins, Logs, and in the server output.

After every `bun run install-plugin`, restart the server to load the new build.

Other scripts: `bun run build` builds without installing, `bun run check-types`
type-checks, `bun test` runs the tests.

### Mock data

For a server with users, channels and messages (every mock user logs in with
the password printed by the script), stop the dev server and run:

```bash
cd .repos/sharkord/apps/server && bun run seed:mock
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
