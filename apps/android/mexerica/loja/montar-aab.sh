#!/usr/bin/env bash
# Monta o AAB de loja do Mexerica Android e assina com a chave de envio (upload key).
# Uso: rode de apps/android: bash mexerica/loja/montar-aab.sh
# Variáveis (só por nome, nunca no repositório):
#   MEXERICA_GOOGLE_SERVICES_JSON_BASE64  google-services.json do projeto Firebase do Mexerica
#   ANDROID_UPLOAD_KEYSTORE_BASE64        chave de envio (.jks) em base64
#   ANDROID_UPLOAD_STORE_PASSWORD, ANDROID_UPLOAD_KEY_ALIAS, ANDROID_UPLOAD_KEY_PASSWORD
#   ANDROID_UPLOAD_CERT_SHA256            impressão digital SHA-256 esperada do certificado de envio
#   MEXERICA_ANDROID_VERSION_CODE         opcional; padrão X*10000+Y*100+Z da versão do package.json
# Saída: app/build/mexerica-loja/ com o AAB assinado, o mapping.txt e SHA256SUMS.txt.
set -euo pipefail
umask 077

cd "$(dirname "$0")/../.."
for name in MEXERICA_GOOGLE_SERVICES_JSON_BASE64 ANDROID_UPLOAD_KEYSTORE_BASE64 ANDROID_UPLOAD_STORE_PASSWORD \
  ANDROID_UPLOAD_KEY_ALIAS ANDROID_UPLOAD_KEY_PASSWORD ANDROID_UPLOAD_CERT_SHA256; do
  [ -n "${!name:-}" ] || { echo "Falta a variável $name" >&2; exit 1; }
done
[ ! -e app/google-services.json ] ||
  { echo "Já existe app/google-services.json; tire-o antes (o script grava e apaga o seu)." >&2; exit 1; }

# Os segredos saem do ambiente: o Gradle não recebe nenhum, e só keytool/jarsigner recebem as senhas.
google_services="$MEXERICA_GOOGLE_SERVICES_JSON_BASE64"
keystore_base64="$ANDROID_UPLOAD_KEYSTORE_BASE64"
store_password="$ANDROID_UPLOAD_STORE_PASSWORD"
key_password="$ANDROID_UPLOAD_KEY_PASSWORD"
key_alias="$ANDROID_UPLOAD_KEY_ALIAS"
expected="$(printf '%s' "$ANDROID_UPLOAD_CERT_SHA256" | tr -d ': ' | tr 'a-f' 'A-F')"
unset MEXERICA_GOOGLE_SERVICES_JSON_BASE64 ANDROID_UPLOAD_KEYSTORE_BASE64 ANDROID_UPLOAD_STORE_PASSWORD \
  ANDROID_UPLOAD_KEY_PASSWORD ANDROID_UPLOAD_KEY_ALIAS ANDROID_UPLOAD_CERT_SHA256

work="$(mktemp -d)"
wrote_google_services=""
warn() { echo "Aviso na limpeza: $1" >&2; }
cleanup() {
  set +e
  rm -rf "$work" || warn "pasta da chave não apagada"
  if [ -n "$wrote_google_services" ]; then rm -f app/google-services.json || warn "google-services.json não apagado"; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM

wrote_google_services=1
printf '%s' "$google_services" | base64 -d > app/google-services.json
grep -q '"package_name": *"computer.mexerica.android"' app/google-services.json ||
  { echo "O google-services.json não tem o app computer.mexerica.android" >&2; exit 1; }

version="$(node -p "require('./package.json').version")"
IFS=. read -r major minor patch <<< "$version"
code="${MEXERICA_ANDROID_VERSION_CODE:-$((major * 10000 + minor * 100 + patch))}"
echo "Versão $version (código $code), commit $(git rev-parse --short HEAD 2>/dev/null || echo sem-git)"

./gradlew --no-daemon -PnuphosVersionCode="$code" -PnuphosVersionName="$version" :app:bundleRelease
aab=app/build/outputs/bundle/release/app-release.aab
mapping=app/build/outputs/mapping/release/mapping.txt

keystore="$work/upload.jks"
printf '%s' "$keystore_base64" | base64 -d > "$keystore"
actual="$(STORE_PASSWORD="$store_password" keytool -list -v -keystore "$keystore" -storepass:env STORE_PASSWORD \
  -alias "$key_alias" | awk '/SHA256:/ {print $2; exit}' | tr -d ':' | tr 'a-f' 'A-F')"
[ -n "$actual" ] && [ "$actual" = "$expected" ] ||
  { echo "A chave de envio não bate com ANDROID_UPLOAD_CERT_SHA256" >&2; exit 1; }

out=app/build/mexerica-loja
rm -rf "$out" && mkdir -p "$out"
signed="$out/mexerica-android-$version-$code.aab"
cp "$aab" "$signed"
STORE_PASSWORD="$store_password" KEY_PASSWORD="$key_password" jarsigner -keystore "$keystore" \
  -storepass:env STORE_PASSWORD -keypass:env KEY_PASSWORD -sigalg SHA256withRSA -digestalg SHA-256 \
  "$signed" "$key_alias" >/dev/null
jarsigner -verify "$signed" | grep -m1 'jar verified'
cp "$mapping" "$out/mapping.txt"
(cd "$out" && sha256sum ./*.aab mapping.txt > SHA256SUMS.txt && cat SHA256SUMS.txt)
echo "Pronto: $out"
