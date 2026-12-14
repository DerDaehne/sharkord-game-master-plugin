#!/usr/bin/env bash
# scripts/scan-secrets.sh — run before every commit and push (see CONTRIBUTING.md).
# 1) gitleaks over the full history (like the CI job .github/workflows/privacy.yml), over
#    staged AND unstaged changes to tracked files, so a secret is caught at every stage
#    before the commit. SCAN_SECRETS_SKIP_GITLEAKS=1 skips this part
#    (for scripts/scan-secrets.test.sh, which exercises gitleaks separately; CI runs it on its own).
# 2) Built-in, public checks over all non-ignored files and the unpushed commits: board
#    references (note slugs, the hub slug, comment ids, ticket ids in code comments, test names and docs),
#    German comments or test names in code, local home paths, and author/committer addresses
#    other than GitHub's noreply ones. Board references are looked for in file names too.
#    Board references, German and home paths are also looked for in what EVERY unpushed commit adds, so one that a
#    commit brings and the next removes is found; home paths are looked for in binary files too. Commit messages
#    are checked for merge commits as well; their identities and contents are not: GitHub's test merge of a pull
#    request carries the opener's address, and the commits a merge brings in are checked on their own.
#    The output names how many files and unpushed commits were checked, so a scan that saw nothing stands out.
# 3) Privacy scan: patterns from the gitignored .privacy-patterns (case-insensitive) against
#    - file names AND contents of the files changed against origin/main, staged or not (an untracked
#      file only once it is added),
#    - file names AND contents of EVERY unpushed commit on its own (not just the net diff,
#      otherwise a name added in commit A and removed in commit B would pass the scan
#      unnoticed while still reaching the history on push),
#    - commit message, author and committer of these commits.
#    Found from a git worktree too: a worktree-local copy wins if present; otherwise the main
#    checkout's file, located via --git-common-dir and read there in place — never copied or
#    symlinked into the worktree.
#    A hit never shows the pattern text, only its file/line or commit plus a 1-based pattern
#    number (stable as long as the file is unchanged).
#    Without the file this part passes with a notice (see .privacy-patterns.example).
#    Known limit: what a merge commit itself changes (a conflict resolution) is not checked,
#    diff-tree returns nothing for it without -m/--cc; its message and identities are, and so
#    are the commits it brings in.
# Never end a pipeline in grep -q under pipefail: it exits at the first hit, the producer dies of SIGPIPE and the hit is lost;
# feed it a here-string instead.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

GITLEAKS_HINT="Rotate the secret now and clean the history before pushing; false positive → add its fingerprint to .gitleaksignore."
CONTENT_HINT="Remove it; if already committed → git commit --amend or git rebase -i origin/main, before pushing."
PATH_HINT="Rename the file (git mv); if already committed → git rebase -i origin/main, before pushing."
BOARD_HINT="Remove the board reference: a ticket id belongs only in the commit subject as (#<id>), knowledge in the knowledge base."
LANGUAGE_HINT="Write comments and test names in English; quote product texts in \"…\" or „…“."
MESSAGE_LANGUAGE_HINT="Write commit messages in English; quote product texts in \"…\" or „…“. If already committed → git commit --amend or git rebase -i origin/main, before pushing."
HOME_PATH_HINT="Write ~ or a module option instead of a local home path; if already committed → git commit --amend or git rebase -i origin/main, before pushing."
IDENTITY_HINT="Commit with the repository's noreply identity (git config user.email); fix it with git commit --amend --reset-author or git rebase -i origin/main, before pushing."

