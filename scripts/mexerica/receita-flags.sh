#!/usr/bin/env bash
# Confere que a receita de producao (deploy/mexerica) repassa ao backend toda
# flag booleana que o codigo do backend le com bool('NOME', ...). Uma flag que
# o codigo le e o override esquece nao liga pelo .env: o conteiner nunca a ve.
# Tambem confere que, para cada flag que exige um segredo, a receita repassa ao
# menos uma das variaveis que o codigo aceita para ele.
# Uso, da raiz do repositorio: bash scripts/mexerica/receita-flags.sh [raiz]
set -euo pipefail

root="${1:-$PWD}"

# As tabelas abaixo tem uma linha "NOME: valor" cada: o bash 3.2 do macOS nao tem
# vetor associativo. Escreve o valor de um nome, ou falha se ele nao esta na tabela.
valor_de() {
  local tabela="$1" nome="$2" resto
  resto="${tabela#*$'\n'"$nome": }"
  [[ $resto != "$tabela" ]] || return 1
  printf '%s\n' "${resto%%$'\n'*}"
}

# Fora da receita de proposito, cada uma com o motivo.
fora='
BOX_AUTO_UPDATE: padrao true; atualizacao automatica do Box, sem ajuste no servidor
GITLAB_ALLOW_PRIVATE_HOSTS: nome antigo de OUTBOUND_ALLOW_PRIVATE_HOSTS: brecha de rede so para desenvolvimento; nao ligavel em producao
OUTBOUND_ALLOW_PRIVATE_HOSTS: brecha de rede so para desenvolvimento; nao ligavel em producao
OTEL_DB_CAPTURE_STATEMENT: detalhe do OTEL_ENABLED; o padrao serve
OTEL_LOGS_ENABLED: detalhe do OTEL_ENABLED; o padrao serve
OTEL_METRICS_ENABLED: detalhe do OTEL_ENABLED; o padrao serve
OTEL_TRACES_ENABLED: detalhe do OTEL_ENABLED; o padrao serve
SONARQUBE_FIXTURE_SCANNER_ENABLED: so para desenvolvimento
'

# Segredo que o recurso de uma flag exige no perfil de producao: basta uma das
# variaveis da lista (a ordem da cadeia de fallback do codigo). O codigo nao
# declara esse par em lugar nenhum, por isso a lista e escrita a mao.
# Os Documentos do Cofre precisam de armazenamento duravel proprio (pasta em volume ou balde).
# O bucket proprio de cada pessoa guarda as chaves dele cifradas; sem a chave, nao liga.
segredo='
MEXERICA_BOX_TEAM_ACCOUNT_ONLY: LINODE_BYOK_ENCRYPTION_KEY CLOUDFLARE_BYOK_ENCRYPTION_KEY
MEXERICA_WHATSAPP_RUN_TURNS: MEXERICA_WHATSAPP_SESSION_KEY
MEXERICA_VAULT_ENTRIES: MEXERICA_VAULT_FILES_DIR MEXERICA_VAULT_FILES_S3_BUCKET
MEXERICA_BOT_STORAGE_S3: MEXERICA_BOT_STORAGE_ENCRYPTION_KEY
MEXERICA_OPENAI_ASYNC: LINODE_BYOK_ENCRYPTION_KEY CLOUDFLARE_BYOK_ENCRYPTION_KEY
'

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
  valor_de "$fora" "$flag" >/dev/null && continue
  gemeo="${flag/#MEXERICA_/NUPHOS_}"
  if ! grep -qE "^[[:space:]]+($flag|$gemeo):" <<<"$receita"; then
    echo "falta na receita: $flag (ponha no environment do backend em deploy/mexerica/docker-compose.override.yml e no env.exemplo)"
    faltam=$((faltam + 1))
  fi
  aceitas="$(valor_de "$segredo" "$flag")" || continue
  achou=0
  for nome in $aceitas; do
    grep -qE "^[[:space:]]+$nome:" <<<"$receita" && achou=1
  done
  if [[ $achou -eq 0 ]]; then
    echo "falta na receita: o segredo de $flag (uma de: $aceitas); ponha no environment do backend e no env.exemplo"
    faltam=$((faltam + 1))
  fi
