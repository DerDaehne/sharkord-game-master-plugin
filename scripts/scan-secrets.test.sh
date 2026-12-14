#!/usr/bin/env bash
# Regression tests for scripts/scan-secrets.sh — one case per checked behaviour. Runs in a
# throwaway repository under mktemp and touches neither the real worktree nor .privacy-patterns.
# bash scripts/scan-secrets.test.sh, also a CI step of its own in .github/workflows/privacy.yml
# (gitleaks is installed there, so the gitleaks scenarios cover the real call instead of
# only the local fallback). SCAN_SECRETS_SCRIPT=<file> tests another copy of the script (mutation probes).
set -euo pipefail
# Ignore the caller's global/system git config so a missing identity on an
# amend fails the same way here as on a runner with no identity configured.
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
repo_root="$(git rev-parse --show-toplevel)"
script="${SCAN_SECRETS_SCRIPT:-$repo_root/scripts/scan-secrets.sh}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

work="$tmp/work"
bare="$tmp/origin.git"

git init -q --bare "$bare"
git init -q "$work"
mkdir -p "$work/scripts"
cp "$script" "$work/scripts/scan-secrets.sh"
chmod +x "$work/scripts/scan-secrets.sh"
echo placeholder >"$work/tracked.txt" # stays tracked, for the unstaged scenario below
echo .privacy-patterns >"$work/.gitignore" # like the real repository
git -C "$work" -c user.name=t -c user.email=t@users.noreply.github.com add .gitignore scripts/scan-secrets.sh tracked.txt
git -C "$work" -c user.name=t -c user.email=t@users.noreply.github.com commit -q -m init
git -C "$work" remote add origin "$bare"
git -C "$work" push -q origin HEAD:main
git -C "$work" fetch -q origin

export SCAN_SECRETS_SKIP_GITLEAKS=1 # set to 0 per scenario where gitleaks itself is under test

pass=0
fail=0

reset_work() {
	# a throwaway repository under mktemp, unrelated to the real worktree — reset --hard is safe here
	git -C "$work" reset -q --hard origin/main
}

commit_as() {
	git -C "$work" -c user.name="$1" -c user.email="$2" commit -q -m "$3" "${@:4}"
}

commit_as_author() {
	# commit_as_author <author name> <author mail> <committer name> <committer mail> <message>
	git -C "$work" -c user.name="$3" -c user.email="$4" commit -q -m "$5" --author="$1 <$2>"
}

run_scan() {
	local dir="$1" got=0
	(cd "$dir" && bash scripts/scan-secrets.sh) >"$tmp/out.txt" 2>&1 || got=$?
	return "$got"
}

check() {
	local name="$1" want="$2" grep_for="${3:-}" dir="${4:-$work}" got=0
	run_scan "$dir" || got=$?
	if [ "$got" -ne "$want" ]; then
		echo "FAIL: $name — exit $got, expected $want" >&2
		sed 's/^/    /' "$tmp/out.txt" >&2
		fail=$((fail + 1))
		return
	fi
	if [ -n "$grep_for" ] && ! grep -qF "$grep_for" "$tmp/out.txt"; then
		echo "FAIL: $name — output lacks: $grep_for" >&2
		sed 's/^/    /' "$tmp/out.txt" >&2
		fail=$((fail + 1))
		return
	fi
	echo "ok: $name"
	pass=$((pass + 1))
}

# Like check, but the given string must be ABSENT from the output (e.g. the pattern text itself).
check_absent() {
	local name="$1" want="$2" absent="$3" dir="${4:-$work}" got=0
	run_scan "$dir" || got=$?
	if [ "$got" -ne "$want" ]; then
		echo "FAIL: $name — exit $got, expected $want" >&2
		sed 's/^/    /' "$tmp/out.txt" >&2
		fail=$((fail + 1))
		return
	fi
	if grep -qF "$absent" "$tmp/out.txt"; then
		echo "FAIL: $name — output must not contain: $absent" >&2
		sed 's/^/    /' "$tmp/out.txt" >&2
		fail=$((fail + 1))
		return
	fi
	echo "ok: $name"
	pass=$((pass + 1))
}

# --- what was checked ---

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
echo x >"$work/a.txt"
git -C "$work" add a.txt
commit_as Neutral neutral@users.noreply.github.com "feat: add a"
echo y >"$work/untracked.txt"
check "count: tracked and untracked files and unpushed commits are reported, ignored files are not" 0 \
	"Built-in checks: 5 files and 1 unpushed commits checked."
rm "$work/untracked.txt"

# --- private patterns ---

reset_work
printf 'ProbeSauber\n' >"$work/.privacy-patterns"
check "clean: no pattern matches" 0 "Privacy scan: no matches."

reset_work
rm -f "$work/.privacy-patterns" # reset_work only resets tracked files; this one is gitignored
check "no pattern file: the privacy part passes with a notice" 0 "No .privacy-patterns found"

reset_work
printf 'ProbeName\n' >"$work/.privacy-patterns"
echo "Contact: ProbeName lives here" >"$work/note.txt"
git -C "$work" add note.txt
check "working tree: match in file content" 1 "note.txt:1"
check "content hit: output names the pattern number" 1 "pattern #1"
check "privacy scan: output names how many patterns, files and commits were checked" 1 \
	"Privacy scan: 1 patterns against 1 changed files and 0 unpushed commits checked."
check_absent "content hit: output never contains the pattern text" 1 "ProbeName"
check_absent "content hit: output never contains the matched line content" 1 "lives here"

