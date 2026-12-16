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

## Commits

- Commit with your GitHub noreply address (`git config user.email`).
- Write code, comments, test names and commit messages in English.
