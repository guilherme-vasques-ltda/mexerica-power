#!/usr/bin/env bash
# Usage: private-tmp.sh <dir> <cache dir> <command...>. Runs the command with <dir> as its /tmp, so parallel
# runs cannot read each other's files. The cache stays reachable when it lives under /tmp itself.
set -e
own=$1 cache=$2
shift 2
mount --make-rprivate /

if [[ $cache == /tmp/* ]]; then
  mkdir -p "$own/${cache#/tmp/}"
  mount --rbind "$cache" "$own/${cache#/tmp/}"
fi
mount --rbind "$own" /tmp
cd "$PWD"
exec "$@"