done <<<"$lidas"

# Flags que a receita oficial sobe desligadas, mesmo quando o codigo as liga por
# padrao: o servidor so ganha a funcao quando alguem escreve true no .env.
desligadas='
MEXERICA_VOICE_META_DICTATION_AUTHORIZED: ditado Meta Muse em instalacao autorizada
MEXERICA_ENGINE_ENABLED: Mexerica Engine
'
while IFS= read -r linha; do
  [[ -z $linha ]] && continue
  flag="${linha%%: *}"
  motivo="${linha#*: }"
  grep -qx -- "$flag" <<<"$lidas" || continue
  if ! grep -qE "^[[:space:]]+$flag:[[:space:]]*\\\$\\{$flag:-false\\}[[:space:]]*$" <<<"$receita"; then
    echo "receita liga por padrao: $flag ($motivo); use \${$flag:-false} em deploy/mexerica/docker-compose.override.yml"
    faltam=$((faltam + 1))
  fi
  exemplo="$root/deploy/mexerica/env.exemplo"
  if [[ -f $exemplo ]] && ! grep -qx -- "$flag=false" "$exemplo"; then
    echo "receita liga por padrao: $flag ($motivo); deixe $flag=false em deploy/mexerica/env.exemplo"
    faltam=$((faltam + 1))
  fi
done <<<"$desligadas"

if grep -qx -- MEXERICA_OPENAI_ASYNC <<<"$lidas"; then
  if ! grep -qE '^[[:space:]]+MEXERICA_OPENAI_ASYNC:[[:space:]]*\$\{MEXERICA_OPENAI_ASYNC:-true\}[[:space:]]*$' "$root/deploy/mexerica/docker-compose.override.yml"; then
    echo 'receita nao liga por padrao: MEXERICA_OPENAI_ASYNC'
    faltam=$((faltam + 1))
  fi
  if [[ -f $root/deploy/mexerica/env.exemplo ]] && ! grep -qx 'MEXERICA_OPENAI_ASYNC=true' "$root/deploy/mexerica/env.exemplo"; then
    echo 'exemplo nao liga por padrao: MEXERICA_OPENAI_ASYNC'
    faltam=$((faltam + 1))
  fi
fi

# Listas lidas com optionalList('NOME') que ligam, limitam ou desligam uma funcao.
# Sem elas no override, o .env nao chega ao conteiner e a funcao fica no padrao do
# codigo (por exemplo, os plugins de desenvolvimento ligados para todas as equipes).
# So sao cobradas quando o backend as le.
listas_exigidas=(MEXERICA_CODING_PLUGIN_TEAMS MEXERICA_CODING_PLUGIN_DISABLED MEXERICA_WHATSAPP_TURN_TEAMS)
# shellcheck disable=SC2016 # o $1 e do perl, nao do shell
listas_lidas="$(find "$root/apps/backend/src" -name '*.ts' ! -name '*.test.ts' -print0 |
  xargs -0 perl -0777 -ne 'while (/\boptionalList\(\s*'"'"'([A-Z0-9_]+)'"'"'/g) { print "$1\n" }' | sort -u)"
for nome in "${listas_exigidas[@]}"; do
  grep -qx -- "$nome" <<<"$listas_lidas" || continue
  gemeo="${nome/#MEXERICA_/NUPHOS_}"
  if ! grep -qE "^[[:space:]]+($nome|$gemeo):" <<<"$receita"; then
    echo "falta na receita: $nome (lista que liga ou limita uma funcao; ponha no environment do backend em deploy/mexerica/docker-compose.override.yml e no env.exemplo)"
    faltam=$((faltam + 1))
  fi
done

