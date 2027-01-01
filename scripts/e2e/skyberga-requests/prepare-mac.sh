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
    preferencias catalogo frete reservas cadastro equipe contato | sudo tee -a /etc/hosts >/dev/null
defaults write -g AppleLanguages '("pt-BR")'
defaults write -g AppleLocale pt_BR
defaults write -g NSQuitAlwaysKeepsWindows -bool false
defaults write -g ApplePersistenceIgnoreState -bool true
defaults write com.apple.TextEdit NSQuitAlwaysKeepsWindows -bool false
touch ~/.disposable-mac
killall Finder Dock SystemUIServer cfprefsd 2>/dev/null || true
# Notes greets once: Return goes past it.
open -a Notes && sleep 4
osascript -e 'tell application "System Events" to key code 36' || true
sleep 1 && pkill -9 -x Notes || true
plutil -extract CFBundleShortVersionString raw /Applications/Mexerica.app/Contents/Info.plist
sw_vers -productVersion
