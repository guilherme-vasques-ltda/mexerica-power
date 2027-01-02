# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
# Sourced, not executed: what the CLI installers of the builtin skills share.
#
#   install_arch            prints amd64 or arm64
#   install_binary SRC NAME moves a binary onto PATH, for this shell too
#   check_download FILE SUM fails unless FILE has the SHA-256 its publisher lists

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

check_download() {
  local actual
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum <"$1")"
  else
    actual="$(shasum -a 256 <"$1")"
  fi
  if [ -z "$2" ] || [ "${actual%% *}" != "$2" ]; then
    echo "the download does not match the publisher's checksum; nothing was installed" >&2
    return 1
  fi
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
