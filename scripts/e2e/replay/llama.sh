#!/usr/bin/env bash
set -euo pipefail

start_local_model() {
  local directory=$1 binary model architecture archive server
  mkdir -p "$directory/bin"
  architecture=$(uname -m)
  [[ $(uname -s) == Darwin && $architecture == arm64 ]] || return 2
  archive="$directory/llama.tar.gz"
  model="$directory/model.gguf"
  curl -fsSL --retry 1 --max-time 300 -o "$archive" \
    https://github.com/ggml-org/llama.cpp/releases/download/b13842/llama-b13842-bin-macos-arm64.tar.gz
  printf '%s  %s\n' 521315441466304bd7af15533003b6f95eb5e0ef6e204c7c5f1b9327a756b3bd "$archive" | shasum -a 256 -c -
  curl -fsSL --retry 1 --max-time 360 -o "$model" \
    https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/bc640142c66e1fdd12af0bd68f40445458f3869b/Qwen3-4B-Q4_K_M.gguf
  printf '%s  %s\n' 7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5 "$model" | shasum -a 256 -c -
  tar -xz -C "$directory/bin" -f "$archive"
  binary=$(find "$directory/bin" -name llama-server -type f -print -quit)
  test -x "$binary"
  LOCAL_PORT=$(node -e 'const server=require("node:net").createServer(); server.listen(0,"127.0.0.1",()=>{console.log(server.address().port);server.close()})')
  "$binary" -m "$model" --alias bench-qwen --host 127.0.0.1 --port "$LOCAL_PORT" --ctx-size 4096 \
    --parallel 1 --threads 4 --n-gpu-layers 99 --jinja --no-webui >/dev/null 2>&1 &
  LOCAL_PID=$!
  for _ in $(seq 1 60); do
    kill -0 "$LOCAL_PID" 2>/dev/null || return 3
    if curl -fsS --max-time 1 -o /dev/null "http://127.0.0.1:$LOCAL_PORT/health"; then return 0; fi
    sleep 1
  done
  return 4
}
