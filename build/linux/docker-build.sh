#!/usr/bin/env bash
# Builds Linux release packages that run on Ubuntu 20.04 - 24.04. Output: dist/linux-compat/
# Ubuntu 20.04 is past standard support (May 2025); it is kept for its glibc 2.31 only.
#
# The base image digest and the Node tarball checksum are pinned in build/linux/versions.lock.
# Run with --update-lock after changing .nvmrc (or to move to a newer 20.04 image): it writes the
# current values, which should be reviewed and committed.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/dist/linux-compat"
IMAGE=bchat-linux-build:20.04
LOCK="$ROOT/build/linux/versions.lock"
WANTED_NODE="$(cat "$ROOT/.nvmrc")"

if [ "${1:-}" = "--update-lock" ]; then
  docker pull ubuntu:20.04
  base="$(docker inspect --format '{{index .RepoDigests 0}}' ubuntu:20.04)"
  sums="$(curl -fsSL "https://nodejs.org/dist/v${WANTED_NODE}/SHASUMS256.txt")"
  node_sha="$(echo "$sums" | awk -v f="node-v${WANTED_NODE}-linux-x64.tar.xz" '$2 == f { print $1 }')"
  test -n "$base" && test -n "$node_sha"
  printf 'BASE_IMAGE=%s\nNODE_VERSION=%s\nNODE_SHA256=%s\n' "$base" "$WANTED_NODE" "$node_sha" >"$LOCK"
  echo "Wrote $LOCK - review it and commit it."
  exit 0
fi

if [ ! -f "$LOCK" ]; then
  echo "Missing $LOCK - run: $0 --update-lock" >&2
  exit 1
fi
# shellcheck source=/dev/null
. "$LOCK"
if [ "$NODE_VERSION" != "$WANTED_NODE" ]; then
  echo "versions.lock has Node $NODE_VERSION but .nvmrc wants $WANTED_NODE - run: $0 --update-lock" >&2
  exit 1
fi
case "$BASE_IMAGE" in
  *@sha256:*) ;;
  *) echo "BASE_IMAGE in versions.lock is not pinned by digest" >&2; exit 1 ;;
esac

docker build \
  --build-arg BASE_IMAGE="$BASE_IMAGE" \
  --build-arg NODE_VERSION="$NODE_VERSION" \
  --build-arg NODE_SHA256="$NODE_SHA256" \
  -t "$IMAGE" -f "$ROOT/build/linux/Dockerfile" "$ROOT/build/linux"
mkdir -p "$OUT"
docker run --rm \
  -e HOST_UID="$(id -u)" -e HOST_GID="$(id -g)" \
  -e YARN_CACHE_FOLDER=/cache/yarn \
  -e ELECTRON_CACHE=/cache/electron \
  -e ELECTRON_BUILDER_CACHE=/cache/electron-builder \
  -e RUSTUP_HOME=/cache/rustup \
  -v "$ROOT":/src:ro \
  -v "$OUT":/out \
  -v bchat-linux-build-cache:/cache \
  "$IMAGE" bash /src/build/linux/build-in-container.sh
