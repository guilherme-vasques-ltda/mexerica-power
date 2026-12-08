#!/usr/bin/env bash
# Cria a chave de envio (upload key) do Mexerica Android no Mac do dono da conta Google Play.
# Uso: bash gerar-chave-de-envio.sh
# Guarda a chave em ~/Documents/Mexerica-chaves/ e a senha no Chaveiro do macOS.
# Não imprime a senha: cada valor vai para a área de transferência, um por vez, para colar no cofre.
set -euo pipefail

dir="$HOME/Documents/Mexerica-chaves"
keystore="$dir/mexerica-android-upload.jks"
alias_name="mexerica-upload"
service="Mexerica Android upload key"

[ "$(uname)" = Darwin ] || { echo "Rode no Mac." >&2; exit 1; }
if ! /usr/libexec/java_home >/dev/null 2>&1; then
  echo "Falta o Java. Instale o Temurin 21 (adoptium.net), abra o arquivo .pkg baixado e rode este comando de novo." >&2
  exit 1
fi
[ ! -e "$keystore" ] || { echo "Já existe uma chave em $keystore. Nada foi feito." >&2; exit 1; }

mkdir -p "$dir" && chmod 700 "$dir"
password="$(openssl rand -base64 32 | tr -d '/+=' | cut -c1-32)"
STORE_PASSWORD="$password" keytool -genkeypair -keystore "$keystore" -storetype PKCS12 \
  -storepass:env STORE_PASSWORD -alias "$alias_name" -keyalg RSA -keysize 4096 -validity 10000 \
  -dname "CN=Mexerica Android upload" >/dev/null
chmod 600 "$keystore"
security add-generic-password -a "$alias_name" -s "$service" -w "$password" -U
fingerprint="$(STORE_PASSWORD="$password" keytool -list -v -keystore "$keystore" -storepass:env STORE_PASSWORD \
  -alias "$alias_name" | awk '/SHA256:/ {print $2; exit}')"

echo "Chave criada em $keystore (a senha está no Chaveiro, item \"$service\")."
echo "Impressão digital (pública): $fingerprint"
copy() {
  printf '%s' "$2" | pbcopy
  read -r -p "Copiado: $1. Cole no campo $1 e aperte Enter. "
}
copy ANDROID_UPLOAD_KEYSTORE_BASE64 "$(base64 -i "$keystore")"
copy ANDROID_UPLOAD_STORE_PASSWORD "$password"
copy ANDROID_UPLOAD_KEY_PASSWORD "$password"
copy ANDROID_UPLOAD_KEY_ALIAS "$alias_name"
copy ANDROID_UPLOAD_CERT_SHA256 "$fingerprint"
printf '' | pbcopy
echo "Pronto. Guarde também uma cópia da pasta $dir e da senha no seu cofre de senhas."