reset_work
printf 'Probe[T]rans\n' >"$work/.privacy-patterns" # bracket form: matches "ProbeTrans" but is a different string than the match
echo "ProbeTrans inside" >"$work/trans.txt"
git -C "$work" add trans.txt
commit_as probe probe@users.noreply.github.com "add a file"
git -C "$work" rm -q trans.txt
commit_as probe probe@users.noreply.github.com "remove the file again"
check "intermediate commit: empty net diff, content still found" 1 "trans.txt:1"
check_absent "commit content hit: output never contains the pattern text" 1 "Probe[T]rans"

reset_work
printf 'ProbeUmlaut\n' >"$work/.privacy-patterns"
echo "ProbeUmlaut inside" >"$work/Übersicht.md"
git -C "$work" add Übersicht.md
check "non-ASCII file name is not skipped" 1 "Übersicht.md:1"

reset_work
printf 'Probe[F]ilename\n' >"$work/.privacy-patterns" # bracket form: matches the file name but is a different string than it
echo x >"$work/ProbeFilename.txt"
git -C "$work" add ProbeFilename.txt
check "pattern in the file name itself, not only in the content" 1 "file name ProbeFilename.txt"
check_absent "working tree file name hit: output never contains the pattern text" 1 "Probe[F]ilename"

reset_work
printf 'Probe[R]ename\n' >"$work/.privacy-patterns" # bracket form: matches the file name but is a different string than it
echo x >"$work/ProbeRename.txt"
git -C "$work" add ProbeRename.txt
commit_as probe probe@users.noreply.github.com "add a file named after the probe"
git -C "$work" mv ProbeRename.txt safe.txt
commit_as probe probe@users.noreply.github.com "rename the file again"
check "file name only in an intermediate commit, renamed later" 1 "file name ProbeRename.txt (commit"
check_absent "commit file name hit: output never contains the pattern text" 1 "Probe[R]ename"

reset_work
printf 'ProbeCRLF\r\n' >"$work/.privacy-patterns"
echo "ProbeCRLF inside" >"$work/crlf.txt"
git -C "$work" add crlf.txt
check "pattern line with CRLF still works" 1 "crlf.txt:1"

reset_work
printf 'ProbeLastLine' >"$work/.privacy-patterns" # deliberately without a trailing newline
echo "ProbeLastLine inside" >"$work/lastline.txt"
git -C "$work" add lastline.txt
check "last pattern line without newline works" 1 "lastline.txt:1"

reset_work
printf 'ProbeBin\n' >"$work/.privacy-patterns"
printf 'x ProbeBin \000\001binary' >"$work/probe.bin"
git -C "$work" add probe.bin
check "match in a binary file with line number" 1 "probe.bin:1"

reset_work
printf 'ProbeCommitter\n' >"$work/.privacy-patterns"
echo x >"$work/c.txt"
git -C "$work" add c.txt
commit_as Neutral neutral@users.noreply.github.com neutral
git -C "$work" -c user.name=ProbeCommitter -c user.email=probecommitter@users.noreply.github.com commit -q --amend --no-edit
check "pattern only in the committer, not the author" 1 "commit message/author/committer"
check_absent "commit hit: output never contains the pattern text" 1 "ProbeCommitter"

reset_work
printf 'ProbeAuthor\n' >"$work/.privacy-patterns"
echo x >"$work/a.txt"
git -C "$work" add a.txt
commit_as_author ProbeAuthor probeauthor@users.noreply.github.com Neutral neutral@users.noreply.github.com neutral
check "pattern only in the author, not the committer" 1 "commit message/author/committer"

reset_work
printf 'ProbeMsg\n' >"$work/.privacy-patterns"
echo x >"$work/m.txt"
git -C "$work" add m.txt
commit_as Neutral neutral@users.noreply.github.com "neutral, ProbeMsg in the text"
check "pattern only in the commit message" 1 "commit message/author/committer"

reset_work
printf 'ProbeModified\n' >"$work/.privacy-patterns"
printf 'a\nprobemodified here\n' >>"$work/tracked.txt"
commit_as Neutral neutral@users.noreply.github.com "feat: touch tracked" -a
git -C "$work" checkout -q origin/main -- tracked.txt
commit_as Neutral neutral@users.noreply.github.com "feat: restore tracked" -a
check "commit content: another case in a modified tracked file, removed by the next commit" 1 \
	"in commit $(git -C "$work" rev-parse --short=7 HEAD~1), tracked.txt:3"

reset_work
printf 'ProbeUnstaged\n' >"$work/.privacy-patterns"
echo "ProbeUnstaged here" >>"$work/tracked.txt" # tracked, deliberately not staged
check "working tree: a pattern only in an unstaged change of a tracked file" 1 "tracked.txt:2"

reset_work
printf 'ProbeCase\n' >"$work/.privacy-patterns"
echo "probecase in lower case" >"$work/case.txt"
git -C "$work" add case.txt
check "pattern is case-insensitive" 1 "case.txt:1"

reset_work
printf 'foo(\n' >"$work/.privacy-patterns"
echo x >"$work/ok.txt"
git -C "$work" add ok.txt
check "invalid regex is reported, not silently skipped" 1 "Invalid regex"
check_absent "invalid regex: output never contains the pattern text" 1 "foo("

# --- worktree: the main checkout's pattern file is used in place, never copied or symlinked ---

