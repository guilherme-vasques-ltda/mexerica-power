#!/usr/bin/env bash
# Reads commits from the standard input, newest first, and prints the first one that is
# older than <head-rev> in its history. Prints nothing when there is none.
#
#   scripts/mexerica/last-green.sh <repo> <head-rev>
set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "usage: $0 <repo> <head-rev>" >&2
  exit 2
fi

repo="$1"
head="$(git -C "$repo" rev-parse --verify "$2^{commit}")"
found=""
while read -r commit; do
  # Reads to the end even after a match, so the command that lists them never breaks.
  if [[ -z $found && $commit != "$head" ]] &&
    git -C "$repo" merge-base --is-ancestor "$commit" "$head" 2>/dev/null; then
    found="$commit"
  fi
done
echo "$found"
