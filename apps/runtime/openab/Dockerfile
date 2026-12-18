# The openab base for the runtime image (../image/Dockerfile), which takes only
# /usr/local/bin/openab from it.
#
# The Rust image is pinned, so a toolchain or glibc upgrade only lands here on
# purpose. Get a new digest with:
#   docker pull rust:1-bookworm && docker inspect rust:1-bookworm --format '{{index .RepoDigests 0}}'
FROM rust:1-bookworm@sha256:348bbd81d9ca743b08e1093f830fb4c0460cedbf34e99689bb8f68872a33efd8 AS build
WORKDIR /build
COPY Cargo.toml Cargo.lock ./
COPY crates/ crates/
COPY vendor/ vendor/
COPY src/ src/
RUN cargo build --release --locked --features unified

FROM scratch
COPY --from=build /build/target/release/openab /usr/local/bin/openab