reset_work
printf 'ProbeWorktree\n' >"$work/.privacy-patterns" # lives only in the main checkout, gitignored
wt="$tmp/worktree-hit"
git -C "$work" worktree add -q -b probe-worktree-hit "$wt"
echo "ProbeWorktree inside the worktree" >"$wt/hit.txt"
git -C "$wt" add hit.txt
check "worktree: a hit against the main checkout's pattern is found" 1 "hit.txt:1" "$wt"
check_absent "worktree: output never contains the pattern text" 1 "ProbeWorktree" "$wt"
check_absent "worktree: output never contains the matched line content" 1 "inside the worktree" "$wt"
git -C "$work" worktree remove --force "$wt"

reset_work
rm -f "$work/.privacy-patterns"
wt="$tmp/worktree-no-patterns"
git -C "$work" worktree add -q -b probe-worktree-no-patterns "$wt"
check "worktree: no pattern file anywhere still reports skipped" 0 "No .privacy-patterns found" "$wt"
git -C "$work" worktree remove --force "$wt"

reset_work
printf 'ProbeMainOnly\n' >"$work/.privacy-patterns" # must be ignored once a worktree-local file exists
wt="$tmp/worktree-local-patterns"
git -C "$work" worktree add -q -b probe-worktree-local-patterns "$wt"
printf 'ProbeWorktreeOwn\n' >"$wt/.privacy-patterns" # worktree-local file, takes precedence over the main checkout's
echo "contains ProbeMainOnly text" >"$wt/main-only.txt"
echo "contains ProbeWorktreeOwn text" >"$wt/worktree-own.txt"
git -C "$wt" add main-only.txt worktree-own.txt
check "worktree: a worktree-local pattern file is used" 1 "worktree-own.txt:1" "$wt"
check_absent "worktree: the main checkout's pattern file is not applied once a local one exists" 1 "main-only.txt:1" "$wt"
git -C "$work" worktree remove --force "$wt"

reset_work
printf '# a comment line\n\nProbeCount\n' >"$work/.privacy-patterns" # comment and blank line must not be counted
echo "ProbeCount here" >"$work/count.txt"
git -C "$work" add count.txt
check "pattern numbering: comment and blank lines are not counted" 1 "pattern #1"

reset_work
printf 'Probe\\@Warn\n' >"$work/.privacy-patterns" # a stray backslash before an ordinary char: GNU grep >=3.8 warns on stderr
echo "Probe@Warn here" >"$work/warn.txt"
git -C "$work" add warn.txt
commit_as Neutral neutral@users.noreply.github.com "feat: add warn"
check "a stray backslash in the pattern still matches" 1 "warn.txt:1"
check_absent "grep's own stderr warning about the pattern never leaks into the output" 1 "grep:"

reset_work
printf 'ProbeXtrace\n' >"$work/.privacy-patterns"
echo "ProbeXtrace here" >"$work/xtrace.txt"
git -C "$work" add xtrace.txt
got=0
(cd "$work" && bash -x scripts/scan-secrets.sh) >"$tmp/out.txt" 2>&1 || got=$?
if [ "$got" -ne 1 ]; then
	echo "FAIL: bash -x: exit $got, expected 1" >&2
	sed 's/^/    /' "$tmp/out.txt" >&2
	fail=$((fail + 1))
elif grep -qF "ProbeXtrace" "$tmp/out.txt"; then
	echo "FAIL: bash -x: xtrace must not print the pattern text" >&2
	sed 's/^/    /' "$tmp/out.txt" >&2
	fail=$((fail + 1))
else
	echo "ok: bash -x: xtrace never prints the pattern text"
	pass=$((pass + 1))
fi

# --- board references: the planted values are assembled at runtime, so this file does not match itself ---

slug="concept-"'sharkord-demo'
dragonbane_slug="guide-"'dragonbane-demo'
hub_slug="sharkord-gm-"'hub'
comment_id="comment "'0042'
ticket='#''0042'

board_case() {
	reset_work
	printf 'ProbeNoop\n' >"$work/.privacy-patterns"
	mkdir -p "$work/$(dirname "$1")"
	printf '%s\n' "$2" >"$work/$1"
	git -C "$work" add "$1"
}

board_case src/plugin.ts "// builds on $slug"
check "board: note slug in a TS comment" 1 "Board reference in src/plugin.ts:1"

board_case docs/rules.md "Licence notes live in $dragonbane_slug."
check "board: a dragonbane note slug in markdown" 1 "Board reference in docs/rules.md:1"

board_case docs/start.md "Start at $hub_slug."
check "board: the hub slug" 1 "Board reference in docs/start.md:1"

board_case notes.md "As agreed in $comment_id."
check "board: comment id in markdown" 1 "Board reference in notes.md:1"

board_case src/clock.ts "const y = 2; // fixes $ticket"
check "board: ticket id in a TS comment" 1 "Board reference in src/clock.ts:1"

board_case src/Panel.tsx "      {/* follow-up of $ticket */}"
check "board: ticket id in a TSX comment" 1 "Board reference in src/Panel.tsx:1"

board_case scripts/setup.sh "echo hi # fixes $ticket"
check "board: ticket id in a shell comment" 1 "Board reference in scripts/setup.sh:1"

board_case .github/workflows/ci.yml "# follow-up of $ticket"
check "board: ticket id in a workflow comment" 1 "Board reference in .github/workflows/ci.yml:1"

board_case flake.nix "  inputs = { }; # fixes $ticket"
check "board: ticket id in a Nix comment" 1 "Board reference in flake.nix:1"

board_case src/a.test.ts "it('$ticket: rejects the move', () => {});"
check "board: ticket id in a test name in '…'" 1 "Board reference in src/a.test.ts:1"

