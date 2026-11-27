#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
if [ -f .env.local ]; then
  . ./.env.local
fi
exec nsh dev "$@"
