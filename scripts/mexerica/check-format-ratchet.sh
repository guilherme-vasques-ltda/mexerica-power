#!/usr/bin/env bash
# Fails if a range leaves a file unformatted that Prettier accepted at the base,
# or adds a file Prettier flags. A file the base already flagged is reported as
# a warning and does not fail, so the check stays green on a base that still
# has unformatted files and still catches every file a change makes worse.
#
#   scripts/mexerica/check-format-ratchet.sh <base-rev> <head-rev>
#
# Run it from the repository root with <head-rev> checked out and the root
# dependencies installed. PRETTIER overrides the Prettier binary.
set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "usage: $0 <base-rev> <head-rev>" >&2
  exit 2
fi

head="$(git rev-parse --verify "$2^{commit}")"
if [[ "$(git rev-parse HEAD)" != "$head" ]]; then
  echo "error: check out $2 before running this check" >&2
  exit 2
fi
base="$(git merge-base "$1" "$head")"
prettier="${PRETTIER:-$PWD/node_modules/.bin/prettier}"

# A change to Prettier's own config or ignore list can flag files the range
# never touched, so it widens the check to every tracked file.
if git diff --quiet "$base" "$head" -- .prettierrc.json .prettierignore; then
  mapfile -d '' files < <(git diff -z --name-only --no-renames --diff-filter=ACM "$base" "$head")
else
  mapfile -d '' files < <(git ls-files -z)
fi

if [[ ${#files[@]} -eq 0 ]]; then
  echo "No changed files to check."
  exit 0
fi

status=0
flagged="$("$prettier" --experimental-cli --list-different --ignore-unknown -- "${files[@]}")" || status=$?
if [[ $status -gt 1 ]]; then
  echo "error: prettier exited with $status" >&2
  exit "$status"
fi
if [[ -z "$flagged" ]]; then
  echo "All ${#files[@]} changed file(s) are formatted."
  exit 0
fi

worktree="$(mktemp -d)"
trap 'git worktree remove --force "$worktree" >/dev/null 2>&1 || true; rm -rf "$worktree"' EXIT
git worktree add --quiet --detach "$worktree" "$base"

mapfile -t flagged_files <<<"$flagged"
existing=()
for file in "${flagged_files[@]}"; do
  if [[ -e "$worktree/$file" ]]; then
    existing+=("$file")
  fi
done

base_flagged=""
if [[ ${#existing[@]} -gt 0 ]]; then
  status=0
  base_flagged="$(cd "$worktree" && "$prettier" --experimental-cli --list-different --ignore-unknown -- "${existing[@]}")" || status=$?
  if [[ $status -gt 1 ]]; then
    echo "error: prettier exited with $status on the base" >&2
    exit "$status"
  fi
fi

new=0
for file in "${flagged_files[@]}"; do
  if grep -qxF -- "$file" <<<"$base_flagged"; then
    echo "::warning file=$file::already unformatted on the base; not caused by this change"
  else
    echo "::error file=$file::not formatted (run: bun run format -- $file)"
    new=$((new + 1))
  fi
done

if [[ $new -gt 0 ]]; then
  echo "$new file(s) need formatting." >&2
  exit 1
fi
echo "No new formatting issues; ${#flagged_files[@]} file(s) were already unformatted on the base."
