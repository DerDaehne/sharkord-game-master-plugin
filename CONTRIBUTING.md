# Contributing

This repository is public. Nothing internal or personal may reach it: no secrets, no personal
names or private e-mail addresses, no local paths, no references to private planning tools.
A privacy gate checks this locally and in CI.

## The privacy gate

Run it before every commit and before every push:

```sh
scripts/scan-secrets.sh
```

It takes no arguments, works in a git worktree too, and exits non-zero on any hit. Every hit
names the file and line or the commit, and how to fix it.

It runs three parts:

1. **gitleaks** over the full history and over staged and unstaged changes. The script uses
   `gitleaks` from `PATH` and falls back to `nix shell nixpkgs#gitleaks`.
2. **Built-in checks** over all files that git does not ignore and over every commit not yet on
   `origin/main`, each commit on its own:
   - board references: knowledge-base note slugs in file names and contents, comment ids, and
     ticket ids in code comments, test names and Markdown (a ticket id belongs only at the end of
     a commit subject, as `(#<id>)`);
   - German comments, test names and commit messages (quoted product texts are fine);
   - local home paths;
   - author or committer addresses other than GitHub's noreply ones.

   The output names how many files and commits were checked, so a scan that saw nothing
   stands out.
3. **Private patterns** from `.privacy-patterns` in the repository root, one extended regular
   expression per line (format: `.privacy-patterns.example`). The file is gitignored and never
   committed. In a git worktree, a `.privacy-patterns` in the worktree wins; otherwise the main
   checkout's file is used. The patterns are checked against the files changed against
   `origin/main`, staged or not (a new untracked file only once it is added with `git add`), and
   against every unpushed commit with its message, author and committer. A hit names the file
   and line or the commit and the pattern's number, never the pattern text. Without the file
   this part passes with a notice.

`SCAN_SECRETS_SKIP_GITLEAKS=1` skips part 1, for example where gitleaks already ran.

## CI

`.github/workflows/privacy.yml` runs on every push to `main` and every pull request: gitleaks as
a pinned release binary with a SHA256 check, the script's regression tests, and the built-in
checks. To update gitleaks, change `GITLEAKS_VERSION` and `GITLEAKS_SHA256` together, the latter
taken from the release's `checksums.txt`.

`.github/workflows/ci.yml` runs on every push to `main`, every pull request and every push to a
branch under `ci-proof/`. It installs Bun as a pinned release binary with a SHA256 check, runs
`bun run setup`, and then the same commands you run locally, each as its own named step:

```sh
bun run check-types   # step "Type check"
bun test              # step "Tests"
bun run build         # step "Build"
```

A step "Lockfile drift" before them fails when `bun run setup` changed `bun.lock` or
`package.json`: commit the lockfile. The first red step ends the job, so its name says which check
failed; repeat that command locally. There is no cache.

To update Bun, change `BUN_VERSION` and `BUN_SHA256` in `ci.yml` together: take the SHA256 of
`bun-linux-x64.zip` from the release's `SHASUMS256.txt`, and keep the version in line with
`@types/bun` in `package.json` and the Bun that Sharkord itself runs under.

To try the workflow without a pull request, push a throwaway branch such as `ci-proof/my-check`,
open the run under Actions, then delete the branch (`git push origin --delete ci-proof/my-check`).
Never merge it; the logs and commit SHAs stay public, so put nothing sensitive in it.

## Changing the gate

The regression tests run in a throwaway repository and never read `.privacy-patterns`:

```sh
bash scripts/scan-secrets.test.sh
```

Add a test for every check you add or change, and make sure it fails when the check is broken.

## Tests

In client tests, never put a DOM element or a list of elements into `expect(...)` except with
`toBeDefined`. When such an assertion fails, bun prints the whole element with its React fiber
graph: 1.4 GB of memory and 675 MB of output on a small tree. Compare a boolean or a number instead:

```ts
expect(rowOf("Brann") === undefined).toBe(true);
expect(container.querySelectorAll("li").length).toBe(2);
```

`bun run check-types` enforces this (`src/client/expect-guard.ts`).

## Trying a change in the dev server

To become owner in the dev server, run `window.useToken("<token>")` in the client console with
the token the server logs at its first start; then turn on "Plugins" under Server Settings,
General, press "Save Changes", and give a player's role "Use plugins" (the default Member role
lacks it).

## Versions

`version` in `package.json` follows [Semantic Versioning](https://semver.org). Before 1.0.0:

- **Minor** (0.1.0 → 0.2.0): a new feature, or a change people have to act on or cannot undo by
  installing the older build: the way characters are stored, a command's name, the Sharkord
  version the plugin needs.
- **Patch** (0.1.0 → 0.1.1): everything else, above all fixes.

From 1.0.0 on, the changes people have to act on or cannot undo raise the major number.

Every build that goes onto a server gets its own number, even for one small fix: Sharkord loads the
plugin's client code by version, so a page that is already open keeps the old code when the number
stays the same.

To make a version: raise `version` in `package.json` (the build puts it in place of the 0.0.0 in
`manifest.json`), add its entry at the top of `CHANGELOG.md`
(a test compares the two), commit both, and once CI is green tag that commit:

```sh
git tag -a v0.2.0 -m "v0.2.0"
git push origin v0.2.0
```

## Commits

- Commit with your GitHub noreply address (`git config user.email`).
- Write code, comments, test names and commit messages in English.
