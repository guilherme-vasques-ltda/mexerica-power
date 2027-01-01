#!/bin/bash
# Runs inside ubuntu:22.04 (glibc 2.35, like the CI runner): openab for linux x64/arm64 (gnu) and the CLI for x64/arm64 (musl).
# openab needs --features unified (the ACP gateway), as the runtime image, prepare.mjs and release-cli.yml build it:
# without it openab exits with "no adapter configured" and no agent starts.
set -euxo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl ca-certificates build-essential pkg-config git musl-tools gcc-aarch64-linux-gnu libc6-dev-arm64-cross python3-pip >/dev/null
curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain 1.99.0 >/dev/null
. "$HOME/.cargo/env"
rustup target add x86_64-unknown-linux-gnu aarch64-unknown-linux-gnu x86_64-unknown-linux-musl aarch64-unknown-linux-musl
pip3 install -q ziglang cargo-zigbuild
export CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_LINKER=aarch64-linux-gnu-gcc CC_aarch64_unknown_linux_gnu=aarch64-linux-gnu-gcc
export CARGO_TARGET_DIR=/out/target CARGO_INCREMENTAL=0
cd /src/apps/runtime/openab
for t in x86_64-unknown-linux-gnu aarch64-unknown-linux-gnu; do cargo build --release --locked --features unified --target $t; done
# The CLI pins its own toolchain (apps/cli/rust-toolchain.toml).
rustup toolchain install 1.94.0 --profile minimal --target x86_64-unknown-linux-musl --target aarch64-unknown-linux-musl
cd /src/apps/cli
cargo build --release --locked --target x86_64-unknown-linux-musl
cargo zigbuild --release --locked --target aarch64-unknown-linux-musl
mkdir -p /out/bin
cp /out/target/x86_64-unknown-linux-gnu/release/openab /out/bin/openab-linux-x64
cp /out/target/aarch64-unknown-linux-gnu/release/openab /out/bin/openab-linux-arm64
for t in x86_64-unknown-linux-musl aarch64-unknown-linux-musl; do
  mkdir -p /out/bin/cli-$t && cp /out/target/$t/release/mexerica /out/target/$t/release/nuphos /out/bin/cli-$t/
done
echo RUST-OK
