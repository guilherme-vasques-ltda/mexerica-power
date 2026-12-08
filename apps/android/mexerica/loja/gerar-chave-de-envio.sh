#!/usr/bin/env bash
# Cria a chave de envio (upload key) do Mexerica Android no Mac do dono da conta Google Play.
# Uso: bash gerar-chave-de-envio.sh
# Guarda a chave em ~/Documents/Mexerica-chaves/ e a senha no Chaveiro do macOS (item Mexerica-Android-upload-key).
# Não imprime a senha nem a passa como argumento: cada valor vai para a área de transferência,
# um por vez, para colar no cofre, e a área de transferência é limpa ao sair, mesmo se interrompido.
set -euo pipefail
umask 077

dir="$HOME/Documents/Mexerica-chaves"
keystore="$dir/mexerica-android-upload.jks"
alias_name="mexerica-upload"
service="Mexerica-Android-upload-key"

[ "$(uname)" = Darwin ] || { echo "Rode no Mac." >&2; exit 1; }
if ! /usr/libexec/java_home >/dev/null 2>&1; then
  echo "Falta o Java. Instale o Temurin 21 (adoptium.net), abra o arquivo .pkg baixado e rode este comando de novo." >&2
  exit 1
fi
[ ! -e "$keystore" ] || { echo "Já existe uma chave em $keystore. Nada foi feito." >&2; exit 1; }

trap 'printf "" | pbcopy' EXIT
trap 'exit 130' INT TERM

mkdir -p "$dir" && chmod 700 "$dir"
password="$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | cut -c1-32)"
# security -i lê o comando pela entrada padrão: a senha não aparece na lista de processos.
printf 'add-generic-password -U -a %s -s %s -w %s\n' "$alias_name" "$service" "$password" | security -i >/dev/null
STORE_PASSWORD="$password" keytool -genkeypair -keystore "$keystore" -storetype PKCS12 \
  -storepass:env STORE_PASSWORD -alias "$alias_name" -keyalg RSA -keysize 4096 -validity 10000 \
  -dname "CN=Mexerica Android upload" >/dev/null 2>&1
fingerprint="$(STORE_PASSWORD="$password" keytool -list -v -keystore "$keystore" -storepass:env STORE_PASSWORD \
  -alias "$alias_name" | awk '/SHA256:/ {print $2; exit}')"

echo "Chave criada em $keystore (a senha está no Chaveiro, item $service)."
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
echo "Pronto. Guarde também uma cópia da pasta $dir e da senha no seu cofre de senhas."
