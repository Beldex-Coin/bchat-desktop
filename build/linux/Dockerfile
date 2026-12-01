# Builds BChat Linux packages against Ubuntu 20.04's glibc 2.31 so they run on Ubuntu 20.04 - 24.04.
# Ubuntu 20.04 is past standard support (May 2025): it is only used for its old glibc, the packages
# themselves are smoke-tested on 20.04, 22.04 and 24.04 (smoke-test.sh).
# BASE_IMAGE is pinned by digest and NODE_SHA256 checks the Node download - docker-build.sh passes
# both from versions.lock.
ARG BASE_IMAGE=ubuntu:20.04
FROM ${BASE_IMAGE}

ENV DEBIAN_FRONTEND=noninteractive
# gcc-10/g++-10: Node 24 headers need -std=gnu++20, which focal's default GCC 9 lacks.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    build-essential gcc-10 g++-10 python3 git ca-certificates curl xz-utils rpm file binutils \
  && rm -rf /var/lib/apt/lists/*

ARG NODE_VERSION
ARG NODE_SHA256
RUN test -n "$NODE_VERSION" && test -n "$NODE_SHA256" \
  && curl -fsSL -o /tmp/node.tar.xz \
    "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz" \
  && echo "${NODE_SHA256}  /tmp/node.tar.xz" | sha256sum -c - \
  && tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1 \
  && rm /tmp/node.tar.xz \
  && npm install -g yarn@1.22.22 pnpm@10.18.1 node-gyp@12.4.0

# rustup only; the toolchain named by @signalapp/sqlcipher's rust-toolchain file is installed at
# build time (build-sqlcipher.sh). Same checksum-pinned rustup-init as upstream node-sqlcipher.
ENV CARGO_HOME=/opt/cargo RUSTUP_HOME=/opt/rustup PATH=/opt/cargo/bin:$PATH
ARG RUSTUP_SHA=ad1f8b5199b3b9e231472ed7aa08d2e5d1d539198a15c5b1e53c746aad81d27b
RUN curl -fsSL -o /tmp/rustup-init \
    https://static.rust-lang.org/rustup/archive/1.21.1/x86_64-unknown-linux-gnu/rustup-init \
  && echo "${RUSTUP_SHA}  /tmp/rustup-init" | sha256sum -c - \
  && chmod +x /tmp/rustup-init \
  && /tmp/rustup-init -y --no-modify-path --profile minimal --default-toolchain none \
  && rm /tmp/rustup-init
