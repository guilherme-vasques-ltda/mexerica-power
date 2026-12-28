# Sourced, not executed: what the CLI installers of the builtin skills share.
#
#   install_arch            prints amd64 or arm64
#   install_binary SRC NAME moves a binary onto PATH, for this shell too

install_arch() {
  local arch
  arch="$(uname -m)"
  case "$arch" in
    x86_64|amd64) echo amd64 ;;
    aarch64|arm64) echo arm64 ;;
    *)
      echo "unsupported arch: $arch" >&2
      return 1
      ;;
  esac
}

install_binary() {
  if [ -w /usr/local/bin ]; then
    mv "$1" "/usr/local/bin/$2"
  elif command -v sudo >/dev/null 2>&1 && sudo -n true >/dev/null 2>&1; then
    sudo -n mv "$1" "/usr/local/bin/$2"
  else
    mkdir -p "$HOME/.local/bin"
    mv "$1" "$HOME/.local/bin/$2"
    case ":$PATH:" in
      *:"$HOME/.local/bin":*) ;;
      *) export PATH="$HOME/.local/bin:$PATH" ;;
    esac
    echo "Installed to ~/.local/bin/$2 — add it to PATH for future shells."
  fi
}
