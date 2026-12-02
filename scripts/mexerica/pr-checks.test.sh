#!/usr/bin/env bash
# Exercises scripts/check-dco.sh and scripts/mexerica/check-format-ratchet.sh
# against a throwaway repository. Run from the repository root after
# `bun install`:
#
#   bash scripts/mexerica/pr-checks.test.sh
set -euo pipefail

root="$PWD"
export PRETTIER="$root/node_modules/.bin/prettier"
dco="$root/scripts/check-dco.sh"
ratchet="$root/scripts/mexerica/check-format-ratchet.sh"
repo="$(mktemp -d)"
trap 'rm -rf "$repo"' EXIT
failures=0

expect() {
  local want="$1" name="$2"
  shift 2
  local got=0
  "$@" >"$repo.out" 2>&1 || got=$?
  if [[ "$got" -eq "$want" ]]; then
    echo "ok   - $name"
  else
    echo "FAIL - $name (exit $got, wanted $want)"
    sed 's/^/       /' "$repo.out"
    failures=$((failures + 1))
  fi
}

cd "$repo"
git init --quiet --initial-branch=main
git config user.name "Test Author"
git config user.email "author@example.invalid"
git config commit.gpgsign false
cp "$root/.prettierrc.json" .prettierrc.json
printf 'export const a = 1\n' >good.ts
printf 'export const   b=2;\n' >bad.ts
git add . && git commit --quiet -s -m "base"
base="$(git rev-parse HEAD)"

git commit --quiet --allow-empty -s -m "signed"
expect 0 "dco: a signed commit passes" bash "$dco" "$base" HEAD
git commit --quiet --allow-empty -m "unsigned"
expect 1 "dco: a commit without sign-off fails" bash "$dco" "$base" HEAD
git reset --quiet --hard "$base"
git commit --quiet --allow-empty -m "other" -m "Signed-off-by: Someone Else <other@example.invalid>"
expect 1 "dco: a sign-off that does not match the author fails" bash "$dco" "$base" HEAD
git reset --quiet --hard "$base"

printf 'export const   b=3;\n' >bad.ts
git commit --quiet -s -am "touch a file the base already flagged"
expect 0 "format: a file already unformatted on the base only warns" bash "$ratchet" "$base" HEAD
grep -q '::warning file=bad.ts::' "$repo.out" || { echo "FAIL - format: the warning names bad.ts"; failures=$((failures + 1)); }

printf 'export const   c=4;\n' >new.ts
git add new.ts && git commit --quiet -s -m "add an unformatted file"
expect 1 "format: a new unformatted file fails" bash "$ratchet" "$base" HEAD
git reset --quiet --hard "$base"

printf 'export const   a=1;\n' >good.ts
git commit --quiet -s -am "unformat a formatted file"
expect 1 "format: unformatting a formatted file fails" bash "$ratchet" "$base" HEAD
git reset --quiet --hard "$base"

printf 'export const c = 4\n' >new.ts
git add new.ts && git commit --quiet -s -m "add a formatted file"
expect 0 "format: a formatted change passes" bash "$ratchet" "$base" HEAD

printf '{ "semi": true }\n' >.prettierrc.json
git add .prettierrc.json && git commit --quiet -s -m "change the prettier config"
expect 1 "format: a config change rechecks files the range did not touch" bash "$ratchet" "$base" HEAD
grep -q '::error file=good.ts::' "$repo.out" || { echo "FAIL - format: the config change flags good.ts"; failures=$((failures + 1)); }

git checkout --quiet "$base"
expect 2 "format: refuses to run when the head is not checked out" bash "$ratchet" "$base" main

rm -f "$repo.out"
if [[ $failures -gt 0 ]]; then
  echo "$failures check(s) failed."
  exit 1
fi
echo "All checks passed."