# Generic board reference patterns. They are public on purpose and always run, also in CI.
# Wikilinks alone are fine; only real board slug prefixes count.
NOTE_SLUG='(^|[^a-z0-9-])(arch|adr|concept|guide|retro)-(sharkord|dragonbane)-[^-[:space:]]'
# The bracket keeps this line from matching itself.
HUB_SLUG='(^|[^a-z0-9-])sharkord-gm-[h]ub([^a-z0-9-]|$)'
COMMENT_ID='(kommentare?|comments?) #?[0-9]{3,}'
B='[^&[:alnum:]]'
# 4 or 5 digits: three- and six-digit hex colours such as #333 or #000000 are no ticket ids.
ID='#[0-9]{4,5}([^[:alnum:]]|$)'
TICKET_ID="(^|$B)$ID"
# A test call, also with a chained call before the name: it.skip(, test.each([1])(, it.skipIf(ci)(.
TEST_CALL='(it|test|describe)(\.[a-zA-Z]+(\([^)]*\))?)*\('
# A ticket id inside a // or /* */ comment or a test name; a closed /* */ before it does not count, so colours stay out.
QUOTE="['\"\`]"
NOT_QUOTE="[^'\"\`]"
IN_SLASH_COMMENT_OR_TEST_NAME="((^|[^:])//(.*$B)?|/\*(([^*]|\*+[^*/])*$B)?|^[[:space:]]*\*(.*$B)?|<!--(([^-]|-[^-])*$B)?|$TEST_CALL$QUOTE($NOT_QUOTE*$B)?)"
TICKET_ID_IN_SLASH_CODE="$IN_SLASH_COMMENT_OR_TEST_NAME$ID"
# Shell, YAML and Nix comments start with "#"; a ticket id is a second "#" after it.
TICKET_ID_IN_HASH_CODE="(^|[[:space:]])#(.*$B)?$ID"
# A line that holds a comment or a test name; lines inside multi-line /* */ comments come from block_comment_lines.
COMMENT_OR_TEST_LINE="^[[:space:]]*(//|/\*|\*|<!--|#)|[^:]//|[[:space:]]#[[:space:]]|^[[:space:]]*$TEST_CALL"
GERMAN='(ä|ö|ü|Ä|Ö|Ü|ß)|(^|[^[:alnum:]_])(und|nicht|oder|mit|ohne|wird|werden|kein|keine|auch|noch|sonst|dass|statt|bleibt|eine|einen|der|das|dem|den|ist|sind|für|auf|bei|zum|zur|nur|wenn|weil|schon|über)([^[:alnum:]_]|$)'
HOME_PATH='(^|[^[:alnum:]_.~-])/(home|Users)/[[:alnum:]_]'
# GitHub's noreply addresses for people and bots, and the identity of commits made on github.com.
NOREPLY='(@users\.noreply\.github\.com|^noreply@github\.com)$'
SLASH_CODE=('*.ts' '*.tsx' '*.js' '*.mjs')
HASH_CODE=('*.sh' '*.yml' '*.yaml' '*.nix')

status=0

# Prints "<file>:<line>:<text>" with only the text inside /* */ comments, for every line that has some; "-" reads
# stdin. Outside a comment, quoted strings are skipped, so "src/*.ts" opens none.
block_comment_lines() {
	awk '{
		rest = $0
		text = ""
		while (rest != "") {
			if (!open) gsub(/"[^"]*"|\047[^\047]*\047|`[^`]*`/, "", rest)
			at = index(rest, open ? "*/" : "/*")
			if (at == 0) at = length(rest) + 1
			if (open) text = text substr(rest, 1, at - 1) " "
			if (at <= length(rest)) open = !open
			rest = substr(rest, at + 2)
		}
		if (text ~ /[^ \t]/) print FILENAME ":" FNR ":" text
	}' "$@"
}

# Cuts the code before the comment marker of a "<file>:<line>:<text>" line, so only comment text is checked;
# a test-name line stays whole. In shell, YAML and Nix files only "#" starts a comment ("//" is Nix's update).
comment_text() {
	TEST_CALL="$TEST_CALL" awk '{
		match($0, /^[^:]*:[0-9]+:/)
		prefix = substr($0, 1, RLENGTH)
		content = substr($0, RLENGTH + 1)
		hash = prefix ~ /\.(sh|ya?ml|nix):[0-9]+:$/
		if (!hash && content ~ ("^[ \t]*" ENVIRON["TEST_CALL"])) { print; next }
		marker = hash ? "(^|[ \t])#" : "//|/\\*|<!--"
		if (match(content, marker)) print prefix substr(content, RSTART)
		else if (!hash) print
	}'
}

# block_comment_lines for the tracked and untracked (not ignored) files with // and /* */ comments.
block_comment_lines_in_files() {
	local file
	while IFS= read -r -d '' file; do
		if [ -f "$file" ]; then block_comment_lines "$file"; fi
	done < <(git ls-files -z --cached --others --exclude-standard -- "${SLASH_CODE[@]}")
}

