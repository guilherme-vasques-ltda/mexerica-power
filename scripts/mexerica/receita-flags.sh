#!/usr/bin/env bash
# Confere que a receita de producao (deploy/mexerica) repassa ao backend toda
# flag booleana que o codigo do backend le com bool('NOME', ...). Uma flag que
# o codigo le e o override esquece nao liga pelo .env: o conteiner nunca a ve.
# Tambem confere que, para cada flag que exige um segredo, a receita repassa ao
# menos uma das variaveis que o codigo aceita para ele.
# Uso, da raiz do repositorio: bash scripts/mexerica/receita-flags.sh [raiz]
set -euo pipefail

root="${1:-$PWD}"

# Fora da receita de proposito, cada uma com o motivo.
declare -A fora=(
  [BOX_AUTO_UPDATE]='padrao true; atualizacao automatica do Box, sem ajuste no servidor'
  [GITLAB_ALLOW_PRIVATE_HOSTS]='nome antigo de OUTBOUND_ALLOW_PRIVATE_HOSTS: brecha de rede so para desenvolvimento; nao ligavel em producao'
  [OUTBOUND_ALLOW_PRIVATE_HOSTS]='brecha de rede so para desenvolvimento; nao ligavel em producao'
  [OTEL_DB_CAPTURE_STATEMENT]='detalhe do OTEL_ENABLED; o padrao serve'
  [OTEL_LOGS_ENABLED]='detalhe do OTEL_ENABLED; o padrao serve'
  [OTEL_METRICS_ENABLED]='detalhe do OTEL_ENABLED; o padrao serve'
  [OTEL_TRACES_ENABLED]='detalhe do OTEL_ENABLED; o padrao serve'
  [SONARQUBE_FIXTURE_SCANNER_ENABLED]='so para desenvolvimento'
)

# Segredo que o recurso de uma flag exige no perfil de producao: basta uma das
# variaveis da lista (a ordem da cadeia de fallback do codigo). O codigo nao
# declara esse par em lugar nenhum, por isso a lista e escrita a mao.
declare -A segredo=(
  [MEXERICA_BOX_TEAM_ACCOUNT_ONLY]='LINODE_BYOK_ENCRYPTION_KEY CLOUDFLARE_BYOK_ENCRYPTION_KEY'
  [MEXERICA_WHATSAPP_RUN_TURNS]='MEXERICA_WHATSAPP_SESSION_KEY'
)

# shellcheck disable=SC2016 # o $1 e do perl, nao do shell
lidas="$(find "$root/apps/backend/src" -name '*.ts' ! -name '*.test.ts' -print0 |
  xargs -0 perl -0777 -ne 'while (/\bbool\(\s*'"'"'([A-Z0-9_]+)'"'"'/g) { print "$1\n" }' | sort -u)"
receita="$(cat "$root"/deploy/mexerica/*.yml "$root/deploy/compose/docker-compose.yml")"

if [[ -z $lidas ]]; then
  echo "nenhuma flag encontrada em $root/apps/backend/src" >&2
  exit 2
fi

faltam=0
while IFS= read -r flag; do
  [[ -n ${fora[$flag]+x} ]] && continue
  gemeo="${flag/#MEXERICA_/NUPHOS_}"
  if ! grep -qE "^[[:space:]]+($flag|$gemeo):" <<<"$receita"; then
    echo "falta na receita: $flag (ponha no environment do backend em deploy/mexerica/docker-compose.override.yml e no env.exemplo)"
    faltam=$((faltam + 1))
  fi
  [[ -n ${segredo[$flag]+x} ]] || continue
  achou=0
  for nome in ${segredo[$flag]}; do
    grep -qE "^[[:space:]]+$nome:" <<<"$receita" && achou=1
  done
  if [[ $achou -eq 0 ]]; then
    echo "falta na receita: o segredo de $flag (uma de: ${segredo[$flag]}); ponha no environment do backend e no env.exemplo"
    faltam=$((faltam + 1))
  fi
done <<<"$lidas"

if [[ $faltam -gt 0 ]]; then
  exit 1
fi
echo "receita repassa as $(wc -l <<<"$lidas") flags do backend (${#fora[@]} fora de proposito)"
