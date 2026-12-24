#!/bin/sh
# Installed on MyDevil as the forced command for the CI SSH key.
set -eu
base="$HOME/.lumaire-deploy"
live="$HOME/domains/lumaire.entervive.pl/public_nodejs"
mkdir -p "$base"
lock="$base/lock"
mkdir "$lock" || { echo "Deployment already running" >&2; exit 1; }
stage=""
cleanup() {
  [ -z "$stage" ] || rm -rf "$stage"
  rmdir "$lock"
}
trap cleanup EXIT
stage=$(mktemp -d "$base/ci.XXXXXXXX")
tar -xf - -C "$stage"
test -f "$stage/app.js"
test -f "$stage/server-prod.mjs"
test -f "$stage/firebase-applet-config.json"
test -f "$stage/dist/index.html"
cd "$stage"
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
chmod 755 "$stage"
test -d "$live"
rsync -a --delete --exclude='/.cache/' --exclude='/.env' --exclude='/tmp/' "$stage/" "$live/"
mkdir -p "$live/tmp"
touch "$live/tmp/restart.txt"
devil www restart lumaire.entervive.pl