# Prints "<file>:<line>" for every board reference in tracked and untracked (not ignored) files.
board_references_in_files() {
	{
		git grep -n -I -i --untracked -E -e "$NOTE_SLUG" -e "$HUB_SLUG" -e "$COMMENT_ID" -- . || true
		git grep -n -I --untracked -E -e "$TICKET_ID_IN_SLASH_CODE" -- "${SLASH_CODE[@]}" || true
		block_comment_lines_in_files | { grep -E -e "$TICKET_ID" || true; }
		git grep -n -I --untracked -E -e "$TICKET_ID_IN_HASH_CODE" -- "${HASH_CODE[@]}" || true
		git grep -n -I --untracked -E -e "$TICKET_ID" -- '*.md' ':!*CHANGELOG*' || true
	} | cut -d: -f1,2 | sort -u
}

# Prints "file name <file>" for every tracked and untracked (not ignored) file whose name references the board.
board_references_in_file_names() {
	git -c core.quotePath=false ls-files --cached --others --exclude-standard | { grep -iE -e "$NOTE_SLUG" -e "$HUB_SLUG" || true; } | sed 's/^/file name /'
}

# Prints the short sha of every unpushed commit that adds or changes a file whose name references the board.
board_references_in_commit_file_names() {
	local sha
	for sha in $(git rev-list --no-merges origin/main..HEAD); do
		if git -c core.quotePath=false diff-tree --no-commit-id --name-only -r --diff-filter=d "$sha" | grep -iE -e "$NOTE_SLUG" -e "$HUB_SLUG" >/dev/null; then
			echo "${sha:0:7}"
		fi
	done
}

is_bot_commit() {
	grep '\[bot\]@' <<<"$(git log -1 --format='%ae' "$1")" >/dev/null
}

# Prints the short sha of every unpushed commit, merges included, whose message references the board. The subject
# may end in "(#<id>)"; bot commits may quote upstream issue numbers (Dependabot release notes).
board_references_in_messages() {
	local sha message
	for sha in $(git rev-list origin/main..HEAD); do
		message="$(git log -1 --format='%s%n%b' "$sha" | sed -E '1s/ \(#[0-9]+\)$//')"
		if grep -qiE -e "$NOTE_SLUG" -e "$HUB_SLUG" -e "$COMMENT_ID" <<<"$message"; then
			echo "${sha:0:7}"
		elif ! is_bot_commit "$sha" && grep -qE "$TICKET_ID" <<<"$message"; then
			echo "${sha:0:7}"
		fi
	done
}

# Removes quoted text ("…", „…“, `…`), so comments, test names and commit messages may quote German product texts.
strip_quotes() {
	sed -E 's/"[^"]*"//g; s/„[^“]*“//g; s/`[^`]*`//g'
}

# Drops the "…" or `…` around a test name, so strip_quotes keeps the name itself; '…' is never stripped anyway.
unquote_test_names() {
	sed -E 's/(^|[^[:alnum:]_$.])((it|test|describe)(\.[a-zA-Z]+(\([^)]*\))?)*\()"([^"]*)"/\1\2\6/g; s/(^|[^[:alnum:]_$.])((it|test|describe)(\.[a-zA-Z]+(\([^)]*\))?)*\()`([^`]*)`/\1\2\6/g'
}

# Keeps the "<file>:<line>:<text>" comment and test-name lines whose comment or test name holds German (quoted text
# skipped).
german_lines() {
	unquote_test_names | strip_quotes | comment_text | { grep -aE "$GERMAN" || true; }
}

# Prints "<file>:<line>" for German comments and test names in code.
german_in_code() {
	{
		git grep -n -I --untracked -E -e "$COMMENT_OR_TEST_LINE" -- "${SLASH_CODE[@]}" "${HASH_CODE[@]}" || true
		block_comment_lines_in_files
	} | german_lines | cut -d: -f1,2 | sort -u
}

