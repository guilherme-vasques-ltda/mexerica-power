#!/bin/sh
# Writes .env from .env.example with fresh secrets. Never overwrites an existing .env.
set -eu
cd "$(dirname "$0")"

if [ -e .env ]; then
  echo ".env already exists; delete it first to regenerate." >&2
  exit 1
fi

hex() { openssl rand -hex 32; }

umask 077
SECRET=$(hex)
sed \
  -e "s|^MEXERICA_JWT_SECRET=.*|MEXERICA_JWT_SECRET=$SECRET|" \
  -e "s|^S3_SECRET_KEY=.*|S3_SECRET_KEY=$(hex)|" \
  .env.example >.env
# Legacy twin with the same value, for anything still reading the old name.
printf '\nNUPHOS_JWT_SECRET=%s\n' "$SECRET" >>.env
echo "Wrote $(pwd)/.env."
