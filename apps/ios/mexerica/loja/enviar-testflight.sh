#!/usr/bin/env bash
# Monta, assina e (só com --enviar) envia o Mexerica iOS ao TestFlight. Roda num Mac com Xcode 27.2+.
# Uso: de apps/ios: bash mexerica/loja/enviar-testflight.sh [--criar-perfis] [--enviar]
#   sem --enviar: para depois de gerar o .ipa assinado em build/mexerica-loja/ (nada sai do Mac).
#   --criar-perfis: cria na conta da Apple os 4 perfis App Store que faltarem (só com o ok do dono).
# Variáveis (só por nome, nunca no repositório):
#   APPLE_TEAM_ID                                  time da conta Apple Developer
#   ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8_BASE64   chave da API do App Store Connect (.p8 em base64)
#   IOS_DIST_P12_BASE64, IOS_DIST_P12_PASSWORD     certificado Apple Distribution exportado (.p12)
#   MEXERICA_IOS_BUILD_NUMBER                      opcional; padrão: minuto UTC (AAAAMMDDhhmm)
set -euo pipefail

cd "$(dirname "$0")/../.."
create_profiles=""
upload=""
for arg in "$@"; do
  case "$arg" in
    --criar-perfis) create_profiles="--criar" ;;
    --enviar) upload=1 ;;
    *) echo "Opção desconhecida: $arg" >&2; exit 1 ;;
  esac
done
for name in APPLE_TEAM_ID ASC_KEY_ID ASC_ISSUER_ID ASC_KEY_P8_BASE64 IOS_DIST_P12_BASE64 IOS_DIST_P12_PASSWORD; do
  [ -n "${!name:-}" ] || { echo "Falta a variável $name" >&2; exit 1; }
done

project=nuphos-ios.xcodeproj/project.pbxproj
entitlements=nuphos-ios/nuphos-ios.entitlements
work="$(mktemp -d)"
keychain="$work/mexerica-loja.keychain-db"
original_keychains="$(security list-keychains -d user | tr -d '"')"
cp "$project" "$work/project.pbxproj"
cp "$entitlements" "$work/app.entitlements"
cleanup() {
  # shellcheck disable=SC2086
  security list-keychains -d user -s $original_keychains
  cp "$work/project.pbxproj" "$project"
  cp "$work/app.entitlements" "$entitlements"
  security delete-keychain "$keychain" 2>/dev/null || true
  rm -rf "$HOME/Library/MobileDevice/Provisioning Profiles/mexerica-loja-"*
  rm -rf "$work"
}
trap cleanup EXIT

version="$(node -p "require('./package.json').version")"
build="${MEXERICA_IOS_BUILD_NUMBER:-$(date -u +%Y%m%d%H%M)}"
[[ "$build" =~ ^[0-9]+$ ]] || { echo "MEXERICA_IOS_BUILD_NUMBER precisa ser um número" >&2; exit 1; }
echo "Versão $version (build $build), commit $(git rev-parse --short HEAD 2>/dev/null || echo sem-git)"

# Certificado num chaveiro temporário, apagado no fim.
p12="$work/dist.p12"
printf '%s' "$IOS_DIST_P12_BASE64" | base64 -d > "$p12"
keychain_password="$(uuidgen)"
security create-keychain -p "$keychain_password" "$keychain"
security set-keychain-settings -lut 7200 "$keychain"
security unlock-keychain -p "$keychain_password" "$keychain"
# shellcheck disable=SC2046
security list-keychains -d user -s "$keychain" $(security list-keychains -d user | tr -d '"')
security import "$p12" -k "$keychain" -P "$IOS_DIST_P12_PASSWORD" -T /usr/bin/codesign -T /usr/bin/security >/dev/null
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$keychain_password" "$keychain" >/dev/null
serial="$(openssl pkcs12 -in "$p12" -passin env:IOS_DIST_P12_PASSWORD -nokeys -legacy 2>/dev/null ||
  openssl pkcs12 -in "$p12" -passin env:IOS_DIST_P12_PASSWORD -nokeys)"