board_case src/a.test.ts "it(\"$ticket: rejects the move\", () => {});"
check "board: ticket id in a test name in \"…\"" 1 "Board reference in src/a.test.ts:1"

board_case src/a.test.ts "it(\`$ticket: rejects the move\`, () => {});"
check "board: ticket id in a test name in \`…\`" 1 "Board reference in src/a.test.ts:1"

board_case src/a.test.tsx "test.todo(\"rejects the move, $ticket\");"
check "board: ticket id in a test.todo name" 1 "Board reference in src/a.test.tsx:1"

board_case guide.md "See $ticket for details."
check "board: ticket id in markdown" 1 "Board reference in guide.md:1"

board_case src/Tint.tsx 'const tint = "#555"; /* tint #818b90 */ // see [[some-note]]'
check "board: wikilinks and hex colours are no board references" 0

board_case scripts/count.sh 'echo "${#items[@]} items" # counts them'
check "board: a shell array length is no ticket id" 0

five_digit_ticket='#''12345'

board_case src/g.ts "// default ink is #333 on #fff, black is #000000"
check "board: three- and six-digit hex colours in a TS comment are no ticket ids" 0

board_case docs/colours.md 'Text colour: `#333`, background `#000000`.'
check "board: hex colours in markdown are no ticket ids" 0

board_case src/g.ts "// see $five_digit_ticket"
check "board: a five-digit ticket id in a TS comment" 1 "Board reference in src/g.ts:1"

board_case docs/entity.md "An entity: &#1234; stays."
check "board: an HTML entity in markdown is no ticket id" 0

board_case src/url.ts 'const u = "https://example.com/#1234";'
check "board: a URL fragment after :// is no ticket id" 0

board_case src/a.js "x(); // fixes $ticket"
check "board: ticket id in a .js comment" 1 "Board reference in src/a.js:1"

board_case src/a.mjs "x(); // fixes $ticket"
check "board: ticket id in a .mjs comment" 1 "Board reference in src/a.mjs:1"

board_case config/a.yaml "key: 1 # fixes $ticket"
check "board: ticket id in a .yaml comment" 1 "Board reference in config/a.yaml:1"

# Comment and test forms that span lines or chain calls.
board_case src/block.ts "$(printf '/*\n  see %s\n*/' "$ticket")"
check "board: ticket id in a multi-line /* */ comment without leading *" 1 "Board reference in src/block.ts:2"

board_case src/Panel.tsx "$(printf '{/*\n  follow-up of %s\n*/}' "$ticket")"
check "board: ticket id in a multi-line JSX comment" 1 "Board reference in src/Panel.tsx:2"

board_case src/c.ts "const y = 2; //see $ticket"
check "board: ticket id in a // comment without a space" 1 "Board reference in src/c.ts:1"

board_case src/each.test.tsx "test.each([1])(\"rejects $ticket\", () => {});"
check "board: ticket id in a test name after test.each(...)" 1 "Board reference in src/each.test.tsx:1"

# File names: a board reference in a name reaches the history as well.
board_case "docs/$slug.md" "neutral content"
check "board: note slug in a file name" 1 "Board reference in file name docs/$slug.md"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
echo x >"$work/$slug.md"
git -C "$work" add "$slug.md"
commit_as Neutral neutral@users.noreply.github.com "docs: add a note"
git -C "$work" mv "$slug.md" note.md
commit_as Neutral neutral@users.noreply.github.com "docs: rename the note"
check "board: note slug in a file name of an intermediate commit" 1 "Board reference in a file name of commit"

umlaut_slug="concept-"'sharkord-übersicht'

# C.UTF-8 as on the CI runner: there [a-z] holds no non-ASCII letter, other UTF-8 locales may sort one in.
board_case "docs/$umlaut_slug.md" "neutral content"
LC_ALL=C.UTF-8 check "board: note slug followed by a non-ASCII letter in a file name" 1 \
	"Board reference in file name docs/$umlaut_slug.md"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
echo x >"$work/$umlaut_slug.md"
git -C "$work" add "$umlaut_slug.md"
commit_as Neutral neutral@users.noreply.github.com "docs: add a note"
git -C "$work" mv "$umlaut_slug.md" note.md
commit_as Neutral neutral@users.noreply.github.com "docs: rename the note"
LC_ALL=C.UTF-8 check "board: note slug followed by a non-ASCII letter in a file name of an intermediate commit" 1 \
	"Board reference in a file name of commit"

# Only the text inside a /* */ comment counts, not the code around it or a /* inside a string.
board_case src/q1.ts '/* tint */ const c = "#1234";'
check "board: a colour in code after a closed /* */ comment is no ticket id" 0

board_case src/q5.ts "$(printf 'export const glob = "src/*.ts";\nexport const accent = "#1234";')"
check "board: /* inside a string opens no comment" 0

board_case src/q6.ts "$(printf '/** Accent colour. */\nexport const accent = "#1234";')"
check "board: code on the line after a one-line /** */ comment is not in it" 0

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
echo x >"$work/s.txt"
git -C "$work" add s.txt
commit_as Neutral neutral@users.noreply.github.com "feat: add s ($ticket)"
check "board: ticket id at the end of the commit subject is allowed" 0

git -C "$work" -c user.name=Neutral -c user.email=neutral@users.noreply.github.com \
	commit -q --amend -m "feat: add s" -m "Follow-up of $ticket."
check "board: ticket id in the commit body" 1 "Board reference in the message of commit"