# Prints the short sha of every unpushed commit that adds a German comment or test name.
german_in_added_lines() {
	local sha
	for sha in $(git rev-list --no-merges origin/main..HEAD); do
		if { # the prefix names the file kind for comment_text
			added_lines "$sha" "" "${SLASH_CODE[@]}" | { grep -aE "$COMMENT_OR_TEST_LINE" || true; } | sed 's/^/added.ts:0:/'
			added_lines "$sha" "" "${HASH_CODE[@]}" | { grep -aE "$COMMENT_OR_TEST_LINE" || true; } | sed 's/^/added.sh:0:/'
			added_lines "$sha" "" "${SLASH_CODE[@]}" | block_comment_lines -
		} | german_lines | grep -a . >/dev/null; then
			echo "${sha:0:7}"
		fi
	done
}

# Prints the short sha of every unpushed commit, merges included, whose message contains German (quoted text
# skipped). Bot commits may carry upstream release notes and are skipped.
german_in_messages() {
	local sha
	for sha in $(git rev-list origin/main..HEAD); do
		is_bot_commit "$sha" && continue
		if git log -1 --format='%s%n%b' "$sha" | strip_quotes | grep -E "$GERMAN" >/dev/null; then
			echo "${sha:0:7}"
		fi
	done
}

# Prints "<file>:<line>" for every local home path in tracked and untracked (not ignored) files.
home_paths_in_files() {
	{ LC_ALL=C git -c core.quotePath=false grep -n -a --untracked -E -e "$HOME_PATH" -- . || true; } | cut -d: -f1,2
}

# Prints the lines commit $1 adds to the files of the pathspecs after $2; $2 is --text to read binary files too,
# "" to leave them out. Merge commits are not passed in: the commits they bring in are checked on their own.
added_lines() {
	local sha="$1" text="$2"
	shift 2
	git -c core.quotePath=false show --format= --unified=0 --no-color --no-ext-diff --no-textconv ${text:+"$text"} \
		"$sha" -- "$@" | LC_ALL=C awk '/^diff /{ hunk = 0 } /^@@/{ hunk = 1; next } hunk && /^\+/{ print substr($0, 2) }'
}

# Prints the short sha of every unpushed commit that adds a board reference to a file.
board_references_in_added_lines() {
	local sha
	for sha in $(git rev-list --no-merges origin/main..HEAD); do
		if { # pipefail: no match in the last grep must not hide the earlier ones
			added_lines "$sha" "" . | LC_ALL=C grep -aiE -e "$NOTE_SLUG" -e "$HUB_SLUG" -e "$COMMENT_ID"
			added_lines "$sha" "" "${SLASH_CODE[@]}" | LC_ALL=C grep -aE -e "$TICKET_ID_IN_SLASH_CODE"
			added_lines "$sha" "" "${SLASH_CODE[@]}" | block_comment_lines - | LC_ALL=C grep -aE -e "$TICKET_ID"
			added_lines "$sha" "" "${HASH_CODE[@]}" | LC_ALL=C grep -aE -e "$TICKET_ID_IN_HASH_CODE"
			added_lines "$sha" "" '*.md' ':!*CHANGELOG*' | LC_ALL=C grep -aE -e "$TICKET_ID"
			true
		} | LC_ALL=C grep -a . >/dev/null; then
			echo "${sha:0:7}"
		fi
	done
}

# Prints the short sha of every unpushed commit that adds a local home path to a file, binary ones included.
home_paths_in_added_lines() {
	local sha
	for sha in $(git rev-list --no-merges origin/main..HEAD); do
		if added_lines "$sha" --text . | LC_ALL=C grep -aE "$HOME_PATH" >/dev/null; then
			echo "${sha:0:7}"
		fi
	done
}

# Prints the short sha of every unpushed commit, merges included, whose message contains a local home path.
home_paths_in_messages() {
	local sha
	for sha in $(git rev-list origin/main..HEAD); do
		if git log -1 --format='%B' "$sha" | grep -E "$HOME_PATH" >/dev/null; then
			echo "${sha:0:7}"
		fi
	done
}

# Prints the short sha of every unpushed commit whose author or committer address is not a noreply one.
foreign_identities() {
	local sha
	for sha in $(git rev-list --no-merges origin/main..HEAD); do
		if grep -vE "$NOREPLY" <<<"$(git log -1 --format='%ae%n%ce' "$sha")" >/dev/null; then
			echo "${sha:0:7}"
		fi
	done
}

report() {
	local what="$1" hint="$2" hits="$3"
	[ -z "$hits" ] && return 0
	while IFS= read -r hit; do echo "$what in $hit — $hint" >&2; done <<<"$hits"
	return 1
}