# Configuracoes de reuniao (Recall.ai) lidas em config/meetings.ts. Sem elas no
# override, o .env nao chega ao conteiner. As credenciais ficam vazias. A receita
# abre novas entradas explicitamente; sem configuracao, o Compose mantem a pausa.
reunioes="$root/apps/backend/src/config/meetings.ts"
if [[ -f $reunioes ]]; then
  # shellcheck disable=SC2016 # o $1 e do perl, nao do shell
  reuniao_lidas="$(perl -0777 -ne 'while (/\b(?:optional|optionalList|boundedInt)\(\s*'"'"'([A-Z0-9_]+)'"'"'/g) { print "$1\n" }' "$reunioes" | sort -u)"
  exemplo="$root/deploy/mexerica/env.exemplo"
  while IFS= read -r nome; do
    [[ -z $nome ]] && continue
    if [[ $nome == MEETING_NEW_JOINS_PAUSED ]]; then
      if ! grep -qE "^[[:space:]]+$nome:[[:space:]]*\\\$\\{$nome:-true\\}[[:space:]]*$" "$root/deploy/mexerica/docker-compose.override.yml"; then
        echo "receita nao pausa novas entradas por padrao: $nome; use \${$nome:-true} no override do backend"
        faltam=$((faltam + 1))
      fi
      if ! grep -qsx -- "$nome=false" "$exemplo"; then
        echo "receita nao libera novas entradas explicitamente: $nome; deixe $nome=false no env.exemplo"
        faltam=$((faltam + 1))
      fi
      continue
    fi
    if ! grep -qE "^[[:space:]]+$nome:" <<<"$receita"; then
      echo "falta na receita: $nome (configuracao de reuniao; ponha \${$nome:-} no environment do backend em deploy/mexerica/docker-compose.override.yml e $nome= no env.exemplo)"
      faltam=$((faltam + 1))
    elif ! grep -qE "^[[:space:]]+$nome:[[:space:]]*\\\$\\{$nome:-\\}[[:space:]]*$" <<<"$receita"; then
      echo "receita liga por padrao: $nome (configuracao de reuniao); use \${$nome:-} em deploy/mexerica/docker-compose.override.yml"
      faltam=$((faltam + 1))
    fi
    if [[ -f $exemplo ]] && ! grep -qx -- "$nome=" "$exemplo"; then
      echo "falta vazia no env.exemplo: $nome (configuracao de reuniao; deixe $nome= em deploy/mexerica/env.exemplo)"
      faltam=$((faltam + 1))
    fi
  done <<<"$reuniao_lidas"
fi

# Todo subcomando do mexerica-admin (ou do nome antigo nuphos-admin) citado nas
# receitas de deploy tem de existir no script. Os que a receita cita so para
# versoes antigas ficam listados aqui, cada um com o motivo.
admin_antigo='
remove-registered-runtimes: so existe ate o backend 0.184.x; producao.md explica a ordem da subida
'
admin_script="$root/apps/backend/scripts/nuphos-admin.ts"
admin_conferido=0
if [[ -f $admin_script ]]; then
  admin_conferido=1
  # shellcheck disable=SC2016 # o $1 e do perl, nao do shell
  existentes="$(perl -0777 -ne 'if (/const commands[^{]*\{(.*?)\n\}/s) { my $b = $1; while ($b =~ /^\s*'"'"'?([a-z][a-z-]*)'"'"'?\s*[:,]/mg) { print "$1\n" } }' "$admin_script" | sort -u)"
  citados="$(find "$root/deploy" -name '*.md' -print0 |
    { xargs -0 grep -ohE '\b(mexerica|nuphos)-admin [a-z][a-z-]*' 2>/dev/null || true; } | awk '{print $2}' | sort -u)"
  while IFS= read -r cmd; do
    [[ -z $cmd ]] && continue
    grep -qx -- "$cmd" <<<"$existentes" && continue
    valor_de "$admin_antigo" "$cmd" >/dev/null && continue
    echo "comando citado na receita que nao existe no mexerica-admin: $cmd (corrija deploy/ ou ponha em admin_antigo com o motivo)"
    faltam=$((faltam + 1))
  done <<<"$citados"
fi

if [[ $faltam -gt 0 ]]; then
  exit 1
fi
resumo="receita repassa as $(grep -c . <<<"$lidas") flags do backend ($(grep -c : <<<"$fora") fora de proposito)"
if [[ $admin_conferido -eq 1 ]]; then
  echo "$resumo e so cita comandos do mexerica-admin que existem"
else
  echo "$resumo; comandos do mexerica-admin nao conferidos (sem $admin_script)"
fi