git -C "$work" -c user.name=Neutral -c user.email=neutral@users.noreply.github.com \
	commit -q --amend -m "feat: add s" -m "Documented in $slug."
check "board: note slug in the commit body" 1 "Board reference in the message of commit"

git -C "$work" -c user.name=Neutral -c user.email=neutral@users.noreply.github.com \
	commit -q --amend -m "feat: add s" -m "See $hub_slug."
check "board: hub slug in the commit body" 1 "Board reference in the message of commit"

git -C "$work" -c user.name='dependabot[bot]' -c user.email='1+dependabot[bot]@users.noreply.github.com' \
	commit -q --amend --reset-author -m "chore(deps): bump x" -m "Release notes: fixes $ticket upstream."
check "board: a bot commit may quote upstream issue numbers" 0

# --- language: German comments and test names in code fail; quoted product texts do not ---

board_case src/y.ts "const n = 1; // prüft den Wert"
check "language: German comment in TS" 1 "German comment or test name in src/y.ts:1"

board_case src/Panel.tsx "      {/* wird nur angezeigt, wenn es an ist */}"
check "language: German JSX comment in TSX" 1 "German comment or test name in src/Panel.tsx:1"

board_case scripts/tool.sh "ls # prüft nur das Werkzeug"
check "language: German comment in a shell script" 1 "German comment or test name in scripts/tool.sh:1"

board_case .github/workflows/ci.yml "  # wird nur gebaut, wenn es an ist"
check "language: German comment in a workflow" 1 "German comment or test name in .github/workflows/ci.yml:1"

board_case src/x.test.ts "it('wird ohne Titel abgewiesen', () => {});"
check "language: German test name in '…'" 1 "German comment or test name in src/x.test.ts:1"

board_case src/x.test.ts "it(\"wird ohne Titel abgewiesen\", () => {});"
check "language: German test name in \"…\"" 1 "German comment or test name in src/x.test.ts:1"

board_case src/x.test.ts "it(\`wird ohne Titel abgewiesen\`, () => {});"
check "language: German test name in \`…\`" 1 "German comment or test name in src/x.test.ts:1"

board_case src/x.test.tsx "  test.skip(\"Würfelwurf\", () => {});"
check "language: German test.skip name with an umlaut" 1 "German comment or test name in src/x.test.tsx:1"

board_case src/Z.tsx 'const label = "Schließen"; // shows "Abbrechen" and „Später“ only for stored secrets'
check "language: quoted German product texts are fine" 0

board_case src/label.test.ts 'it("shows the close label", () => expect(label).toBe("Schließen"));'
check "language: a quoted German product text next to an English test name is fine" 0

flake_line='  meta.license = lib.licenses.mit; # see LICENSE'
update_line='  meta = old.meta // { license = lib.licenses.mit; };'

board_case flake.nix "$(printf '{\n%s\n%s\n}' "$flake_line" "$update_line")"
check "language: Nix code before an English comment and Nix's // update are no German" 0

board_case flake.nix "  x = 1; # prüft den Wert"
check "language: German comment after Nix code" 1 "German comment or test name in flake.nix:1"

board_case src/t.test.ts "it(\"wird ohne Titel abgewiesen\", () => {}); // see the spec"
check "language: a German test name is checked even with an English comment after it" 1 \
	"German comment or test name in src/t.test.ts:1"

board_case src/a.js "x(); // prüft den Wert"
check "language: German comment in .js" 1 "German comment or test name in src/a.js:1"

board_case src/a.mjs "x(); // prüft den Wert"
check "language: German comment in .mjs" 1 "German comment or test name in src/a.mjs:1"

board_case config/a.yaml "key: 1 # prüft den Wert"
check "language: German comment in .yaml" 1 "German comment or test name in config/a.yaml:1"

board_case src/block.ts "$(printf '/*\n  prüft den Wert\n*/')"
check "language: German in a multi-line /* */ comment without leading *" 1 "German comment or test name in src/block.ts:2"

board_case src/Panel.tsx "$(printf '{/*\n  wird nur angezeigt, wenn es an ist\n*/}')"
check "language: German in a multi-line JSX comment" 1 "German comment or test name in src/Panel.tsx:2"

board_case src/y.ts "const n = 1; //prüft den Wert"
check "language: German // comment without a space" 1 "German comment or test name in src/y.ts:1"

board_case src/each.test.ts 'it.each([1, 2])("wird %s geprüft", (n) => {});'
check "language: German test name after it.each(...)" 1 "German comment or test name in src/each.test.ts:1"

board_case src/skip.test.tsx 'it.skipIf(ci)("wird übersprungen", () => {});'
check "language: German test name after it.skipIf(...)" 1 "German comment or test name in src/skip.test.tsx:1"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
echo x >"$work/f.txt"
git -C "$work" add f.txt
commit_as Neutral neutral@users.noreply.github.com "fix: wird behoben"
check "language: German subject in commit message" 1 "German in the message of commit"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
echo x >"$work/f.txt"
git -C "$work" add f.txt
commit_as Neutral neutral@users.noreply.github.com "fix: show \"wird behoben\" and „wird gespeichert“ messages"
check "language: quoted German text in commit message is allowed" 0

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
echo x >"$work/f.txt"
git -C "$work" add f.txt
commit_as 'dependabot[bot]' '1+dependabot[bot]@users.noreply.github.com' "chore(deps): Abhängigkeit aktualisiert"
check "language: a bot commit message is not checked" 0