run_gitleaks() {
	if command -v gitleaks >/dev/null 2>&1; then
		gitleaks "$@"
	elif command -v nix >/dev/null 2>&1; then
		nix shell nixpkgs#gitleaks --command gitleaks "$@"
	else
		echo "gitleaks is missing. Install it with 'nix shell nixpkgs#gitleaks' or from https://github.com/gitleaks/gitleaks/releases (PATH)." >&2
		exit 1
	fi
}

if [ "${SCAN_SECRETS_SKIP_GITLEAKS:-}" = "1" ]; then
	echo "== gitleaks: skipped (SCAN_SECRETS_SKIP_GITLEAKS=1) =="
else
	echo "== gitleaks: History =="
	if ! run_gitleaks git --verbose --redact --no-banner .; then
		echo "$GITLEAKS_HINT" >&2
		status=1
	fi

	echo
	echo "== gitleaks: staged (before the commit) =="
	if ! run_gitleaks git --staged --verbose --redact --no-banner .; then
		echo "$GITLEAKS_HINT" >&2
		status=1
	fi

	echo
	echo "== gitleaks: unstaged changes to tracked files (before the commit) =="
	if ! run_gitleaks git --pre-commit --verbose --redact --no-banner .; then
		echo "$GITLEAKS_HINT" >&2
		status=1
	fi
fi

echo
echo "== Built-in checks: board references, language, home paths, identities =="
conventions=0
files_checked=$(git ls-files --cached --others --exclude-standard | wc -l)
commits_checked=0
report "Board reference" "$BOARD_HINT" "$(board_references_in_files)" || conventions=1
report "Board reference" "$BOARD_HINT" "$(board_references_in_file_names)" || conventions=1
report "German comment or test name" "$LANGUAGE_HINT" "$(german_in_code)" || conventions=1
report "Local home path" "$HOME_PATH_HINT" "$(home_paths_in_files)" || conventions=1
if git rev-parse --verify -q origin/main >/dev/null; then
	commits_checked=$(git rev-list --count origin/main..HEAD)
	report "Board reference in the message of commit" "$BOARD_HINT" "$(board_references_in_messages)" || conventions=1
	report "German in the message of commit" "$MESSAGE_LANGUAGE_HINT" "$(german_in_messages)" || conventions=1
	report "Local home path in the message of commit" "$HOME_PATH_HINT" "$(home_paths_in_messages)" || conventions=1
	report "Board reference in the content of commit" "$BOARD_HINT" "$(board_references_in_added_lines)" || conventions=1
	report "Board reference in a file name of commit" "$BOARD_HINT" "$(board_references_in_commit_file_names)" || conventions=1
	report "German comment or test name in the content of commit" "$LANGUAGE_HINT" "$(german_in_added_lines)" || conventions=1
	report "Local home path in the content of commit" "$HOME_PATH_HINT" "$(home_paths_in_added_lines)" || conventions=1
	report "Non-noreply author or committer" "$IDENTITY_HINT" "$(foreign_identities)" || conventions=1
else
	echo "origin/main unknown (git fetch needed) — commit messages, contents and identities not checked."
fi
echo "Built-in checks: $files_checked files and $commits_checked unpushed commits checked."
if [ "$conventions" -eq 0 ]; then
	echo "Built-in checks: no matches."
else
	status=1
fi

echo
echo "== Privacy scan (working tree + every unpushed commit on its own, against origin/main) =="
# Path resolution and the no-pattern-text output rule: see part 3 in the header comment above.
patterns_file=".privacy-patterns"
if [ ! -f "$patterns_file" ]; then
	common_git_dir="$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)"
	if [ -n "$common_git_dir" ] && [ -f "$(dirname "$common_git_dir")/.privacy-patterns" ]; then
		patterns_file="$(dirname "$common_git_dir")/.privacy-patterns"
	fi
fi
if [ ! -f "$patterns_file" ]; then
	echo "No .privacy-patterns found (worktree root or main checkout) — privacy scan skipped (gitignored, see .privacy-patterns.example for the format)."
elif ! git rev-parse --verify origin/main >/dev/null 2>&1; then
	echo "origin/main unknown (git fetch needed) — privacy scan skipped."
