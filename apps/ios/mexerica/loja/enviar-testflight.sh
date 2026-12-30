#!/usr/bin/env bash
# Monta, assina e (só com --enviar) envia o Mexerica iOS ao TestFlight. Roda num Mac com Xcode 27.2+.
# Uso: de apps/ios: bash mexerica/loja/enviar-testflight.sh [--criar-perfis] [--enviar]
#   sem --enviar: para depois de gerar o .ipa assinado em build/mexerica-loja/ (nada é enviado;
#     a API do App Store Connect ainda é consultada para baixar os perfis).
#   --criar-perfis: cria na conta da Apple os 4 perfis App Store que faltarem (só com o ok do dono).
# Variáveis (só por nome, nunca no repositório):
#   APPLE_TEAM_ID                                  time da conta Apple Developer
#   ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8_BASE64   chave da API do App Store Connect (.p8 em base64)
#   IOS_DIST_P12_BASE64, IOS_DIST_P12_PASSWORD     certificado Apple Distribution exportado (.p12)
#   MEXERICA_IOS_BUILD_NUMBER                      opcional; padrão: minuto UTC (AAAAMMDDhhmm)
# "mexericaStore": { "carPlay": false } no package.json deste commit monta o pacote sem CarPlay.
set -euo pipefail
umask 077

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

# Os segredos saem do ambiente: cada comando recebe só o que precisa, nunca por argumento.
asc_key_id="$ASC_KEY_ID"
asc_issuer_id="$ASC_ISSUER_ID"
asc_key_p8="$ASC_KEY_P8_BASE64"
p12_base64="$IOS_DIST_P12_BASE64"
p12_password="$IOS_DIST_P12_PASSWORD"
unset ASC_KEY_ID ASC_ISSUER_ID ASC_KEY_P8_BASE64 IOS_DIST_P12_BASE64 IOS_DIST_P12_PASSWORD

project=nuphos-ios.xcodeproj/project.pbxproj
entitlements=nuphos-ios/nuphos-ios.entitlements
info=nuphos-ios/Info.plist
profiles_dir="$HOME/Library/MobileDevice/Provisioning Profiles"
work="$(mktemp -d)"
secrets="$(mktemp -d)"
run_id="$(basename "$secrets")"
keychain="$secrets/mexerica-loja.keychain-db"
original_keychains=()
while IFS= read -r line; do
  line="${line#"${line%%[![:space:]]*}"}"
  line="${line#\"}"
  original_keychains+=("${line%\"}")
done < <(security list-keychains -d user)
cp "$project" "$work/project.pbxproj"
cp "$entitlements" "$work/app.entitlements"
cp "$info" "$work/Info.plist"