# --- home paths: the planted path is assembled at runtime, so this file does not match itself ---

home_path='/ho''me/probe/Projects/x'

board_case docs/setup.md "Clone it to $home_path first."
check "home path: a local home path in a file" 1 "Local home path in docs/setup.md:1"

board_case docs/config.md 'Settings live in ~/.config/sharkord and $HOME/.local/state.'
check "home path: ~ and \$HOME are fine" 0

users_path='/Use''rs/probe/Projects/x'

board_case docs/mac.md "Clone it to $users_path first."
check "home path: a local /Users path in a file" 1 "Local home path in docs/mac.md:1"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
echo x >"$work/f.txt"
git -C "$work" add f.txt
commit_as Neutral neutral@users.noreply.github.com "fix: read the config" -m "Seen in $home_path."
check "home path: a local home path in a commit message" 1 "Local home path in the message of commit"

# Untracked files are scanned, not only counted.
untracked_check() {
	# untracked_check <file> <content> <test name> <expected output>
	reset_work
	printf 'ProbeNoop\n' >"$work/.privacy-patterns"
	mkdir -p "$work/$(dirname "$1")"
	printf '%s\n' "$2" >"$work/$1"
	check "$3" 1 "$4"
	rm "$work/$1" # reset_work keeps untracked files
}

untracked_check notes.md "See $slug." "untracked: a board reference in a file never added" "Board reference in notes.md:1"
untracked_check src/u.ts "const u = 1; // prüft den Wert" "untracked: a German comment in a file never added" \
	"German comment or test name in src/u.ts:1"
untracked_check docs/u.md "Clone it to $home_path first." "untracked: a home path in a file never added" \
	"Local home path in docs/u.md:1"
untracked_check src/ub.ts "$(printf '/*\n  prüft den Wert\n*/')" "untracked: German in a multi-line comment of a file never added" \
	"German comment or test name in src/ub.ts:2"
untracked_check "docs/$slug.md" "neutral content" "untracked: note slug in the name of a file never added" \
	"Board reference in file name docs/$slug.md"

# Merge commit messages are checked too; GitHub's test merge message passes.
merge_with_message() {
	reset_work
	printf 'ProbeNoop\n' >"$work/.privacy-patterns"
	git -C "$work" switch -q -c probe-merge-message
	echo x >"$work/mm.txt"
	git -C "$work" add mm.txt
	commit_as Neutral neutral@users.noreply.github.com "feat: add mm"
	git -C "$work" switch -q -
	git -C "$work" -c user.name=Neutral -c user.email=neutral@users.noreply.github.com \
		merge -q --no-ff -m "$1" probe-merge-message
	git -C "$work" branch -q -D probe-merge-message
}

merge_with_message "Merge feature, siehe $ticket und nicht mehr, aus $home_path"
check "messages: a ticket id in a merge commit message" 1 "Board reference in the message of commit"
check "messages: German in a merge commit message" 1 "German in the message of commit"
check "messages: a home path in a merge commit message" 1 "Local home path in the message of commit"

merge_with_message "Merge $(git -C "$work" rev-parse HEAD) into $(git -C "$work" rev-parse origin/main)"
check "messages: GitHub's test merge message passes" 0

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
echo x >"$work/f.txt"
git -C "$work" add f.txt
commit_as Neutral neutral@users.noreply.github.com "fix ($ticket) the gate"
check "board: a ticket id inside the commit subject, not at its end" 1 "Board reference in the message of commit"

# --- history: a reference that one commit adds and the next removes still reaches the history on push ---

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
printf 'Clone it to %s first.\n' "$home_path" >"$work/doc.md"
git -C "$work" add doc.md
commit_as Neutral neutral@users.noreply.github.com "docs: add a doc"
git -C "$work" rm -q doc.md
commit_as Neutral neutral@users.noreply.github.com "docs: remove the doc"
check "history: a home path added by one commit and removed by the next" 1 "Local home path in the content of commit"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
printf '// builds on %s\n' "$slug" >"$work/bar.ts"
git -C "$work" add bar.ts
commit_as Neutral neutral@users.noreply.github.com "feat: add a bar"
git -C "$work" rm -q bar.ts
commit_as Neutral neutral@users.noreply.github.com "feat: remove the bar"
check "history: a board reference added by one commit and removed by the next" 1 "Board reference in the content of commit"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
printf '// see %s\n' "$ticket" >"$work/clock.ts"
git -C "$work" add clock.ts
commit_as Neutral neutral@users.noreply.github.com "feat: add a clock"
git -C "$work" rm -q clock.ts
commit_as Neutral neutral@users.noreply.github.com "feat: remove the clock"
check "history: a ticket id in a TS comment added by one commit and removed by the next" 1 "Board reference in the content of commit"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
printf 'x\n' >"$work/a.txt"
git -C "$work" add a.txt
commit_as Neutral neutral@users.noreply.github.com "feat: add a"
printf 'y %s z\n' "$home_path" >>"$work/a.txt"
git -C "$work" -c user.name=Neutral -c user.email=neutral@users.noreply.github.com commit -q -a -m "fix: touch a"
git -C "$work" -c user.name=Neutral -c user.email=neutral@users.noreply.github.com revert --no-edit HEAD >/dev/null
check "history: a revert does not hide what the reverted commit added" 1 "Local home path in the content of commit"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
printf 'x\n' >"$work/a.txt"
git -C "$work" add a.txt
commit_as Neutral neutral@users.noreply.github.com "feat: add a"
printf 'mentions %s here\n' "$slug" >>"$work/a.txt"
git -C "$work" -c user.name=Neutral -c user.email=neutral@users.noreply.github.com commit -q -a -m "fix: touch a"
git -C "$work" -c user.name=Neutral -c user.email=neutral@users.noreply.github.com revert --no-edit HEAD >/dev/null
check "history: a board reference in a plain text file is found after a revert" 1 "Board reference in the content of commit"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
printf 'ok %s\000\001end\n' "$home_path" >"$work/probe.png"
git -C "$work" add probe.png
check "home path: a local home path in a binary file of the tree" 1 "Local home path in probe.png:1"
git -C "$work" -c user.name=Neutral -c user.email=neutral@users.noreply.github.com commit -q -m "feat: add a picture"
git -C "$work" rm -q probe.png
git -C "$work" -c user.name=Neutral -c user.email=neutral@users.noreply.github.com commit -q -m "feat: remove the picture"
check "home path: a binary file that a commit adds and the next removes" 1 "Local home path in the content of commit"

