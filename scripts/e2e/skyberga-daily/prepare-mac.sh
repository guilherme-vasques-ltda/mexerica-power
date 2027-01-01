#!/bin/bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
# Runs on a disposable Mac: puts the app there, in Portuguese, with the invented sites on this side
# of the tunnel. It changes the language and empties folders: never run it on a person's Mac.
#   prepare-mac.sh <address or path of Mexerica-<version>-arm64.zip> yes-this-mac-is-disposable
set -euo pipefail
[ "${2:-}" = yes-this-mac-is-disposable ] || { echo 'only for a disposable Mac' >&2; exit 2; }
case $1 in http*) curl -fsSL -o /tmp/app.zip "$1" ;; *) cp "$1" /tmp/app.zip ;; esac
sudo rm -rf /Applications/Mexerica.app
sudo ditto -x -k /tmp/app.zip /Applications
sudo chown -R "$USER" /Applications/Mexerica.app
xattr -dr com.apple.quarantine /Applications/Mexerica.app 2>/dev/null || true
grep -q oficina.test /etc/hosts ||
  printf '127.0.0.1 %s.test\n' oficina chamados conversas estoque ramais vitrine entrega agenda \
    preferencias catalogo frete reservas cadastro equipe contato correio contas manual pedidos restaurante | sudo tee -a /etc/hosts >/dev/null
defaults write -g AppleLanguages '("pt-BR")'
defaults write -g AppleLocale pt_BR
defaults write -g NSQuitAlwaysKeepsWindows -bool false
defaults write -g ApplePersistenceIgnoreState -bool true
defaults write com.apple.TextEdit NSQuitAlwaysKeepsWindows -bool false
touch ~/.disposable-mac
killall Finder Dock SystemUIServer cfprefsd 2>/dev/null || true
# Notes greets once and then offers iCloud: both would stand in the way of every request with notes.
open -a Notes && sleep 4
for _ in 1 2 3 4 5 6; do
  osascript >/dev/null 2>&1 <<'APPLE' || true
tell application "System Events" to tell process "Notes"
  set frontmost to true
  repeat with label in {"Continuar", "Continue", "Cancelar", "Cancel"}
    try
      click button (label as text) of sheet 1 of window 1
      delay 1
    end try
  end repeat
end tell
APPLE
  sleep 1
done
pkill -9 -x Notes || true
open -a Notes && sleep 3
echo "Notes, to look at before the run:"
osascript -e 'tell application "System Events" to tell process "Notes" to get {name of windows, count of sheets of window 1}' || true
pkill -9 -x Notes || true
plutil -extract CFBundleShortVersionString raw /Applications/Mexerica.app/Contents/Info.plist
sw_vers -productVersion