else
	# core.quotePath=false + -z: otherwise file names with non-ASCII characters come back
	# quoted ("...") and [ -f "$file" ] or git grep miss them.
	# git diff origin/main (without ..HEAD) compares against the working tree including the
	# index, which covers staged and unstaged changes.
	mapfile -d '' -t changed_files < <(git -c core.quotePath=false diff --name-only -z origin/main -- . 2>/dev/null)
	mapfile -t unpushed_shas < <(git rev-list origin/main..HEAD 2>/dev/null)
	hit=0
	pattern_index=0 # 1-based over non-blank/non-comment lines, see header comment above
	# bash -x would otherwise print every pattern via xtrace from here on.
	{ set +x; } 2>/dev/null
	while IFS= read -r pattern || [ -n "$pattern" ]; do
		pattern=${pattern%$'\r'} # a CRLF in .privacy-patterns would otherwise keep the pattern from ever matching
		case "$pattern" in "" | "#"*) continue ;; esac
		pattern_index=$((pattern_index + 1))

		if : | grep -iE -- "$pattern" >/dev/null 2>&1; then
			: # a valid regex, which as expected does not match empty input
		else
			rc=$?
			if [ "$rc" -eq 2 ]; then
				echo "Invalid regex skipped: pattern #$pattern_index in .privacy-patterns — fix it there (grep -E syntax)." >&2
				hit=1
				continue
			fi
		fi

		# Working tree: file name AND content of the files changed against origin/main.
		# -a: matches in binary files still get a line number instead of just "matches".
		# -i: patterns match case-insensitively.
		# tr -d '\0': avoids bash's "ignored null byte" warning for binary files.
		for file in "${changed_files[@]}"; do
			if printf '%s' "$file" | grep -qiE -- "$pattern" 2>/dev/null; then
				echo "Match for pattern #$pattern_index in file name $file (working tree) — $PATH_HINT" >&2
				hit=1
			fi
			[ -f "$file" ] || continue
			if grep_out=$(grep -nEai -- "$pattern" "$file" 2>/dev/null | tr -d '\0'); then
				while IFS= read -r hitline; do
					echo "Match for pattern #$pattern_index in $file:${hitline%%:*} — $CONTENT_HINT" >&2
					hit=1
				done <<<"$grep_out"
			fi
		done

		# Every unpushed commit on its own: file name AND content of the files changed IN THIS
		# commit (not only the net diff over all commits), plus message, author and committer.
		# -h and one call per file: git grep would otherwise print "<sha>:<file>:<line>:<content>",
		# which is ambiguous for file names containing ":" and repeats long lines; this way only
		# "<line>" is left, and file and commit are known from the loop.
		for sha in "${unpushed_shas[@]}"; do
			mapfile -d '' -t commit_files < <(git -c core.quotePath=false diff-tree --no-commit-id --name-only -r -z --diff-filter=d "$sha")
			for file in "${commit_files[@]}"; do
				if printf '%s' "$file" | grep -qiE -- "$pattern" 2>/dev/null; then
					echo "Match for pattern #$pattern_index in file name $file (commit ${sha:0:7}) — $PATH_HINT" >&2
					hit=1
				fi
				if grep_out=$(git -c core.quotePath=false grep -n -a -i -h -E -e "$pattern" "$sha" -- "$file" 2>/dev/null | tr -d '\0'); then
					while IFS= read -r hitline; do
						echo "Match for pattern #$pattern_index in commit ${sha:0:7}, $file:${hitline%%:*} — $CONTENT_HINT" >&2
						hit=1
					done <<<"$grep_out"
				fi
			done

			meta="$(git log -1 --format='%an <%ae>%n%cn <%ce>%n%B' "$sha")"
			if grep -qiE -- "$pattern" <<<"$meta" 2>/dev/null; then
				echo "Match for pattern #$pattern_index in commit message/author/committer of ${sha:0:7} — $CONTENT_HINT" >&2
				hit=1
			fi
		done
	done <"$patterns_file"

	echo "Privacy scan: $pattern_index patterns against ${#changed_files[@]} changed files and ${#unpushed_shas[@]} unpushed commits checked."
	if [ "$hit" -eq 1 ]; then
		status=1
	else
		echo "Privacy scan: no matches."
	fi
fi

exit $status