reset_work
printf 'Probe[Ü]bersicht\n' >"$work/.privacy-patterns"
echo x >"$work/ProbeÜbersicht.md"
git -C "$work" add ProbeÜbersicht.md
commit_as Neutral neutral@users.noreply.github.com "feat: add an overview"
git -C "$work" mv ProbeÜbersicht.md overview.md
commit_as Neutral neutral@users.noreply.github.com "feat: rename the overview"
check "pattern in a non-ASCII file name that a later commit renames" 1 "file name ProbeÜbersicht.md (commit"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
printf 'Settings live in ~/.config and [[note]].\n' >"$work/ok.md"
git -C "$work" add ok.md
commit_as Neutral neutral@users.noreply.github.com "docs: add ok ($ticket)"
check "history: a clean commit with a ticket id in its subject passes" 0

# Each file kind has its own ticket-id rule; one commit adds the id and the next removes the file.
added_then_removed() {
	# added_then_removed <file> <content>
	reset_work
	printf 'ProbeNoop\n' >"$work/.privacy-patterns"
	printf '%s\n' "$2" >"$work/$1"
	git -C "$work" add "$1"
	commit_as Neutral neutral@users.noreply.github.com "feat: add $1"
	git -C "$work" rm -q "$1"
	commit_as Neutral neutral@users.noreply.github.com "feat: remove $1"
}

added_then_removed run.sh "echo hi # fixes $ticket"
check "history: a ticket id in a shell comment added by one commit and removed by the next" 1 "Board reference in the content of commit"

added_then_removed ci.yml "on: push # fixes $ticket"
check "history: a ticket id in a YAML comment added by one commit and removed by the next" 1 "Board reference in the content of commit"

added_then_removed guide.md "See $ticket for details."
check "history: a ticket id in markdown added by one commit and removed by the next" 1 "Board reference in the content of commit"

added_then_removed a.ts "const a = 1; // prüft den Wert"
check "history: a German comment added by one commit and removed by the next" 1 "German comment or test name in the content of commit"

added_then_removed block.ts "$(printf '/*\n  prüft den Wert\n*/')"
check "history: German in a multi-line comment added by one commit and removed by the next" 1 \
	"German comment or test name in the content of commit"

added_then_removed block.ts "$(printf '/*\n  see %s\n*/' "$ticket")"
check "history: a ticket id in a multi-line comment added by one commit and removed by the next" 1 \
	"Board reference in the content of commit"