serial="$(printf '%s' "$serial" | openssl x509 -noout -serial | cut -d= -f2)"
rm -f "$p12"

# Perfis App Store do Mexerica, baixados da conta (ou criados com --criar-perfis).
node mexerica/loja/perfis.mjs "$work/profiles" "$serial" $create_profiles
profiles_dir="$HOME/Library/MobileDevice/Provisioning Profiles"
mkdir -p "$profiles_dir"
for file in "$work/profiles/"*.mobileprovision; do
  cp "$file" "$profiles_dir/mexerica-loja-$(basename "$file")"
done

# O projeto da origem aponta para os perfis dela; nesta cópia de trabalho, troca pelos nossos (restaurado no fim).
replace_profile() {
  local from="$1" to="$2"
  grep -q "PROVISIONING_PROFILE_SPECIFIER = \"$from" "$project" ||
    { echo "Perfil da origem não encontrado no projeto: $from" >&2; exit 1; }
  sed -i '' -E "s/PROVISIONING_PROFILE_SPECIFIER = \"$from[^\"]*\"/PROVISIONING_PROFILE_SPECIFIER = \"$to\"/" "$project"
}
replace_profile "Nuphos iOS App Store" "Mexerica iOS App Store"
replace_profile "Nuphos Widgets App Store" "Mexerica Widgets App Store"
replace_profile "Nuphos Notifications App Store" "Mexerica Notifications App Store"
replace_profile "Nuphos Share App Store" "Mexerica Share App Store"

# Perfil sem Push Notifications: o app sai sem push em vez de falhar na assinatura.
security cms -D -i "$work/profiles/computer.mexerica.appios.mobileprovision" > "$work/profile.plist"
if ! /usr/libexec/PlistBuddy -c 'Print :Entitlements:aps-environment' "$work/profile.plist" >/dev/null 2>&1; then
  echo "Aviso: o perfil do app não tem Push Notifications; este build sai sem notificação."
  /usr/libexec/PlistBuddy -c 'Delete :aps-environment' "$entitlements"
fi

out=build/mexerica-loja
rm -rf "$out" && mkdir -p "$out"
xcodebuild -project nuphos-ios.xcodeproj -scheme nuphos-ios -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$out/Mexerica.xcarchive" \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID" MARKETING_VERSION="$version" CURRENT_PROJECT_VERSION="$build" \
  archive | tail -20

key_path="$work/AuthKey.p8"
printf '%s' "$ASC_KEY_P8_BASE64" | base64 -d > "$key_path"
export_options="$work/ExportOptions.plist"
cat > "$export_options" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>$([ -n "$upload" ] && echo upload || echo export)</string>
  <key>signingStyle</key><string>manual</string>
  <key>signingCertificate</key><string>Apple Distribution</string>
  <key>teamID</key><string>$APPLE_TEAM_ID</string>
  <key>provisioningProfiles</key>
  <dict>
    <key>computer.mexerica.appios</key><string>Mexerica iOS App Store</string>
    <key>computer.mexerica.appios.widgets</key><string>Mexerica Widgets App Store</string>
    <key>computer.mexerica.appios.notifications</key><string>Mexerica Notifications App Store</string>
    <key>computer.mexerica.appios.share</key><string>Mexerica Share App Store</string>
  </dict>
  <key>uploadSymbols</key><true/>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict>
</plist>
PLIST

xcodebuild -exportArchive -archivePath "$out/Mexerica.xcarchive" -exportOptionsPlist "$export_options" \
  -exportPath "$out/export" \
  -authenticationKeyPath "$key_path" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID" | tail -20

if [ -n "$upload" ]; then
  echo "Enviado ao App Store Connect: versão $version, build $build. Aparece no TestFlight em 15 a 30 minutos."
else
  ipa="$(ls "$out/export/"*.ipa)"
  shasum -a 256 "$ipa"
  echo "Pronto, sem envio: $ipa. Para enviar, rode de novo com --enviar."
fi
