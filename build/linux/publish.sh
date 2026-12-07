#!/usr/bin/env bash
# Uploads the Linux packages built by docker-build.sh (dist/) to the GitHub release
# for the current package.json version, the same place `electron-builder --publish=always` uploads.
# Run it only after smoke-test.sh has passed; `yarn build-release-publish` on Linux does both.
# Needs GH_TOKEN in the environment.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/dist"
VERSION="$(node -p "require('$ROOT/package.json').version")"

FILES=(
  "$OUT/bchat-desktop-linux-amd64-$VERSION.deb"
  "$OUT/bchat-desktop-linux-x86_64-$VERSION.rpm"
  "$OUT/bchat-desktop-linux-x64-$VERSION.freebsd"
  "$OUT/bchat-desktop-linux-x86_64-$VERSION.AppImage"
  # Auto-update metadata for the AppImage.
  "$OUT/latest-linux.yml"
)

for f in "${FILES[@]}"; do
  if [ ! -f "$f" ]; then
    echo "Missing $f - run build/linux/docker-build.sh first" >&2
    exit 1
  fi
done
if ! grep -qx "version: $VERSION" "$OUT/latest-linux.yml"; then
  echo "$OUT/latest-linux.yml is not for version $VERSION - rebuild with build/linux/docker-build.sh" >&2
  exit 1
fi

if [ -z "${GH_TOKEN:-}" ]; then
  echo "GH_TOKEN is not set - nothing was uploaded" >&2
  exit 1
fi

cd "$ROOT"
LOG="$(mktemp)"
trap 'rm -f "$LOG"' EXIT
# The target is given explicitly: unlike a build, `electron-builder publish` does not derive the
# GitHub repo from package.json.
yarn electron-builder publish --config build/linux/electron-builder-publish.json \
  --policy always --version "$VERSION" --files "${FILES[@]}" 2>&1 | tee "$LOG"
# `electron-builder publish` logs upload errors but still exits 0.
if grep -q 'error publishing' "$LOG"; then
  echo "Upload failed - see the electron-builder error above" >&2
  exit 1
fi