added_then_removed q5.ts "$(printf 'export const glob = "src/*.ts";\nexport const accent = "#1234";')"
check "history: /* inside a string of an added line opens no comment" 0

added_then_removed flake.nix "$(printf '{\n%s\n%s\n}' "$flake_line" "$update_line")"
check "history: Nix code before an English comment in an added line is no German" 0

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
{ printf 'Clone it to %s first.\n' "$home_path"; seq 1 20000; } >"$work/big.md"
git -C "$work" add big.md
commit_as Neutral neutral@users.noreply.github.com "docs: add a big file"
git -C "$work" rm -q big.md
commit_as Neutral neutral@users.noreply.github.com "docs: remove the big file"
check "history: a home path followed by more than a pipe buffer in one commit is found" 1 "Local home path in the content of commit"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
printf 'ok\211%s\000end\n' "$home_path" >"$work/probe.png"
git -C "$work" add probe.png
LC_ALL=C.UTF-8 check "home path: a byte that is no UTF-8 right before the path, in the tree" 1 "Local home path in probe.png:1"
commit_as Neutral neutral@users.noreply.github.com "feat: add a picture"
git -C "$work" rm -q probe.png
commit_as Neutral neutral@users.noreply.github.com "feat: remove the picture"
LC_ALL=C.UTF-8 check "home path: a byte that is no UTF-8 right before the path, added then removed" 1 "Local home path in the content of commit"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
printf 'x\n' >"$work/a.txt"
git -C "$work" add a.txt
commit_as Neutral neutral@users.noreply.github.com "feat: add a"
printf 'Seen in %s.\n' "$home_path" >"$work/b.txt"
git -C "$work" add b.txt
commit_as Neutral neutral@users.noreply.github.com "feat: add b with a home path"
rm "$work/b.txt" # only the working tree forgets it; HEAD alone holds the path
check "history: only HEAD adds it and the tree has dropped the file" 1 "Local home path in the content of commit"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
seq 1 6000 | sed "s/^/see $slug /" >"$work/many.txt"
git -C "$work" add many.txt
commit_as Neutral neutral@users.noreply.github.com "docs: add many references"
git -C "$work" rm -q many.txt
commit_as Neutral neutral@users.noreply.github.com "docs: remove them"
check "history: more board references than a pipe buffer holds in one commit are found" 1 "Board reference in the content of commit"

# A commit message longer than a pipe buffer: the hit comes first, 350 KB follow.
long_message_commit() {
	# long_message_commit <first line of the body> <pattern for .privacy-patterns>
	reset_work
	printf '%s\n' "$2" >"$work/.privacy-patterns"
	echo x >"$work/f.txt"
	git -C "$work" add f.txt
	{ printf 'feat: add f\n\n%s\n' "$1"; seq 1 60000; } >"$tmp/message.txt"
	git -C "$work" -c user.name=Neutral -c user.email=neutral@users.noreply.github.com commit -q -F "$tmp/message.txt"
}

long_message_commit "Follow-up of $ticket." ProbeNoop
check "long message: a ticket id at its start is found" 1 "Board reference in the message of commit"

long_message_commit "Documented in $slug." ProbeNoop
check "long message: a note slug at its start is found" 1 "Board reference in the message of commit"

long_message_commit "Seen in $home_path." ProbeNoop
check "long message: a home path at its start is found" 1 "Local home path in the message of commit"

long_message_commit "Das wird nicht gebraucht." ProbeNoop
check "long message: German at its start is found" 1 "German in the message of commit"

long_message_commit "ProbeLongMessage is here." 'Probe[L]ongMessage'
check "long message: a private pattern at its start is found" 1 "commit message/author/committer"

# --- identities: author and committer must be noreply addresses ---

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
echo x >"$work/i.txt"
git -C "$work" add i.txt
commit_as Neutral neutral@example.invalid "feat: add i"
check "identity: a committer and author without a noreply address" 1 "Non-noreply author or committer"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
echo x >"$work/i.txt"
git -C "$work" add i.txt
commit_as_author Neutral neutral@example.invalid Neutral neutral@users.noreply.github.com "feat: add i"
check "identity: only the author without a noreply address" 1 "Non-noreply author or committer"

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
echo x >"$work/i.txt"
git -C "$work" add i.txt
commit_as_author Neutral neutral@users.noreply.github.com Neutral neutral@example.invalid "feat: add i"
check "identity: only the committer without a noreply address" 1 "Non-noreply author or committer"

# GitHub checks a pull request out as a test merge whose author is the opener, often with a public address.
reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
git -C "$work" switch -q -c probe-pull-request
echo x >"$work/pr.txt"
git -C "$work" add pr.txt
commit_as Neutral neutral@users.noreply.github.com "feat: add pr"
git -C "$work" switch -q -
git -C "$work" -c user.name=Opener -c user.email=opener@example.invalid \
	merge -q --no-ff -m "Merge probe-pull-request" probe-pull-request
check "identity: a merge commit itself is skipped" 0
git -C "$work" branch -q -D probe-pull-request

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
git -C "$work" switch -q -c probe-pull-request
echo x >"$work/pr.txt"
git -C "$work" add pr.txt
commit_as_author Neutral neutral@users.noreply.github.com Neutral neutral@example.invalid "feat: add pr"
git -C "$work" switch -q -
git -C "$work" -c user.name=Neutral -c user.email=neutral@users.noreply.github.com \
	merge -q --no-ff -m "Merge probe-pull-request" probe-pull-request
check "identity: the commits a merge brings in are checked" 1 "Non-noreply author or committer"
git -C "$work" branch -q -D probe-pull-request

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
echo x >"$work/i.txt"
git -C "$work" add i.txt
commit_as GitHub noreply@github.com "feat: edited on github.com"
check "identity: a commit made on github.com is fine" 0

reset_work
printf 'ProbeNoop\n' >"$work/.privacy-patterns"
echo x >"$work/i.txt"
git -C "$work" add i.txt
commit_as Neutral neutral@users.noreply.github.com.example.com "feat: add i"
check "identity: a noreply address with a suffix is not noreply" 1 "Non-noreply author or committer"

# --- gitleaks: the token is generated at runtime, so no secret-like literal is committed ---

if command -v gitleaks >/dev/null 2>&1 || command -v nix >/dev/null 2>&1; then
	token="ghp_$(od -An -tx1 -N18 /dev/urandom | tr -d ' \n')" # GitHub token shape: ghp_ plus 36 characters

	reset_work
	printf 'ProbeNoop\n' >"$work/.privacy-patterns"
	printf 'export const token = "%s";\n' "$token" >"$work/config.ts"
	git -C "$work" add config.ts
	SCAN_SECRETS_SKIP_GITLEAKS=0 check "gitleaks finds a staged secret" 1 "github-pat"
	SCAN_SECRETS_SKIP_GITLEAKS=0 check_absent "gitleaks output redacts the secret" 1 "$token"

	reset_work
	printf 'ProbeNoop\n' >"$work/.privacy-patterns"
	printf 'token: %s\n' "$token" >"$work/tracked.txt"
	# deliberately NOT staged: tracked.txt is already tracked (init commit), so this change
	# stays unstaged — only `gitleaks git --pre-commit` (without --staged) sees it.
	SCAN_SECRETS_SKIP_GITLEAKS=0 check "gitleaks finds an unstaged change to a tracked file" 1 "github-pat"
else
	echo "skipped: gitleaks scenarios (neither gitleaks nor nix available)"
fi

echo
echo "$pass passed, $fail failed."
[ "$fail" -eq 0 ]