warn() { echo "Aviso na limpeza: $1" >&2; }
cleanup() {
  set +e
  # Primeiro o que guarda segredo; cada etapa roda mesmo se outra falhar.
  if [ -e "$keychain" ]; then security delete-keychain "$keychain" >/dev/null 2>&1 || warn "chaveiro temporário não apagado"; fi
  rm -rf "$secrets" || warn "pasta de segredos não apagada"
  rm -f "$profiles_dir/mexerica-loja-$run_id-"*.mobileprovision || warn "perfis desta execução não apagados"
  security list-keychains -d user -s "${original_keychains[@]}" || warn "lista de chaveiros não restaurada"
  cp "$work/project.pbxproj" "$project" || warn "project.pbxproj não restaurado"
  cp "$work/app.entitlements" "$entitlements" || warn "entitlements não restaurado"
  cp "$work/Info.plist" "$info" || warn "Info.plist não restaurado"
  rm -rf "$work" || warn "pasta de trabalho não apagada"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

version="$(node -p "require('./package.json').version")"
build="${MEXERICA_IOS_BUILD_NUMBER:-$(date -u +%Y%m%d%H%M)}"
[[ "$build" =~ ^[0-9]+$ ]] || { echo "MEXERICA_IOS_BUILD_NUMBER precisa ser um número" >&2; exit 1; }
echo "Versão $version (build $build), commit $(git rev-parse --short HEAD 2>/dev/null || echo sem-git)"

# Certificado num chaveiro temporário, apagado no fim. O .p12 é recifrado com uma senha descartável,
# para a senha real não ir como argumento do security.
printf '%s' "$p12_base64" | base64 -d > "$secrets/dist.p12"
pkcs12_read() {
  P12_PASSWORD="$p12_password" openssl pkcs12 -in "$secrets/dist.p12" -passin env:P12_PASSWORD -legacy "$@" 2>/dev/null ||
    P12_PASSWORD="$p12_password" openssl pkcs12 -in "$secrets/dist.p12" -passin env:P12_PASSWORD "$@"
}
serial="$(pkcs12_read -nokeys | openssl x509 -noout -serial | cut -d= -f2)"
import_password="$(uuidgen)"
IMPORT_PASSWORD="$import_password" openssl pkcs12 -export -out "$secrets/import.p12" \
  -inkey <(pkcs12_read -nodes -nocerts) -in <(pkcs12_read -nokeys) \
  -passout env:IMPORT_PASSWORD -certpbe PBE-SHA1-3DES -keypbe PBE-SHA1-3DES -macalg sha1
rm -f "$secrets/dist.p12"
keychain_password="$(uuidgen)"
security create-keychain -p "$keychain_password" "$keychain"
security set-keychain-settings -lut 7200 "$keychain"
security unlock-keychain -p "$keychain_password" "$keychain"
security list-keychains -d user -s "$keychain" "${original_keychains[@]}"
security import "$secrets/import.p12" -k "$keychain" -P "$import_password" -T /usr/bin/codesign -T /usr/bin/security >/dev/null
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$keychain_password" "$keychain" >/dev/null
rm -f "$secrets/import.p12"

# Perfis App Store do Mexerica, baixados da conta (ou criados com --criar-perfis).
ASC_KEY_ID="$asc_key_id" ASC_ISSUER_ID="$asc_issuer_id" ASC_KEY_P8_BASE64="$asc_key_p8" \
  node mexerica/loja/perfis.mjs "$secrets/profiles" "$serial" $create_profiles
mkdir -p "$profiles_dir"
for file in "$secrets/profiles/"*.mobileprovision; do
  cp "$file" "$profiles_dir/mexerica-loja-$run_id-$(basename "$file")"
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
security cms -D -i "$secrets/profiles/computer.mexerica.appios.mobileprovision" > "$work/profile.plist"
if ! /usr/libexec/PlistBuddy -c 'Print :Entitlements:aps-environment' "$work/profile.plist" >/dev/null 2>&1; then
  echo "Aviso: o perfil do app não tem Push Notifications; este build sai sem notificação."
  /usr/libexec/PlistBuddy -c 'Delete :aps-environment' "$entitlements"
fi
# Perfil sem a capacidade do CarPlay: o app sai sem CarPlay em vez de falhar na assinatura.
carplay='com.apple.developer.carplay-voice-based-conversation'
if ! /usr/libexec/PlistBuddy -c "Print :Entitlements:$carplay" "$work/profile.plist" >/dev/null 2>&1; then
  echo "Aviso: o perfil do app não tem a capacidade do CarPlay; este build sai sem CarPlay."
  /usr/libexec/PlistBuddy -c "Delete :$carplay" "$entitlements" 2>/dev/null || true
fi
# Pacote sem CarPlay: saem juntas a permissão, a tela do carro e o áudio em segundo plano, que servem às ligações.
if [ "$(node -p "require('./package.json').mexericaStore?.carPlay !== false")" = false ]; then
  echo "Este build sai sem CarPlay e sem áudio em segundo plano, como pede o package.json."
  /usr/libexec/PlistBuddy -c "Delete :$carplay" "$entitlements" 2>/dev/null || true
  /usr/libexec/PlistBuddy -c 'Delete :UIBackgroundModes' "$info"
  /usr/libexec/PlistBuddy -c 'Delete :UIApplicationSceneManifest:UISceneConfigurations:CPTemplateApplicationSceneSessionRoleApplication' "$info"
fi

out=build/mexerica-loja
rm -rf "$out" && mkdir -p "$out"
xcodebuild -project nuphos-ios.xcodeproj -scheme nuphos-ios -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$out/Mexerica.xcarchive" \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID" MARKETING_VERSION="$version" CURRENT_PROJECT_VERSION="$build" \
  archive | tail -20

key_path="$secrets/AuthKey.p8"
printf '%s' "$asc_key_p8" | base64 -d > "$key_path"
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
  -authenticationKeyPath "$key_path" -authenticationKeyID "$asc_key_id" -authenticationKeyIssuerID "$asc_issuer_id" | tail -20

if [ -n "$upload" ]; then
  echo "Enviado ao App Store Connect: versão $version, build $build. Aparece no TestFlight em 15 a 30 minutos."
else
  ipa="$(ls "$out/export/"*.ipa)"
  shasum -a 256 "$ipa"
  echo "Pronto, sem envio: $ipa. Para enviar, rode de novo com --enviar."
fi
