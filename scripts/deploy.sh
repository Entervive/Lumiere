#!/usr/bin/env bash
set -euo pipefail

root=$(git rev-parse --show-toplevel)
key=${LUMAIRE_SSH_KEY:-"$HOME/.ssh/lumaire_deploy"}
host=entervive@s92.mydevil.net
ssh_args=(-i "$key" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=15)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

if [[ ${1:-} == --working-tree ]]; then
  source_dir=$root
else
  source_dir="$work/source"
  mkdir "$source_dir"
  git -C "$root" archive HEAD | tar -xf - -C "$source_dir"
  ln -s "$root/node_modules" "$source_dir/node_modules"
fi

cd "$source_dir"
npm run build:deploy
payload="$work/payload"
mkdir -p "$payload/public"
cp -R dist "$payload/dist"
cp server-prod.mjs firebase-applet-config.json deploy/app.js deploy/package.json deploy/package-lock.json "$payload/"

stage=$(ssh "${ssh_args[@]}" "$host" 'mkdir -p "$HOME/.lumaire-deploy"; mktemp -d "$HOME/.lumaire-deploy/release.XXXXXXXX"')
if [[ ! "$stage" =~ ^/[^[:space:]]+/\.lumaire-deploy/release\.[A-Za-z0-9]+$ ]]; then
  echo "Unexpected remote staging path" >&2
  exit 1
fi
cleanup_remote() {
  ssh "${ssh_args[@]}" "$host" "rm -rf '$stage'" >/dev/null 2>&1 || true
}
trap 'cleanup_remote; rm -rf "$work"' EXIT
COPYFILE_DISABLE=1 tar -C "$payload" -cf - . | ssh "${ssh_args[@]}" "$host" "tar -xf - -C '$stage'"
ssh "${ssh_args[@]}" "$host" "sh -s -- '$stage'" <<'REMOTE'
set -eu
stage=$1
live="$HOME/domains/lumaire.entervive.pl/public_nodejs"
lock="$HOME/.lumaire-deploy/lock"
mkdir "$lock" || { echo "Another deployment is running" >&2; exit 1; }
trap 'rmdir "$lock"' EXIT
cd "$stage"
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
test -d "$live"
chmod 755 "$stage"
rsync -a --delete --exclude='/.cache/' --exclude='/.env' --exclude='/tmp/' "$stage/" "$live/"
mkdir -p "$live/tmp"
touch "$live/tmp/restart.txt"
devil www restart lumaire.entervive.pl
REMOTE
echo "Lumaire deployed to https://lumaire.entervive.pl"
